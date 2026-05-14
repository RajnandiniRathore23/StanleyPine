# Japa Counter — Discord Bot

A Discord bot for tracking daily mala chanting practice. Users log rounds by chant type, use an interactive counter, receive daily reminders, and earn rewards for maintaining streaks.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server + Discord bot (port 8080)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string
- Required secrets: `DISCORD_BOT_TOKEN`, `DISCORD_GUILD_ID`

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- Discord: discord.js v14
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- Scheduler: node-cron (daily reminders at 8 PM UTC)
- Build: esbuild (CJS bundle)

## Where things live

- `artifacts/api-server/src/bot/` — all Discord bot code
  - `index.ts` — bot startup, event listeners
  - `commands.ts` — all slash command definitions and handlers
  - `db-helpers.ts` — database query helpers
  - `rewards.ts` — streak reward thresholds and logic
  - `register-commands.ts` — slash command registration (guild-scoped with global fallback)
  - `scheduler.ts` — node-cron daily reminder job
- `lib/db/src/schema/mala.ts` — DB schema: users, chants, streaks tables

## Architecture decisions

- Bot runs inside the Express API server process — no separate process needed
- Slash commands register on startup: guild-scoped first (instant), falls back to global (≤1 hour propagation)
- Each chant+day combo is upserted — re-logging the same chant adds to the day's count
- Streak is calculated on each log: consecutive days from `lastLogDate`
- Reminders are DM-only; silently skipped if user has DMs disabled

## Product

- `/log <chant> [rounds]` — log mala rounds (default 1 mala = 108 reps)
- `/counter <chant>` — interactive button counter (+1, +5, Done, Cancel)
- `/summary [date]` — visual daily chanting box with progress bars
- `/streak` — streak display with rewards ladder (Seeker → Siddha)
- `/reminders on|off` — toggle daily 8 PM UTC DM reminders

Rewards: Seeker (3d) → Devotee (7d) → Sadhaka (14d) → Yogi (30d) → Tapasvi (60d) → Siddha (108d)

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

- The bot must be invited with `applications.commands` OAuth2 scope for guild-scoped commands to work instantly
- Without that scope, global commands are registered instead (takes up to 1 hour to appear)
- Re-invite URL: OAuth2 → URL Generator → check `bot` + `applications.commands` scopes in Discord dev portal
- `GuildMembers` privileged intent is NOT enabled — do not add it without enabling in dev portal first

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
