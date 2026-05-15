import { db } from "@workspace/db";
import {
  usersTable,
  chantsTable,
  streaksTable,
  guildSettingsTable,
  type InsertUser,
} from "@workspace/db/schema";
import { eq, and, desc, gte, lte } from "drizzle-orm";

function todayDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function ensureUser(discordId: string, username: string) {
  const existing = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.discordId, discordId))
    .limit(1);
  if (existing.length > 0) return existing[0]!;
  const [created] = await db
    .insert(usersTable)
    .values({ discordId, username })
    .returning();
  return created!;
}

export async function logChant(
  discordId: string,
  username: string,
  chantName: string,
  rounds: number,
): Promise<{ oldStreak: number; newStreak: number }> {
  await ensureUser(discordId, username);
  const date = todayDate();

  const existing = await db
    .select()
    .from(chantsTable)
    .where(
      and(
        eq(chantsTable.discordId, discordId),
        eq(chantsTable.chantName, chantName),
        eq(chantsTable.date, date),
      ),
    )
    .limit(1);

  if (existing.length > 0) {
    await db
      .update(chantsTable)
      .set({ rounds: existing[0]!.rounds + rounds })
      .where(eq(chantsTable.id, existing[0]!.id));
  } else {
    await db.insert(chantsTable).values({ discordId, chantName, rounds, date });
  }

  return updateStreak(discordId);
}

export async function updateStreak(discordId: string): Promise<{ oldStreak: number; newStreak: number }> {
  const date = todayDate();
  const existing = await db
    .select()
    .from(streaksTable)
    .where(eq(streaksTable.discordId, discordId))
    .limit(1);

  const totalRoundsToday = await getTotalRoundsToday(discordId, date);
  const hasLoggedToday = totalRoundsToday > 0;

  if (existing.length === 0) {
    const streak = hasLoggedToday ? 1 : 0;
    await db.insert(streaksTable).values({
      discordId,
      currentStreak: streak,
      longestStreak: streak,
      lastLogDate: hasLoggedToday ? date : null,
      totalRounds: totalRoundsToday,
    });
    return { oldStreak: 0, newStreak: streak };
  }

  const row = existing[0]!;
  const oldStreak = row.currentStreak;

  if (!hasLoggedToday) return { oldStreak, newStreak: oldStreak };

  if (row.lastLogDate === date) {
    // already counted today, just update total
    const allRounds = await getAllRounds(discordId);
    await db
      .update(streaksTable)
      .set({ totalRounds: allRounds })
      .where(eq(streaksTable.discordId, discordId));
    return { oldStreak, newStreak: oldStreak };
  }

  const yesterday = getPreviousDate(date);
  const isConsecutive = row.lastLogDate === yesterday;
  const newStreak = isConsecutive ? row.currentStreak + 1 : 1;
  const longestStreak = Math.max(row.longestStreak, newStreak);
  const allRounds = await getAllRounds(discordId);

  await db
    .update(streaksTable)
    .set({ currentStreak: newStreak, longestStreak, lastLogDate: date, totalRounds: allRounds, updatedAt: new Date() })
    .where(eq(streaksTable.discordId, discordId));

  return { oldStreak, newStreak };
}

async function getTotalRoundsToday(discordId: string, date: string): Promise<number> {
  const rows = await db
    .select()
    .from(chantsTable)
    .where(and(eq(chantsTable.discordId, discordId), eq(chantsTable.date, date)));
  return rows.reduce((sum, r) => sum + r.rounds, 0);
}

async function getAllRounds(discordId: string): Promise<number> {
  const rows = await db
    .select()
    .from(chantsTable)
    .where(eq(chantsTable.discordId, discordId));
  return rows.reduce((sum, r) => sum + r.rounds, 0);
}

function getPreviousDate(date: string): string {
  const d = new Date(date);
  d.setDate(d.getDate() - 1);
  return d.toISOString().slice(0, 10);
}

export async function getDailySummary(discordId: string, date?: string) {
  const d = date ?? todayDate();
  const rows = await db
    .select()
    .from(chantsTable)
    .where(and(eq(chantsTable.discordId, discordId), eq(chantsTable.date, d)))
    .orderBy(desc(chantsTable.loggedAt));
  return { date: d, chants: rows };
}

export async function getStreak(discordId: string) {
  const rows = await db
    .select()
    .from(streaksTable)
    .where(eq(streaksTable.discordId, discordId))
    .limit(1);
  return rows[0] ?? null;
}

export async function getUsersWithRemindersEnabled(): Promise<string[]> {
  const rows = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.remindersEnabled, true));
  return rows.map((r) => r.discordId);
}

export async function getUsersWhoLoggedToday(): Promise<Set<string>> {
  const date = todayDate();
  const rows = await db
    .select()
    .from(chantsTable)
    .where(eq(chantsTable.date, date));
  return new Set(rows.map((r) => r.discordId));
}

export async function setReminders(discordId: string, enabled: boolean) {
  await db
    .update(usersTable)
    .set({ remindersEnabled: enabled })
    .where(eq(usersTable.discordId, discordId));
}

export interface LeaderboardEntry {
  discordId: string;
  username: string;
  currentStreak: number;
  longestStreak: number;
  totalRounds: number;
}

