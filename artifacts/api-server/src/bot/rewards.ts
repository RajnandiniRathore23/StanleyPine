export interface Reward {
  name: string;
  emoji: string;
  description: string;
  streakRequired: number;
  roleName: string;
  roleColor: number;
}

export const REWARDS: Reward[] = [
  { name: "Ārambhī",      emoji: "🌱", description: "6-day streak",   streakRequired: 6,   roleName: "🌱 Ārambhī",      roleColor: 0x57f287 },
  { name: "Abhyāsī",      emoji: "🕯️", description: "12-day streak",  streakRequired: 12,  roleName: "🕯️ Abhyāsī",      roleColor: 0xfee75c },
  { name: "Niyamita",     emoji: "📿", description: "24-day streak",  streakRequired: 24,  roleName: "📿 Niyamita",     roleColor: 0xeb459e },
  { name: "Satata",       emoji: "🧘", description: "48-day streak",  streakRequired: 48,  roleName: "🧘 Satata",       roleColor: 0x5865f2 },
  { name: "Sthirahṛdaya", emoji: "🔥", description: "60-day streak",  streakRequired: 60,  roleName: "🔥 Sthirahṛdaya", roleColor: 0xed4245 },
  { name: "Samarpita",    emoji: "✨", description: "108-day streak", streakRequired: 108, roleName: "✨ Samarpita",    roleColor: 0xffd700 },
];

export function getRewardForStreak(streak: number): Reward | null {
  let reward: Reward | null = null;
  for (const r of REWARDS) {
    if (streak >= r.streakRequired) reward = r;
  }
  return reward;
}

export function getNewReward(oldStreak: number, newStreak: number): Reward | null {
  const thresholds = REWARDS.map((r) => r.streakRequired);
  for (const threshold of thresholds) {
    if (oldStreak < threshold && newStreak >= threshold) {
      return REWARDS.find((r) => r.streakRequired === threshold) ?? null;
    }
  }
  return null;
}
