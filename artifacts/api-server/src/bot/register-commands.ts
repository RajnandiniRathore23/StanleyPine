import { REST, Routes } from "discord.js";
import { ALL_COMMANDS } from "./commands.js";
import { logger } from "../lib/logger.js";

export async function registerCommands() {
  const token = process.env.DISCORD_BOT_TOKEN;
  const clientId = process.env.DISCORD_CLIENT_ID;
  const guildId = process.env.DISCORD_GUILD_ID;

  if (!token || !clientId) {
    logger.warn("Missing DISCORD_BOT_TOKEN or DISCORD_CLIENT_ID — skipping command registration");
    return;
  }

  const rest = new REST({ version: "10" }).setToken(token);
  const body = ALL_COMMANDS.map((c) => c.data.toJSON());

  // Try guild-scoped first (instant), fall back to global (takes up to 1 hour to propagate)
  if (guildId) {
    try {
      logger.info({ guildId }, "Registering slash commands (guild-scoped)...");
      await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body });
      logger.info("Guild slash commands registered successfully");
      return;
    } catch (err) {
      logger.warn({ err }, "Guild command registration failed, falling back to global registration");
    }
  }

  try {
    logger.info("Registering slash commands (global)...");
    await rest.put(Routes.applicationCommands(clientId), { body });
    logger.info("Global slash commands registered successfully (may take up to 1 hour to appear)");
  } catch (err) {
    logger.error({ err }, "Failed to register slash commands globally");
  }
}