export async function addRoundsForUser(
  discordId: string,
  username: string,
  chantName: string,
  rounds: number,
  date: string,
): Promise<{ oldStreak: number; newStreak: number }> {
  await ensureUser(discordId, username);

  const existing = await db
    .select()
    .from(chantsTable)
    .where(
      and(
        eq(chantsTable.discordId, discordId),
        eq(chantsTable.chantName, chantName),
        eq(chantsTable.date, date),
      ),
    )
    .limit(1);

  if (existing.length > 0) {
    await db
      .update(chantsTable)
      .set({ rounds: existing[0]!.rounds + rounds })
      .where(eq(chantsTable.id, existing[0]!.id));
  } else {
    await db.insert(chantsTable).values({ discordId, chantName, rounds, date });
  }

  return updateStreak(discordId);
}

export async function setStreakForUser(discordId: string, streak: number): Promise<void> {
  const date = todayDate();
  const existing = await db
    .select()
    .from(streaksTable)
    .where(eq(streaksTable.discordId, discordId))
    .limit(1);

  if (existing.length === 0) {
    await db.insert(streaksTable).values({
      discordId,
      currentStreak: streak,
      longestStreak: streak,
      lastLogDate: date,
      totalRounds: 0,
    });
  } else {
    const longestStreak = Math.max(existing[0]!.longestStreak, streak);
    await db
      .update(streaksTable)
      .set({ currentStreak: streak, longestStreak, lastLogDate: date, updatedAt: new Date() })
      .where(eq(streaksTable.discordId, discordId));
  }
}

export interface ServerReport {
  period: string;
  startDate: string;
  endDate: string;
  totalMalas: number;
  totalReps: number;
  activePractitioners: number;
  topChant: { name: string; rounds: number } | null;
  chantBreakdown: { name: string; rounds: number }[];
  topStreakHolder: { username: string; streak: number } | null;
}

export async function getServerReport(period: "week" | "month"): Promise<ServerReport> {
  const today = new Date();
  const endDate = today.toISOString().slice(0, 10);

  const startDateObj = new Date(today);
  if (period === "week") {
    startDateObj.setDate(startDateObj.getDate() - 6);
  } else {
    startDateObj.setDate(startDateObj.getDate() - 29);
  }
  const startDate = startDateObj.toISOString().slice(0, 10);

  // All chant rows in the period
  const rows = await db
    .select()
    .from(chantsTable)
    .where(and(gte(chantsTable.date, startDate), lte(chantsTable.date, endDate)));

  const totalMalas = rows.reduce((s, r) => s + r.rounds, 0);
  const totalReps = totalMalas * 108;
  const activePractitioners = new Set(rows.map((r) => r.discordId)).size;

  // Chant breakdown
  const chantTotals = new Map<string, number>();
  for (const row of rows) {
    chantTotals.set(row.chantName, (chantTotals.get(row.chantName) ?? 0) + row.rounds);
  }
  const chantBreakdown = [...chantTotals.entries()]
    .map(([name, rounds]) => ({ name, rounds }))
    .sort((a, b) => b.rounds - a.rounds);

  const topChant = chantBreakdown[0] ?? null;

  // Top streak holder
  const streakRows = await db
    .select({ username: usersTable.username, currentStreak: streaksTable.currentStreak })
    .from(streaksTable)
    .innerJoin(usersTable, eq(streaksTable.discordId, usersTable.discordId))
    .orderBy(desc(streaksTable.currentStreak))
    .limit(1);

  const topStreakHolder = streakRows[0]
    ? { username: streakRows[0].username, streak: streakRows[0].currentStreak }
    : null;

  return {
    period,
    startDate,
    endDate,
    totalMalas,
    totalReps,
    activePractitioners,
    topChant,
    chantBreakdown,
    topStreakHolder,
  };
}

export async function getLoggedDates(discordId: string, days: number): Promise<Set<string>> {
  const endDate = new Date();
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - (days - 1));

  const rows = await db
    .select({ date: chantsTable.date })
    .from(chantsTable)
    .where(
      and(
        eq(chantsTable.discordId, discordId),
        gte(chantsTable.date, startDate.toISOString().slice(0, 10)),
        lte(chantsTable.date, endDate.toISOString().slice(0, 10)),
      ),
    );

  return new Set(rows.map((r) => r.date));
}

export async function getSetting(key: string): Promise<string | null> {
  const rows = await db
    .select()
    .from(guildSettingsTable)
    .where(eq(guildSettingsTable.key, key))
    .limit(1);
  return rows[0]?.value ?? null;
}

export async function setSetting(key: string, value: string): Promise<void> {
  const existing = await db
    .select()
    .from(guildSettingsTable)
    .where(eq(guildSettingsTable.key, key))
    .limit(1);
  if (existing.length > 0) {
    await db
      .update(guildSettingsTable)
      .set({ value, updatedAt: new Date() })
      .where(eq(guildSettingsTable.key, key));
  } else {
    await db.insert(guildSettingsTable).values({ key, value });
  }
}

export async function getLeaderboard(limit = 10): Promise<LeaderboardEntry[]> {
  const rows = await db
    .select({
      discordId: streaksTable.discordId,
      username: usersTable.username,
      currentStreak: streaksTable.currentStreak,
      longestStreak: streaksTable.longestStreak,
      totalRounds: streaksTable.totalRounds,
    })
    .from(streaksTable)
    .innerJoin(usersTable, eq(streaksTable.discordId, usersTable.discordId))
    .orderBy(desc(streaksTable.currentStreak), desc(streaksTable.totalRounds))
    .limit(limit);
  return rows;
}
