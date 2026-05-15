import {
  SlashCommandBuilder,
  ChatInputCommandInteraction,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  GuildMember,
  PermissionFlagsBits,
  ChannelType,
} from "discord.js";
import {
  logChant,
  getDailySummary,
  getStreak,
  setReminders,
  ensureUser,
  getLeaderboard,
  addRoundsForUser,
  setStreakForUser,
  getServerReport,
  getSetting,
  setSetting,
  getLoggedDates,
} from "./db-helpers.js";
import { getRewardForStreak, getNewReward, REWARDS } from "./rewards.js";
import { assignRewardRole } from "./roles.js";

const MALA_ROUNDS = 108;

const CHANTS = [
  { name: "Sitarama Nama Japa",           value: "sitarama nama japa" },
  { name: "Sita Nama Japa",               value: "sita nama japa" },
  { name: "Rama Nama Japa",               value: "rama nama japa" },
  { name: "Sita Sharanagati Mantra Japa", value: "sita sharanagati mantra japa" },
  { name: "Rama Sharanagati Mantra Japa", value: "rama sharanagati mantra japa" },
];

function dateLabel(date: string) {
  const today = new Date().toISOString().slice(0, 10);
  if (date === today) return "Today";
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  if (date === yesterday) return "Yesterday";
  return date;
}

function streakBar(streak: number): string {
  const milestones = [3, 7, 14, 30, 60, 108];
  const next = milestones.find((m) => m > streak) ?? 108;
  const prev = milestones.filter((m) => m <= streak).at(-1) ?? 0;
  const range = next - prev;
  const filled = range > 0 ? Math.round(((streak - prev) / range) * 10) : 10;
  const bar = "█".repeat(filled) + "░".repeat(10 - filled);
  return `${bar} ${streak}/${next}`;
}

async function handleRewardRole(
  interaction: ChatInputCommandInteraction,
  newReward: ReturnType<typeof getNewReward>,
) {
  if (!newReward || !interaction.guild || !(interaction.member instanceof GuildMember)) return;
  await assignRewardRole(interaction.guild, interaction.member, newReward);
}

// /log <chant> [rounds]
export const logCommand = {
  data: new SlashCommandBuilder()
    .setName("log")
    .setDescription("Log mala rounds for a chant")
    .addStringOption((o) =>
      o
        .setName("chant")
        .setDescription("Which chant to log")
        .setRequired(true)
        .addChoices(...CHANTS),
    )
    .addIntegerOption((o) =>
      o.setName("rounds").setDescription("Number of malas (default: 1)").setRequired(false).setMinValue(1),
    ),
  async execute(interaction: ChatInputCommandInteraction) {
    const chant = interaction.options.getString("chant", true);
    const rounds = interaction.options.getInteger("rounds") ?? 1;
    const user = interaction.user;

    const { oldStreak, newStreak } = await logChant(user.id, user.username, chant, rounds);
    const newReward = getNewReward(oldStreak, newStreak);
    const currentReward = getRewardForStreak(newStreak);

    await handleRewardRole(interaction, newReward);

    const chantLabel = CHANTS.find((c) => c.value === chant)?.name ?? chant;

    const embed = new EmbedBuilder()
      .setColor(0x9b59b6)
      .setTitle(`${currentReward?.emoji ?? "📿"} Chant Logged`)
      .addFields(
        { name: "Chant", value: chantLabel, inline: true },
        { name: "Rounds", value: `${rounds} mala${rounds > 1 ? "s" : ""} (${rounds * MALA_ROUNDS} reps)`, inline: true },
        { name: "Streak", value: `🔥 ${newStreak} day${newStreak !== 1 ? "s" : ""}`, inline: true },
      )
      .setFooter({ text: "Use /summary to see today's full practice" })
      .setTimestamp();

    if (newReward) {
      embed.addFields({
        name: `🎉 Reward Unlocked: ${newReward.name} ${newReward.emoji}`,
        value: `${newReward.description} — you've been given the **${newReward.roleName}** role!`,
      });
    }

    await interaction.reply({ embeds: [embed] });
  },
};

