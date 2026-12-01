/**
 * Level progress, derived from total XP and the configured level table (xp_levels).
 * Pure and defensive: bad totals (NaN, negative, fractional) never produce NaN, negative
 * progress or more than 100%. The database's level_for_xp() uses the same rule.
 */
export type LevelDefinition = { level: number; title: string; minXp: number };

export type LevelProgress = {
  level: number;
  title: string;
  totalXp: number;
  levelMinXp: number;
  next: LevelDefinition | null;
  /** XP earned since reaching the current level. */
  xpIntoLevel: number;
  /** XP still needed to reach the next level (0 at the top level). */
  xpToNext: number;
  /** 0–100, progress from the current level's threshold to the next one (100 at the top). */
  percent: number;
  isMaxLevel: boolean;
};

export const DEFAULT_LEVELS: LevelDefinition[] = [
  { level: 1, title: "Explorer", minXp: 0 },
  { level: 2, title: "Learner", minXp: 250 },
  { level: 3, title: "Discoverer", minXp: 600 },
  { level: 4, title: "Problem Solver", minXp: 1000 },
  { level: 5, title: "Builder", minXp: 1500 },
  { level: 6, title: "Practitioner", minXp: 2200 },
  { level: 7, title: "Analyst", minXp: 3000 },
  { level: 8, title: "Specialist", minXp: 4000 },
  { level: 9, title: "Advanced Practitioner", minXp: 5500 },
  { level: 10, title: "Master Builder", minXp: 7500 },
];

export function safeXp(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export function levelProgress(totalXp: unknown, levels: LevelDefinition[] = DEFAULT_LEVELS): LevelProgress {
  const xp = safeXp(totalXp);
  const table = [...(levels.length ? levels : DEFAULT_LEVELS)].sort((a, b) => a.minXp - b.minXp);
  let index = 0;
  table.forEach((l, i) => { if (xp >= l.minXp) index = i; });
  const current = table[index]!;
  const next = table[index + 1] ?? null;
  const span = next ? next.minXp - current.minXp : 0;
  const into = Math.max(0, xp - current.minXp);
  const percent = next && span > 0 ? Math.min(100, Math.max(0, Math.floor((into / span) * 100))) : 100;
  return {
    level: current.level,
    title: current.title,
    totalXp: xp,
    levelMinXp: current.minXp,
    next,
    xpIntoLevel: into,
    xpToNext: next ? Math.max(0, next.minXp - xp) : 0,
    percent,
    isMaxLevel: !next,
  };
}
