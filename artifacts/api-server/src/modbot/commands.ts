import {
  SlashCommandBuilder,
  ChatInputCommandInteraction,
  EmbedBuilder,
  PermissionFlagsBits,
  ChannelType,
} from "discord.js";
import { setSetting, getSetting } from "../bot/db-helpers.js";
import { analyzeMessage } from "./analyzer.js";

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

export const MODBOT_COMMANDS = [guardsetCommand, guardtestCommand];