// /counter <chant> — interactive button counter
export const counterCommand = {
  data: new SlashCommandBuilder()
    .setName("counter")
    .setDescription("Start an interactive mala counter")
    .addStringOption((o) =>
      o
        .setName("chant")
        .setDescription("Which chant to count")
        .setRequired(true)
        .addChoices(...CHANTS),
    ),
  async execute(interaction: ChatInputCommandInteraction) {
    const chant = interaction.options.getString("chant", true);
    const chantLabel = CHANTS.find((c) => c.value === chant)?.name ?? chant;
    let count = 0;

    const buildEmbed = () =>
      new EmbedBuilder()
        .setColor(0x9b59b6)
        .setTitle(`📿 ${chantLabel}`)
        .setDescription(
          `**${count}** mala${count !== 1 ? "s" : ""} counted\n*${count * MALA_ROUNDS} repetitions*`,
        )
        .setFooter({ text: "+1 or +5 to add malas · Done to save · Cancel to discard" });

    const buildRow = (disabled = false) =>
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId("plus1")
          .setLabel("+1 Mala")
          .setStyle(ButtonStyle.Primary)
          .setDisabled(disabled),
        new ButtonBuilder()
          .setCustomId("plus5")
          .setLabel("+5 Malas")
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(disabled),
        new ButtonBuilder()
          .setCustomId("done")
          .setLabel("✓ Done")
          .setStyle(ButtonStyle.Success)
          .setDisabled(disabled || count === 0),
        new ButtonBuilder()
          .setCustomId("cancel")
          .setLabel("✗ Cancel")
          .setStyle(ButtonStyle.Danger)
          .setDisabled(disabled),
      );

    const reply = await interaction.reply({
      embeds: [buildEmbed()],
      components: [buildRow()],
      ephemeral: true,
    });

    const collector = reply.createMessageComponentCollector({
      componentType: ComponentType.Button,
      time: 10 * 60 * 1000,
      filter: (i) => i.user.id === interaction.user.id,
    });

    collector.on("collect", async (btn) => {
      if (btn.customId === "plus1") {
        count += 1;
        await btn.update({ embeds: [buildEmbed()], components: [buildRow()] });
      } else if (btn.customId === "plus5") {
        count += 5;
        await btn.update({ embeds: [buildEmbed()], components: [buildRow()] });
      } else if (btn.customId === "done") {
        collector.stop("done");
        const { oldStreak, newStreak } = await logChant(
          interaction.user.id,
          interaction.user.username,
          chant,
          count,
        );
        const newReward = getNewReward(oldStreak, newStreak);
        const currentReward = getRewardForStreak(newStreak);

        await handleRewardRole(interaction, newReward);

        const doneEmbed = new EmbedBuilder()
          .setColor(0x2ecc71)
          .setTitle(`${currentReward?.emoji ?? "📿"} Session Saved`)
          .addFields(
            { name: "Chant", value: chantLabel, inline: true },
            {
              name: "Rounds",
              value: `${count} mala${count !== 1 ? "s" : ""} (${count * MALA_ROUNDS} reps)`,
              inline: true,
            },
            { name: "Streak", value: `🔥 ${newStreak} day${newStreak !== 1 ? "s" : ""}`, inline: true },
          )
          .setTimestamp();

        if (newReward) {
          doneEmbed.addFields({
            name: `🎉 Reward Unlocked: ${newReward.name} ${newReward.emoji}`,
            value: `${newReward.description} — you've been given the **${newReward.roleName}** role!`,
          });
        }

        await btn.update({ embeds: [doneEmbed], components: [buildRow(true)] });
      } else if (btn.customId === "cancel") {
        collector.stop("cancel");
        await btn.update({
          embeds: [new EmbedBuilder().setColor(0x95a5a6).setTitle("Session cancelled")],
          components: [],
        });
      }
    });

    collector.on("end", async (_, reason) => {
      if (reason === "time") {
        await interaction.editReply({ components: [buildRow(true)] }).catch(() => {});
      }
    });
  },
};

