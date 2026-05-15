import {
  SlashCommandBuilder,
  ChatInputCommandInteraction,
  EmbedBuilder,
  PermissionFlagsBits,
  ChannelType,
} from "discord.js";
import { setSetting, getSetting } from "../bot/db-helpers.js";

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

export const MODBOT_COMMANDS = [guardsetCommand];
