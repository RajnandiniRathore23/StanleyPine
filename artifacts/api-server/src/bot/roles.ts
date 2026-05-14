import { type Guild, type GuildMember, type Role } from "discord.js";
import { REWARDS, type Reward } from "./rewards.js";
import { logger } from "../lib/logger.js";

async function findOrCreateRole(guild: Guild, reward: Reward): Promise<Role | null> {
  try {
    await guild.roles.fetch();
    const existing = guild.roles.cache.find((r) => r.name === reward.roleName);
    if (existing) return existing;

    const created = await guild.roles.create({
      name: reward.roleName,
      color: reward.roleColor,
      reason: `Japa Counter reward role — ${reward.name} (${reward.streakRequired}-day streak)`,
      mentionable: false,
    });
    logger.info({ roleName: reward.roleName }, "Created reward role");
    return created;
  } catch (err) {
    logger.warn({ err, roleName: reward.roleName }, "Could not find or create role — bot may lack Manage Roles permission");
    return null;
  }
}

export async function assignRewardRole(guild: Guild, member: GuildMember, newReward: Reward): Promise<void> {
  const allRewardRoleNames = REWARDS.map((r) => r.roleName);

  // Remove all previous reward roles from the member
  const toRemove = member.roles.cache.filter((r) => allRewardRoleNames.includes(r.name));
  for (const [, role] of toRemove) {
    await member.roles.remove(role).catch((err) => {
      logger.warn({ err, roleName: role.name }, "Failed to remove old reward role");
    });
  }

  // Assign the new role
  const role = await findOrCreateRole(guild, newReward);
  if (!role) return;

  await member.roles.add(role).catch((err) => {
    logger.warn({ err, roleName: newReward.roleName }, "Failed to assign reward role");
  });
}