// /summary [date]
export const summaryCommand = {
  data: new SlashCommandBuilder()
    .setName("summary")
    .setDescription("View your chanting summary")
    .addStringOption((o) =>
      o
        .setName("date")
        .setDescription("Date in YYYY-MM-DD format (default: today)")
        .setRequired(false),
    ),
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply();
    const date = interaction.options.getString("date") ?? undefined;
    const { chants, date: d } = await getDailySummary(interaction.user.id, date);
    const streak = await getStreak(interaction.user.id);
    const currentReward = streak ? getRewardForStreak(streak.currentStreak) : null;

    const embed = new EmbedBuilder()
      .setColor(0x9b59b6)
      .setTitle(`📿 ${dateLabel(d)} — ${interaction.user.displayName}`)
      .setTimestamp();

    if (chants.length === 0) {
      embed.setDescription("No chants logged for this day.\nUse `/log` or `/counter` to record your practice.");
    } else {
      const totalRounds = chants.reduce((s, c) => s + c.rounds, 0);
      const totalReps = totalRounds * MALA_ROUNDS;

      const lines = chants.map((c) => {
        const label = CHANTS.find((ch) => ch.value === c.chantName)?.name ?? c.chantName;
        const barFilled = Math.min(c.rounds, 10);
        const bar = "▓".repeat(barFilled) + "░".repeat(10 - barFilled);
        return `**${label}**\n\`${bar}\` ${c.rounds} mala${c.rounds !== 1 ? "s" : ""} · ${c.rounds * MALA_ROUNDS} reps`;
      });

      embed.setDescription(lines.join("\n\n"));
      embed.addFields({ name: "Total", value: `${totalRounds} malas · ${totalReps} reps`, inline: true });
    }

    if (streak) {
      embed.addFields(
        { name: "🔥 Streak", value: `\`${streakBar(streak.currentStreak)}\``, inline: false },
        { name: "Best Streak", value: `${streak.longestStreak} days`, inline: true },
        { name: "Total Malas", value: `${streak.totalRounds}`, inline: true },
      );
      if (currentReward) {
        embed.addFields({ name: "Rank", value: `${currentReward.emoji} ${currentReward.name}`, inline: true });
      }
    }

    await interaction.editReply({ embeds: [embed] });
  },
};

// /streak
export const streakCommand = {
  data: new SlashCommandBuilder()
    .setName("streak")
    .setDescription("View your streak and rewards"),
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply();
    await ensureUser(interaction.user.id, interaction.user.username);
    const streak = await getStreak(interaction.user.id);

    const embed = new EmbedBuilder()
      .setColor(0xf39c12)
      .setTitle(`🔥 Streak — ${interaction.user.displayName}`)
      .setTimestamp();

    if (!streak || streak.currentStreak === 0) {
      embed.setDescription("No streak yet. Log your first chant today with `/log`!");
    } else {
      const currentReward = getRewardForStreak(streak.currentStreak);
      embed.setDescription(
        `Current streak: **${streak.currentStreak} day${streak.currentStreak !== 1 ? "s" : ""}** ${currentReward?.emoji ?? ""}\n\`${streakBar(streak.currentStreak)}\``,
      );
      embed.addFields(
        { name: "Best Streak", value: `${streak.longestStreak} days`, inline: true },
        { name: "Total Malas", value: `${streak.totalRounds}`, inline: true },
        {
          name: "Rank",
          value: currentReward ? `${currentReward.emoji} ${currentReward.name}` : "Keep going! 🌱",
          inline: true,
        },
      );
    }

    const lines = REWARDS.map((r) => {
      const earned = streak && streak.currentStreak >= r.streakRequired;
      return `${earned ? "✅" : "⬜"} ${r.emoji} **${r.name}** — ${r.streakRequired} days`;
    });
    embed.addFields({ name: "Rewards Ladder", value: lines.join("\n") });

    await interaction.editReply({ embeds: [embed] });
  },
};

