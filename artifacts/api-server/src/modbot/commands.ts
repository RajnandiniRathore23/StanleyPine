import {
  SlashCommandBuilder,
  ChatInputCommandInteraction,
  EmbedBuilder,
  PermissionFlagsBits,
  ChannelType,
} from "discord.js";
import { setSetting, getSetting } from "../bot/db-helpers.js";

// /guardset monitor — set which channel to watch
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
        .setName("addalert")
        .setDescription("Add a user (mod/admin/co-owner) to receive DM alerts")
        .addUserOption((o) =>
          o.setName("user").setDescription("User to alert").setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("removealert")
        .setDescription("Remove a user from DM alerts")
        .addUserOption((o) =>
          o.setName("user").setDescription("User to remove").setRequired(true),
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
    } else if (sub === "addalert") {
      const user = interaction.options.getUser("user", true);
      const existing = await getSetting("modbot_alert_user_ids");
      const ids: string[] = existing ? JSON.parse(existing) : [];
      if (!ids.includes(user.id)) {
        ids.push(user.id);
        await setSetting("modbot_alert_user_ids", JSON.stringify(ids));
      }
      await interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(0x57f287)
            .setTitle("✅ Alert User Added")
            .setDescription(`<@${user.id}> will now receive DM alerts for moderation events.`)
            .setTimestamp(),
        ],
        ephemeral: true,
      });
    } else if (sub === "removealert") {
      const user = interaction.options.getUser("user", true);
      const existing = await getSetting("modbot_alert_user_ids");
      const ids: string[] = existing ? JSON.parse(existing) : [];
      const updated = ids.filter((id) => id !== user.id);
      await setSetting("modbot_alert_user_ids", JSON.stringify(updated));
      await interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(0xe67e22)
            .setTitle("✅ Alert User Removed")
            .setDescription(`<@${user.id}> will no longer receive DM alerts.`)
            .setTimestamp(),
        ],
        ephemeral: true,
      });
    } else if (sub === "status") {
      const monitorId = await getSetting("modbot_monitor_channel_id");
      const alertIdsRaw = await getSetting("modbot_alert_user_ids");
      const alertIds: string[] = alertIdsRaw ? JSON.parse(alertIdsRaw) : [];

      const embed = new EmbedBuilder()
        .setColor(0x9b59b6)
        .setTitle("🛡️ Sitarama Guard — Status")
        .addFields(
          {
            name: "Monitored Channel",
            value: monitorId ? `<#${monitorId}>` : "Not set — use `/guardset monitor`",
          },
          {
            name: "Alert Recipients",
            value:
              alertIds.length > 0
                ? alertIds.map((id) => `<@${id}>`).join(", ")
                : "None set — use `/guardset addalert`",
          },
        )
        .setTimestamp();

      await interaction.reply({ embeds: [embed], ephemeral: true });
    }
  },
};

export const MODBOT_COMMANDS = [guardsetCommand];
