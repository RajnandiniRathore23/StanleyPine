import {
  SlashCommandBuilder,
  ChatInputCommandInteraction,
  EmbedBuilder,
  PermissionFlagsBits,
  ChannelType,
  type TextChannel,
} from "discord.js";
import { setSetting, getSetting } from "../bot/db-helpers.js";
import { analyzeMessage, type MessageContext } from "./analyzer.js";

// ─── /guardset ────────────────────────────────────────────────────────────────

export const guardsetCommand = {
  data: new SlashCommandBuilder()
    .setName("guardset")
    .setDescription("Admin: configure the Sitarama Guard moderation bot")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((sub) =>
      sub
        .setName("monitor")
        .setDescription("Set the channel to monitor for moderation")
        .addChannelOption((o) =>
          o
            .setName("channel")
            .setDescription("Channel to watch")
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("logchannel")
        .setDescription("Set the private channel where moderation logs are posted")
        .addChannelOption((o) =>
          o
            .setName("channel")
            .setDescription("Channel to post moderation logs into")
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub.setName("status").setDescription("Show current moderation configuration"),
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const sub = interaction.options.getSubcommand(true);

    if (sub === "monitor") {
      const channel = interaction.options.getChannel("channel", true);
      await setSetting("modbot_monitor_channel_id", channel.id);
      await interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(0x57f287)
            .setTitle("✅ Monitor Channel Set")
            .setDescription(`Now watching <#${channel.id}> for off-topic content.`)
            .setTimestamp(),
        ],
        ephemeral: true,
      });
    } else if (sub === "logchannel") {
      const channel = interaction.options.getChannel("channel", true);
      await setSetting("modbot_log_channel_id", channel.id);
      await interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(0x57f287)
            .setTitle("✅ Log Channel Set")
            .setDescription(`Moderation events will now be logged to <#${channel.id}>.`)
            .setFooter({ text: "Make sure SitaRama Dwarapala has Send Messages permission in that channel." })
            .setTimestamp(),
        ],
        ephemeral: true,
      });
    } else if (sub === "status") {
      const monitorId = await getSetting("modbot_monitor_channel_id");
      const logChannelId = await getSetting("modbot_log_channel_id");

      const embed = new EmbedBuilder()
        .setColor(0x9b59b6)
        .setTitle("🛡️ Sitarama Guard — Status")
        .addFields(
          {
            name: "Monitored Channel",
            value: monitorId ? `<#${monitorId}>` : "Not set — use `/guardset monitor`",
          },
          {
            name: "Log Channel",
            value: logChannelId ? `<#${logChannelId}>` : "Not set — use `/guardset logchannel`",
          },
        )
        .setTimestamp();

      await interaction.reply({ embeds: [embed], ephemeral: true });
    }
  },
};

// ─── /guardtest ───────────────────────────────────────────────────────────────

export const guardtestCommand = {
  data: new SlashCommandBuilder()
    .setName("guardtest")
    .setDescription("Admin: test how the AI would classify a message before it goes live")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption((o) =>
      o
        .setName("message")
        .setDescription("The message to test — exactly as a member might type it")
        .setRequired(true)
        .setMaxLength(500),
    )
    .addStringOption((o) =>
      o
        .setName("author")
        .setDescription("Simulated author name (default: TestUser)")
        .setRequired(false),
    )
    .addStringOption((o) =>
      o
        .setName("context")
        .setDescription('Prior messages. Format: "Author: text | Author: text" (separate lines with |)')
        .setRequired(false)
        .setMaxLength(800),
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply({ ephemeral: true });

    const testMessage = interaction.options.getString("message", true);
    const author = interaction.options.getString("author") ?? "TestUser";
    const contextRaw = interaction.options.getString("context") ?? "";

    // Parse context lines split by |
    const contextMessages = contextRaw
      .split("|")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const colonIdx = line.indexOf(":");
        if (colonIdx !== -1) {
          return {
            author: line.slice(0, colonIdx).trim(),
            content: line.slice(colonIdx + 1).trim(),
          };
        }
        return { author: "Member", content: line };
      });

    const newMsg = { author, content: testMessage };

    const result = await analyzeMessage(contextMessages, newMsg);

    const severityColor: Record<string, number> = {
      none: 0x57f287,
      monitor: 0x5865f2,
      mild: 0xfee75c,
      serious: 0xed4245,
    };

    const severityLabel: Record<string, string> = {
      none: "✅ None — No action",
      monitor: "👁️ Monitor — Silent log only",
      mild: "🟡 Mild — Public nudge + log",
      serious: "🔴 Serious — Public warning + log",
    };

    const color = severityColor[result.severity] ?? 0xaaaaaa;

    const embed = new EmbedBuilder()
      .setColor(color)
      .setTitle("🧪 Guard Test Result")
      .addFields(
        {
          name: "Test Message",
          value: `**${author}:** ${testMessage}`,
        },
        {
          name: "Context Provided",
          value:
            contextMessages.length > 0
              ? contextMessages.map((m) => `**${m.author}:** ${m.content}`).join("\n")
              : "_No context — evaluated in isolation_",
        },
        {
          name: "Classification",
          value: severityLabel[result.severity] ?? result.severity,
          inline: true,
        },
        {
          name: "Violation",
          value: result.violation ? "Yes" : "No",
          inline: true,
        },
        {
          name: "AI Reasoning",
          value: result.reason || "_No reason provided_",
        },
      )
      .setFooter({ text: "This is a simulation — no log or warning was sent to any channel." })
      .setTimestamp();

    if (result.warningMessage) {
      embed.addFields({
        name: "Public Warning It Would Send",
        value: result.warningMessage,
      });
    }

    if (result.modSummary) {
      embed.addFields({
        name: "Mod Log Summary It Would Post",
        value: result.modSummary,
      });
    }

    await interaction.editReply({ embeds: [embed] });
  },
};