// /reminders on|off
export const remindersCommand = {
  data: new SlashCommandBuilder()
    .setName("reminders")
    .setDescription("Toggle daily reminder DMs")
    .addStringOption((o) =>
      o
        .setName("toggle")
        .setDescription("on or off")
        .setRequired(true)
        .addChoices({ name: "on", value: "on" }, { name: "off", value: "off" }),
    ),
  async execute(interaction: ChatInputCommandInteraction) {
    const toggle = interaction.options.getString("toggle", true);
    await ensureUser(interaction.user.id, interaction.user.username);
    await setReminders(interaction.user.id, toggle === "on");
    await interaction.reply({
      content:
        toggle === "on"
          ? "🔔 Daily reminders enabled. I'll DM you each evening if you haven't logged yet."
          : "🔕 Daily reminders disabled.",
      ephemeral: true,
    });
  },
};

// /seva — admin-only adjustments
export const sevaCommand = {
  data: new SlashCommandBuilder()
    .setName("seva")
    .setDescription("Admin: manually award rounds or adjust a practitioner's streak")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((sub) =>
      sub
        .setName("rounds")
        .setDescription("Award bonus mala rounds to a user")
        .addUserOption((o) => o.setName("user").setDescription("The practitioner").setRequired(true))
        .addStringOption((o) =>
          o
            .setName("chant")
            .setDescription("Which chant to credit")
            .setRequired(true)
            .addChoices(...CHANTS),
        )
        .addIntegerOption((o) =>
          o.setName("rounds").setDescription("Number of malas to add").setRequired(true).setMinValue(1),
        )
        .addStringOption((o) =>
          o
            .setName("date")
            .setDescription("Date to credit (YYYY-MM-DD, default: today)")
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("streak")
        .setDescription("Set a user's current streak manually")
        .addUserOption((o) => o.setName("user").setDescription("The practitioner").setRequired(true))
        .addIntegerOption((o) =>
          o.setName("days").setDescription("Streak value in days").setRequired(true).setMinValue(0),
        ),
    ),
  async execute(interaction: ChatInputCommandInteraction) {
    const sub = interaction.options.getSubcommand(true);
    const target = interaction.options.getUser("user", true);
    const today = new Date().toISOString().slice(0, 10);

    if (sub === "rounds") {
      const chant = interaction.options.getString("chant", true);
      const rounds = interaction.options.getInteger("rounds", true);
      const date = interaction.options.getString("date") ?? today;
      const chantLabel = CHANTS.find((c) => c.value === chant)?.name ?? chant;

      const { newStreak, oldStreak } = await addRoundsForUser(
        target.id,
        target.username,
        chant,
        rounds,
        date,
      );
      const newReward = getNewReward(oldStreak, newStreak);

      // Assign role if reward unlocked and member is available
      if (newReward && interaction.guild) {
        const member = await interaction.guild.members.fetch(target.id).catch(() => null);
        if (member) await assignRewardRole(interaction.guild, member, newReward);
      }

      const embed = new EmbedBuilder()
        .setColor(0x57f287)
        .setTitle("✅ Seva Applied — Rounds Added")
        .addFields(
          { name: "Practitioner", value: `<@${target.id}>`, inline: true },
          { name: "Chant", value: chantLabel, inline: true },
          { name: "Rounds Added", value: `${rounds} mala${rounds !== 1 ? "s" : ""} (${rounds * MALA_ROUNDS} reps)`, inline: true },
          { name: "Date", value: date, inline: true },
          { name: "Streak", value: `🔥 ${newStreak} days`, inline: true },
        )
        .setFooter({ text: `Applied by ${interaction.user.username}` })
        .setTimestamp();

      if (newReward) {
        embed.addFields({
          name: `🎉 Reward Unlocked: ${newReward.name} ${newReward.emoji}`,
          value: newReward.description,
        });
      }

      await interaction.reply({ embeds: [embed] });
    } else if (sub === "streak") {
      const days = interaction.options.getInteger("days", true);
      await setStreakForUser(target.id, days);

      const reward = getRewardForStreak(days);

      // Assign matching role if guild member is available
      if (reward && interaction.guild) {
        const member = await interaction.guild.members.fetch(target.id).catch(() => null);
        if (member) await assignRewardRole(interaction.guild, member, reward);
      }

      const embed = new EmbedBuilder()
        .setColor(0x57f287)
        .setTitle("✅ Seva Applied — Streak Updated")
        .addFields(
          { name: "Practitioner", value: `<@${target.id}>`, inline: true },
          { name: "New Streak", value: `🔥 ${days} day${days !== 1 ? "s" : ""}`, inline: true },
          { name: "Rank", value: reward ? `${reward.emoji} ${reward.name}` : "None yet", inline: true },
        )
        .setFooter({ text: `Applied by ${interaction.user.username}` })
        .setTimestamp();

      await interaction.reply({ embeds: [embed] });
    }
  },
};

// /report
export const reportCommand = {
  data: new SlashCommandBuilder()
    .setName("report")
    .setDescription("Server-wide chanting summary for the week or month")
    .addStringOption((o) =>
      o
        .setName("period")
        .setDescription("Time period (default: week)")
        .setRequired(false)
        .addChoices({ name: "This week (7 days)", value: "week" }, { name: "This month (30 days)", value: "month" }),
    ),
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply();
    const period = (interaction.options.getString("period") ?? "week") as "week" | "month";
    const report = await getServerReport(period);

    const periodLabel = period === "week" ? "Last 7 Days" : "Last 30 Days";
    const CHANT_LABELS: Record<string, string> = {
      "sitarama nama japa":           "Sitarama Nama Japa",
      "sita nama japa":               "Sita Nama Japa",
      "rama nama japa":               "Rama Nama Japa",
      "sita sharanagati mantra japa": "Sita Sharanagati Mantra Japa",
      "rama sharanagati mantra japa": "Rama Sharanagati Mantra Japa",
    };

    const embed = new EmbedBuilder()
      .setColor(0x9b59b6)
      .setTitle(`📊 Sangha Report — ${periodLabel}`)
      .setFooter({ text: `${report.startDate} → ${report.endDate}` })
      .setTimestamp();

    if (report.totalMalas === 0) {
      embed.setDescription("No chants logged in this period yet. Start with `/log`!");
    } else {
      embed.addFields(
        { name: "🙏 Total Malas", value: `${report.totalMalas.toLocaleString()}`, inline: true },
        { name: "📿 Total Reps", value: `${report.totalReps.toLocaleString()}`, inline: true },
        { name: "👥 Active Practitioners", value: `${report.activePractitioners}`, inline: true },
      );

      if (report.topStreakHolder) {
        embed.addFields({
          name: "🔥 Longest Active Streak",
          value: `**${report.topStreakHolder.username}** — ${report.topStreakHolder.streak} days`,
          inline: false,
        });
      }

      if (report.chantBreakdown.length > 0) {
        const maxRounds = report.chantBreakdown[0]!.rounds;
        const lines = report.chantBreakdown.map((c) => {
          const label = CHANT_LABELS[c.name] ?? c.name;
          const barFilled = maxRounds > 0 ? Math.round((c.rounds / maxRounds) * 10) : 0;
          const bar = "▓".repeat(barFilled) + "░".repeat(10 - barFilled);
          const pct = maxRounds > 0 ? Math.round((c.rounds / report.totalMalas) * 100) : 0;
          return `**${label}**\n\`${bar}\` ${c.rounds} malas (${pct}%)`;
        });
        embed.addFields({ name: "Chant Breakdown", value: lines.join("\n\n") });
      }
    }

    await interaction.editReply({ embeds: [embed] });
  },
};

