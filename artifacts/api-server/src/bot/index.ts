import { Client, GatewayIntentBits, Events, type ChatInputCommandInteraction } from "discord.js";
import { ALL_COMMANDS } from "./commands.js";
import { registerCommands } from "./register-commands.js";
import { startScheduler } from "./scheduler.js";
import { logger } from "../lib/logger.js";

export async function startBot() {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) {
    logger.warn("DISCORD_BOT_TOKEN not set — bot will not start");
    return;
  }

  const client = new Client({
    intents: [GatewayIntentBits.Guilds],
  });

  const commandMap = new Map(ALL_COMMANDS.map((c) => [c.data.name, c]));

  client.once(Events.ClientReady, async (readyClient) => {
    logger.info({ tag: readyClient.user.tag }, "Discord bot ready");

    // Store client ID for command registration
    process.env.DISCORD_CLIENT_ID = readyClient.user.id;
    await registerCommands();
    startScheduler(client);
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isChatInputCommand()) return;

    const command = commandMap.get(interaction.commandName);
    if (!command) return;

    try {
      await command.execute(interaction as ChatInputCommandInteraction);
    } catch (err) {
      logger.error({ err, command: interaction.commandName }, "Command error");
      const msg = { content: "Something went wrong. Please try again.", ephemeral: true };
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp(msg).catch(() => {});
      } else {
        await interaction.reply(msg).catch(() => {});
      }
    }
  });

  await client.login(token);
}
