import { pgTable, text, serial, integer, timestamp, boolean } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const usersTable = pgTable("users", {
  id: serial("id").primaryKey(),
  discordId: text("discord_id").notNull().unique(),
  username: text("username").notNull(),
  remindersEnabled: boolean("reminders_enabled").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const chantsTable = pgTable("chants", {
  id: serial("id").primaryKey(),
  discordId: text("discord_id").notNull(),
  chantName: text("chant_name").notNull(),
  rounds: integer("rounds").notNull().default(0),
  loggedAt: timestamp("logged_at").notNull().defaultNow(),
  date: text("date").notNull(), // YYYY-MM-DD format
});

export const streaksTable = pgTable("streaks", {
  id: serial("id").primaryKey(),
  discordId: text("discord_id").notNull().unique(),
  currentStreak: integer("current_streak").notNull().default(0),
  longestStreak: integer("longest_streak").notNull().default(0),
  lastLogDate: text("last_log_date"), // YYYY-MM-DD
  totalRounds: integer("total_rounds").notNull().default(0),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const guildSettingsTable = pgTable("guild_settings", {
  id: serial("id").primaryKey(),
  key: text("key").notNull().unique(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertUserSchema = createInsertSchema(usersTable).omit({ id: true, createdAt: true });
export const insertChantSchema = createInsertSchema(chantsTable).omit({ id: true, loggedAt: true });
export const insertStreakSchema = createInsertSchema(streaksTable).omit({ id: true, updatedAt: true });

export type User = typeof usersTable.$inferSelect;
export type Chant = typeof chantsTable.$inferSelect;
export type Streak = typeof streaksTable.$inferSelect;
export type InsertUser = z.infer<typeof insertUserSchema>;
export type InsertChant = z.infer<typeof insertChantSchema>;
export type InsertStreak = z.infer<typeof insertStreakSchema>;