const MEDALS = ["🥇", "🥈", "🥉"];

// /leaderboard
export const leaderboardCommand = {
  data: new SlashCommandBuilder()
    .setName("leaderboard")
    .setDescription("Top practitioners by current streak"),
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply();
    const entries = await getLeaderboard(10);

    const embed = new EmbedBuilder()
      .setColor(0xf39c12)
      .setTitle("📿 Japa Leaderboard")
      .setTimestamp();

    if (entries.length === 0) {
      embed.setDescription("No one has logged yet. Be the first with `/log`!");
    } else {
      const lines = entries.map((e, i) => {
        const medal = MEDALS[i] ?? `${i + 1}.`;
        const reward = getRewardForStreak(e.currentStreak);
        const rank = reward ? `${reward.emoji} ${reward.name}` : "—";
        return `${medal} **${e.username}** — 🔥 ${e.currentStreak}d streak · ${e.totalRounds} malas · ${rank}`;
      });
      embed.setDescription(lines.join("\n"));
    }

    await interaction.editReply({ embeds: [embed] });
  },
};

// /missed
export const missedCommand = {
  data: new SlashCommandBuilder()
    .setName("missed")
    .setDescription("See which days you didn't log in the past week or month")
    .addStringOption((o) =>
      o
        .setName("period")
        .setDescription("How far back to look (default: week)")
        .setRequired(false)
        .addChoices(
          { name: "Past week (7 days)", value: "week" },
          { name: "Past month (30 days)", value: "month" },
        ),
    ),
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply({ ephemeral: true });
    const period = interaction.options.getString("period") ?? "week";
    const days = period === "month" ? 30 : 7;

    const loggedDates = await getLoggedDates(interaction.user.id, days);

    const today = new Date();
    const allDays: string[] = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      allDays.push(d.toISOString().slice(0, 10));
    }

    const missed = allDays.filter((d) => !loggedDates.has(d));
    const logged = allDays.filter((d) => loggedDates.has(d));
    const todayStr = today.toISOString().slice(0, 10);

    const lines = allDays.map((d) => {
      const isToday = d === todayStr;
      const didLog = loggedDates.has(d);
      const icon = didLog ? "✅" : isToday ? "🕯️" : "❌";
      const label = isToday ? `${d} *(today)*` : d;
      return `${icon} ${label}`;
    });

    const streak = await getStreak(interaction.user.id);

    const embed = new EmbedBuilder()
      .setColor(missed.length === 0 ? 0x57f287 : 0xe67e22)
      .setTitle(`📅 Practice Log — Past ${days} Days`)
      .setDescription(lines.join("\n"))
      .addFields(
        { name: "✅ Days logged", value: `${logged.length}`, inline: true },
        { name: "❌ Days missed", value: `${missed.length}`, inline: true },
        { name: "🔥 Current streak", value: `${streak?.currentStreak ?? 0} days`, inline: true },
      )
      .setTimestamp();

    if (missed.length === 0) {
      embed.setFooter({ text: "Perfect! No missed days in this period. 🙏" });
    } else if (missed.length === 1 && missed[0] !== todayStr) {
      embed.setFooter({ text: "Just one gap — you can do this!" });
    } else {
      embed.setFooter({ text: "Use /log or /counter to keep the flame going." });
    }

    await interaction.editReply({ embeds: [embed] });
  },
};

// /setchannel — admin sets the daily summary channel
export const setchannelCommand = {
  data: new SlashCommandBuilder()
    .setName("setchannel")
    .setDescription("Admin: set the channel for daily sangha summaries")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addChannelOption((o) =>
      o
        .setName("channel")
        .setDescription("The text channel to post daily summaries in")
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(true),
    ),
  async execute(interaction: ChatInputCommandInteraction) {
    const channel = interaction.options.getChannel("channel", true);
    await setSetting("summary_channel_id", channel.id);

    const current = await getSetting("summary_channel_id");
    const embed = new EmbedBuilder()
      .setColor(0x57f287)
      .setTitle("✅ Daily Summary Channel Set")
      .setDescription(
        `The sangha will receive a daily summary in <#${current}> every evening at 8 PM UTC.\n\nUse this command again to change it, or use \`/report\` any time for an on-demand summary.`,
      )
      .setTimestamp();

    await interaction.reply({ embeds: [embed], ephemeral: true });
  },
};

export const ALL_COMMANDS = [
  logCommand,
  counterCommand,
  summaryCommand,
  streakCommand,
  leaderboardCommand,
  reportCommand,
  missedCommand,
  sevaCommand,
  setchannelCommand,
  remindersCommand,
];
