import cron from "node-cron";
import { type Client, EmbedBuilder } from "discord.js";
import {
  getUsersWithRemindersEnabled,
  getUsersWhoLoggedToday,
  getStreak,
  getServerReport,
  getSetting,
} from "./db-helpers.js";
import { getRewardForStreak } from "./rewards.js";
import { logger } from "../lib/logger.js";

const CHANT_LABELS: Record<string, string> = {
  "sitarama nama japa":           "Sitarama Nama Japa",
  "sita nama japa":               "Sita Nama Japa",
  "rama nama japa":               "Rama Nama Japa",
  "sita sharanagati mantra japa": "Sita Sharanagati Mantra Japa",
  "rama sharanagati mantra japa": "Rama Sharanagati Mantra Japa",
};

async function sendDailySummary(client: Client) {
  const channelId = await getSetting("summary_channel_id");
  if (!channelId) return;

  try {
    const channel = await client.channels.fetch(channelId);
    if (!channel || !channel.isTextBased()) return;

    const report = await getServerReport("week");
    const today = new Date().toISOString().slice(0, 10);

    const embed = new EmbedBuilder()
      .setColor(0x9b59b6)
      .setTitle("🌙 Daily Sangha Summary")
      .setFooter({ text: today })
      .setTimestamp();

    if (report.totalMalas === 0) {
      embed.setDescription("No chants logged today. May tomorrow bring renewed practice. 🙏");
    } else {
      embed.addFields(
        { name: "🙏 Today's Malas", value: `${report.totalMalas.toLocaleString()}`, inline: true },
        { name: "📿 Total Reps", value: `${report.totalReps.toLocaleString()}`, inline: true },
        { name: "👥 Practitioners", value: `${report.activePractitioners}`, inline: true },
      );

      if (report.topStreakHolder) {
        const rewardIcon = report.topStreakHolder.streak > 0
          ? getRewardForStreak(report.topStreakHolder.streak)?.emoji ?? "🔥"
          : "🔥";
        embed.addFields({
          name: "🔥 Leading Streak",
          value: `${rewardIcon} **${report.topStreakHolder.username}** — ${report.topStreakHolder.streak} days`,
        });
      }

      if (report.chantBreakdown.length > 0) {
        const maxRounds = report.chantBreakdown[0]!.rounds;
        const lines = report.chantBreakdown.map((c) => {
          const label = CHANT_LABELS[c.name] ?? c.name;
          const barFilled = maxRounds > 0 ? Math.round((c.rounds / maxRounds) * 10) : 0;
          const bar = "▓".repeat(barFilled) + "░".repeat(10 - barFilled);
          return `**${label}**\n\`${bar}\` ${c.rounds} malas`;
        });
        embed.addFields({ name: "Chant Breakdown", value: lines.join("\n\n") });
      }

      embed.addFields({
        name: "\u200b",
        value: "Use `/report` for a full weekly or monthly view.",
      });
    }

    await (channel as import("discord.js").TextChannel).send({ embeds: [embed] });
    logger.info({ channelId }, "Daily sangha summary posted");
  } catch (err) {
    logger.error({ err }, "Failed to post daily sangha summary");
  }
}

async function sendPersonalReminders(client: Client) {
  try {
    const usersWithReminders = await getUsersWithRemindersEnabled();
    const usersWhoLogged = await getUsersWhoLoggedToday();

    for (const discordId of usersWithReminders) {
      if (usersWhoLogged.has(discordId)) continue;

      try {
        const user = await client.users.fetch(discordId);
        const streak = await getStreak(discordId);
        const currentReward = streak ? getRewardForStreak(streak.currentStreak) : null;

        const embed = new EmbedBuilder()
          .setColor(0xe67e22)
          .setTitle("🕯️ Daily Practice Reminder")
          .setDescription(
            "You haven't logged your mala rounds today yet.\n\nEven one mala keeps the flame alive — your streak is waiting. 🙏",
          )
          .setTimestamp();

        if (streak && streak.currentStreak > 0) {
          embed.addFields({
            name: "Your Streak",
            value: `🔥 ${streak.currentStreak} day${streak.currentStreak !== 1 ? "s" : ""} ${currentReward?.emoji ?? ""}`,
          });
        }

        embed.addFields({ name: "Log now", value: "Use `/log` in the server to record your practice." });

        await user.send({ embeds: [embed] });
      } catch {
        // User may have DMs disabled — silently skip
      }
    }
  } catch (err) {
    logger.error({ err }, "Error in personal reminder loop");
  }
}

export function startScheduler(client: Client) {
  // Run every day at 8 PM UTC — personal reminders + sangha summary
  cron.schedule("0 20 * * *", async () => {
    logger.info("Running daily scheduler");
    await Promise.all([
      sendPersonalReminders(client),
      sendDailySummary(client),
    ]);
  });

  logger.info("Daily scheduler started (8 PM UTC)");
}
