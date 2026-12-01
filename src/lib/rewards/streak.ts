/**
 * Streak rules (the database computes the authoritative values in streak_state(); this
 * mirrors it for display logic and tests). Dates are calendar days (YYYY-MM-DD) in the
 * platform time zone (Africa/Johannesburg). A day counts when the learner completed
 * something qualifying: a lesson, a passed quiz, a passed SQL challenge or a passed project.
 */
export type StreakState = { current: number; longest: number; lastActivityDate: string | null };

const DAY = 86_400_000;
const toTime = (d: string) => Date.parse(`${d}T00:00:00Z`);

/** Calendar date of an instant in a time zone, as YYYY-MM-DD. */
export function localDay(at: Date, timeZone = "Africa/Johannesburg"): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

export function computeStreak(activityDates: Iterable<string>, today: string): StreakState {
  const days = [...new Set(activityDates)].filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= today).sort();
  if (!days.length) return { current: 0, longest: 0, lastActivityDate: null };
  let longest = 1;
  let run = 1;
  for (let i = 1; i < days.length; i++) {
    run = toTime(days[i]!) - toTime(days[i - 1]!) === DAY ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  const last = days[days.length - 1]!;
  // Today's streak is still alive if the last qualifying day was today or yesterday.
  const alive = (toTime(today) - toTime(last)) / DAY <= 1;
  return { current: alive ? run : 0, longest, lastActivityDate: last };
}

/** Friendly streak line for the dashboard. */
export function streakMessage(s: StreakState, today: string): string {
  if (s.current === 0) return s.longest ? `Your longest streak is ${s.longest} days. Complete something today to start a new one.` : "Complete a lesson today to start a streak.";
  if (s.lastActivityDate === today) return `You’ve learned ${s.current} ${s.current === 1 ? "day" : "days"} in a row.`;
  return `${s.current}-day streak. Complete something today to keep it going.`;
}