// ─── /guardaudit ──────────────────────────────────────────────────────────────

export const guardauditCommand = {
  data: new SlashCommandBuilder()
    .setName("guardaudit")
    .setDescription("Admin: audit recent real messages from the monitored channel through the AI")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addIntegerOption((o) =>
      o
        .setName("count")
        .setDescription("How many recent messages to audit (default 15, max 25)")
        .setRequired(false)
        .setMinValue(3)
        .setMaxValue(25),
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply({ ephemeral: true });

    const count = interaction.options.getInteger("count") ?? 15;
    const monitorChannelId = await getSetting("modbot_monitor_channel_id");

    if (!monitorChannelId) {
      await interaction.editReply({
        embeds: [
          new EmbedBuilder()
            .setColor(0xed4245)
            .setTitle("⚠️ No Monitor Channel Set")
            .setDescription("Use `/guardset monitor` first to configure which channel to watch.")
            .setTimestamp(),
        ],
      });
      return;
    }

    let channel: TextChannel;
    try {
      const fetched = await interaction.client.channels.fetch(monitorChannelId);
      if (!fetched || !fetched.isTextBased()) throw new Error("not a text channel");
      channel = fetched as TextChannel;
    } catch {
      await interaction.editReply({
        embeds: [
          new EmbedBuilder()
            .setColor(0xed4245)
            .setTitle("⚠️ Cannot Access Channel")
            .setDescription(`Could not fetch <#${monitorChannelId}>. Make sure the bot has Read Message History permission there.`)
            .setTimestamp(),
        ],
      });
      return;
    }

    // Fetch messages newest-first, then reverse to chronological order
    const fetched = await channel.messages.fetch({ limit: count });
    const messages = [...fetched.values()]
      .reverse()
      .filter((m) => !m.author.bot && m.content.trim().length >= 8);

    if (messages.length === 0) {
      await interaction.editReply({
        embeds: [
          new EmbedBuilder()
            .setColor(0xfee75c)
            .setTitle("Nothing to audit")
            .setDescription("No non-bot messages with enough content found in the last fetch.")
            .setTimestamp(),
        ],
      });
      return;
    }

    // Run each message through the AI with rolling context (same as live monitoring)
    const rollingContext: MessageContext[] = [];
    const CONTEXT_WINDOW = 8;

    const severityEmoji: Record<string, string> = {
      none: "✅",
      monitor: "👁️",
      mild: "🟡",
      serious: "🔴",
    };

    const results: string[] = [];
    let flaggedCount = 0;

    for (const msg of messages) {
      const newMsg: MessageContext = {
        author: msg.author.username,
        content: msg.content.trim(),
      };

      const result = await analyzeMessage(rollingContext, newMsg);

      // Add to rolling context
      rollingContext.push(newMsg);
      if (rollingContext.length > CONTEXT_WINDOW) rollingContext.shift();

      if (result.severity !== "none") flaggedCount++;

      const emoji = severityEmoji[result.severity] ?? "❔";
      const preview = newMsg.content.length > 60
        ? newMsg.content.slice(0, 60) + "…"
        : newMsg.content;

      const reasonLine = result.severity !== "none"
        ? `\n  ↳ ${result.reason}`
        : "";

      results.push(`${emoji} **${msg.author.username}:** ${preview}${reasonLine}`);
    }

    // Discord embed field value limit is 1024 chars — chunk into multiple fields if needed
    const chunks: string[] = [];
    let current = "";
    for (const line of results) {
      if ((current + "\n" + line).length > 1000) {
        chunks.push(current);
        current = line;
      } else {
        current = current ? current + "\n" + line : line;
      }
    }
    if (current) chunks.push(current);

    const summaryColor = flaggedCount === 0 ? 0x57f287 : flaggedCount >= 3 ? 0xed4245 : 0xfee75c;

    const embed = new EmbedBuilder()
      .setColor(summaryColor)
      .setTitle(`🔍 Guard Audit — <#${monitorChannelId}>`)
      .setDescription(
        `Audited **${messages.length}** messages · **${flaggedCount}** flagged\n` +
        `✅ None  👁️ Monitor  🟡 Mild  🔴 Serious\n\u200b`,
      )
      .setFooter({ text: "Simulation only — no warnings or logs were posted." })
      .setTimestamp();

    chunks.forEach((chunk, i) => {
      embed.addFields({
        name: i === 0 ? "Results" : "\u200b",
        value: chunk,
      });
    });

    await interaction.editReply({ embeds: [embed] });
  },
};

export const MODBOT_COMMANDS = [guardsetCommand, guardtestCommand, guardauditCommand];
