import {
  Client,
  GatewayIntentBits,
  Events,
  EmbedBuilder,
  type Message,
  type TextChannel,
  type ChatInputCommandInteraction,
  REST,
  Routes,
} from "discord.js";
import { analyzeMessage, type MessageContext } from "./analyzer.js";
import { getSetting } from "../bot/db-helpers.js";
import { MODBOT_COMMANDS } from "./commands.js";
import { logger } from "../lib/logger.js";

// Rolling window of recent messages per channel for context
const messageCache = new Map<string, MessageContext[]>();
const CONTEXT_WINDOW = 8;

// Public warning cooldown — keyed by userId, value is timestamp of last public warning
const warnCooldown = new Map<string, number>();
const WARN_COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes

function isOnCooldown(userId: string): boolean {
  const last = warnCooldown.get(userId);
  if (!last) return false;
  return Date.now() - last < WARN_COOLDOWN_MS;
}

function setCooldown(userId: string) {
  warnCooldown.set(userId, Date.now());
}

// Drift timer — tracks when passive off-topic drift first started per user
// Public nudge is only sent once drift has been sustained for 1.5 hours
const driftTracker = new Map<string, number>(); // userId → first drift timestamp
const DRIFT_NUDGE_DELAY_MS = 1.5 * 60 * 60 * 1000; // 1.5 hours

/**
 * Records that a user is drifting. Returns whether the 1.5-hour threshold has been reached.
 * Resets the timer once the threshold is reached (so the clock restarts after a nudge is sent).
 */
function checkDriftNudge(userId: string): boolean {
  const now = Date.now();
  const first = driftTracker.get(userId);
  if (!first) {
    driftTracker.set(userId, now);
    return false; // just started drifting
  }
  if (now - first >= DRIFT_NUDGE_DELAY_MS) {
    driftTracker.delete(userId); // reset so clock restarts after nudge
    return true; // threshold reached — send nudge
  }
  return false; // still within the 1.5-hour window
}

/** Clears the drift timer for a user (called when they stop drifting). */
function clearDrift(userId: string) {
  driftTracker.delete(userId);
}

// Escalation tracker — keyed by userId
interface ViolationRecord {
  count: number;
  windowStart: number;
}
const violationTracker = new Map<string, ViolationRecord>();
const ESCALATION_WINDOW_MS = 2 * 60 * 60 * 1000; // 2-hour rolling window
const ESCALATION_THRESHOLD = 3; // violations within the window before escalating

/**
 * Records a violation for a user and returns the current count within the window.
 * Resets automatically if the window has expired.
 */
function recordViolation(userId: string): number {
  const now = Date.now();
  const record = violationTracker.get(userId);

  if (!record || now - record.windowStart > ESCALATION_WINDOW_MS) {
    violationTracker.set(userId, { count: 1, windowStart: now });
    return 1;
  }

  record.count += 1;
  return record.count;
}

function addToCache(channelId: string, msg: MessageContext) {
  const arr = messageCache.get(channelId) ?? [];
  arr.push(msg);
  if (arr.length > CONTEXT_WINDOW) arr.shift();
  messageCache.set(channelId, arr);
}

async function postToLogChannel(client: Client, embed: EmbedBuilder) {
  const logChannelId = await getSetting("modbot_log_channel_id");
  if (!logChannelId) return;
  try {
    const channel = await client.channels.fetch(logChannelId);
    if (channel && channel.isTextBased()) {
      await (channel as TextChannel).send({ embeds: [embed] });
    }
  } catch {
    // Channel may have been deleted or bot lacks permission — skip silently
  }
}

async function registerCommands(clientId: string) {
  const token = process.env.MODERATION_BOT_TOKEN;
  const guildId = process.env.DISCORD_GUILD_ID;
  if (!token || !clientId) return;

  const rest = new REST({ version: "10" }).setToken(token);
  const body = MODBOT_COMMANDS.map((c) => c.data.toJSON());

  if (guildId) {
    try {
      await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body });
      logger.info("Modbot guild slash commands registered");
      return;
    } catch {
      logger.warn("Modbot guild registration failed, trying global");
    }
  }
  try {
    await rest.put(Routes.applicationCommands(clientId), { body });
    logger.info("Modbot global slash commands registered");
  } catch (err) {
    logger.error({ err }, "Modbot command registration failed");
  }
}

