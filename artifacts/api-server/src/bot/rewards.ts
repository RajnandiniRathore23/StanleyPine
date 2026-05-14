export interface Reward {
  name: string;
  emoji: string;
  description: string;
  streakRequired: number;
}

export const REWARDS: Reward[] = [
  { name: "Seeker", emoji: "🌱", description: "3-day streak", streakRequired: 3 },
  { name: "Devotee", emoji: "🕯️", description: "7-day streak", streakRequired: 7 },
  { name: "Sadhaka", emoji: "📿", description: "14-day streak", streakRequired: 14 },
  { name: "Yogi", emoji: "🧘", description: "30-day streak", streakRequired: 30 },
  { name: "Tapasvi", emoji: "🔥", description: "60-day streak", streakRequired: 60 },
  { name: "Siddha", emoji: "✨", description: "108-day streak", streakRequired: 108 },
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
