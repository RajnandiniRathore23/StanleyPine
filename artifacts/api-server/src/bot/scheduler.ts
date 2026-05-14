import cron from "node-cron";
import { type Client, EmbedBuilder } from "discord.js";
import { getUsersWithRemindersEnabled, getUsersWhoLoggedToday, getStreak } from "./db-helpers.js";
import { getRewardForStreak } from "./rewards.js";
import { logger } from "../lib/logger.js";

export function startScheduler(client: Client) {
  // Run every day at 8 PM UTC
  cron.schedule("0 20 * * *", async () => {
    logger.info("Running daily reminder check");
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
      logger.error({ err }, "Error in daily reminder scheduler");
    }
  });

  logger.info("Daily reminder scheduler started (8 PM UTC)");
}