export async function startModBot() {
  const token = process.env.MODERATION_BOT_TOKEN;
  if (!token) {
    logger.warn("MODERATION_BOT_TOKEN not set — moderation bot will not start");
    return;
  }

  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
    ],
  });

  const commandMap = new Map(MODBOT_COMMANDS.map((c) => [c.data.name, c]));

  client.once(Events.ClientReady, async (readyClient) => {
    logger.info({ tag: readyClient.user.tag }, "Sitarama Guard ready");
    await registerCommands(readyClient.user.id);
  });

  // Handle slash commands
  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isChatInputCommand()) return;
    const command = commandMap.get(interaction.commandName);
    if (!command) return;
    try {
      await command.execute(interaction as ChatInputCommandInteraction);
    } catch (err) {
      logger.error({ err, command: interaction.commandName }, "Modbot command error");
      const msg = { content: "Something went wrong.", ephemeral: true };
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp(msg).catch(() => {});
      } else {
        await interaction.reply(msg).catch(() => {});
      }
    }
  });

  // Monitor messages
  client.on(Events.MessageCreate, async (message: Message) => {
    // Ignore bots and system messages
    if (message.author.bot || !message.guild) return;

    // Only monitor the configured channel
    const monitorChannelId = await getSetting("modbot_monitor_channel_id");
    if (!monitorChannelId || message.channelId !== monitorChannelId) return;

    // Skip very short messages (reactions, one-word replies)
    const content = message.content.trim();
    if (content.length < 8) {
      addToCache(message.channelId, { author: message.author.username, content });
      return;
    }

    const context = messageCache.get(message.channelId) ?? [];
    const newMsg: MessageContext = {
      author: message.author.username,
      content,
    };

    // Run AI analysis
    const result = await analyzeMessage(context, newMsg);

    // Add message to cache regardless of result
    addToCache(message.channelId, newMsg);

    if (result.severity === "none") return;

    logger.info(
      { author: message.author.username, severity: result.severity, reason: result.reason },
      "Moderation event",
    );

    const severityMeta = {
      monitor: { color: 0x5865f2, label: "👁️ Monitoring — Natural Deviation", publicWarning: false },
      mild:    { color: 0xfee75c, label: "🙏 Mild — Gentle Nudge Needed",      publicWarning: true  },
      serious: { color: 0xed4245, label: "⚠️ Serious — Clear Violation",       publicWarning: true  },
    }[result.severity] ?? { color: 0xfee75c, label: "Unknown", publicWarning: false };

    // Record violation count for escalation (monitor events also count)
    const violationCount = recordViolation(message.author.id);
    const isEscalation = violationCount >= ESCALATION_THRESHOLD;

    // Drift logic: isDrift=true mild violations are logged immediately but public nudge
    // is held until the drift has been sustained for 1.5 hours continuously.
    // Non-drift violations clear the drift timer (person has moved to a more active violation).
    let suppressPublicForDrift = false;
    if (result.severity === "mild" && result.isDrift) {
      const thresholdReached = checkDriftNudge(message.author.id);
      suppressPublicForDrift = !thresholdReached;
    } else if (result.severity !== "none") {
      // Active violation or serious — clear drift timer, treat normally
      clearDrift(message.author.id);
    }

    // Send public warning only for mild/serious, not on cooldown, and not suppressed for drift
    const onCooldown = isOnCooldown(message.author.id);

    if (severityMeta.publicWarning && result.warningMessage && !suppressPublicForDrift) {
      if (!onCooldown) {
        const warningEmbed = new EmbedBuilder()
          .setColor(severityMeta.color)
          .setTitle(result.severity === "serious" ? "⚠️ Off-Topic Content" : "🙏 Gentle Reminder")
          .setDescription(result.warningMessage)
          .setFooter({ text: "This is a space for Sitarama 🪔" })
          .setTimestamp();

        await (message.channel as TextChannel).send({ embeds: [warningEmbed] }).catch(() => {});
        setCooldown(message.author.id);
      } else {
        logger.info(
          { author: message.author.username, severity: result.severity },
          "Public warning suppressed — user on cooldown",
        );
      }
    }

    // Always post to mod log regardless of cooldown or drift suppression
    const driftNote = suppressPublicForDrift
      ? ` · Drift logged — public nudge held (started <1.5 hrs ago)`
      : "";
    const cooldownNote = !suppressPublicForDrift && onCooldown && severityMeta.publicWarning
      ? " · Public warning suppressed (10-min cooldown)"
      : "";
    const noPublicNote = result.severity === "monitor" ? " · No public action taken" : "";

    // Escalation overrides label and color in the mod log
    const logColor  = isEscalation ? 0xff0000 : severityMeta.color;
    const logTitle  = isEscalation
      ? `🚨 ESCALATION — ${violationCount} violations in 2 hrs · Manual action needed`
      : `🛡️ ${severityMeta.label}`;

    const modEmbed = new EmbedBuilder()
      .setColor(logColor)
      .setTitle(logTitle)
      .addFields(
        { name: "Channel", value: `<#${message.channelId}>`, inline: true },
        { name: "User", value: `<@${message.author.id}> (${message.author.username})`, inline: true },
        { name: "Severity", value: isEscalation ? `${result.severity} ⬆️ escalated` : result.severity, inline: true },
        { name: "Message", value: `\`\`\`${content.slice(0, 500)}\`\`\`` },
        { name: result.severity === "monitor" ? "What was noted" : "Why it was flagged", value: result.modSummary || result.reason },
      )
      .setFooter({ text: `Message ID: ${message.id} · Violation #${violationCount} in window${noPublicNote}${driftNote}${cooldownNote}` })
      .setTimestamp();

    if (isEscalation) {
      modEmbed.addFields({
        name: "🚨 Action Required",
        value: `<@${message.author.id}> has been flagged **${violationCount} times** within 2 hours. Please review and take manual action — warn, mute, or remove as appropriate.`,
      });
    }

    await postToLogChannel(client, modEmbed);
  });

  await client.login(token);
}
