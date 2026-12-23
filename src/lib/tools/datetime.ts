const DAY = 86_400_000;

export function currentTime(timeZone?: string, now = new Date()) {
  const zone = timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  try {
    return {
      time_zone: zone,
      formatted: new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeStyle: "long", timeZone: zone }).format(now),
      iso_utc: now.toISOString(),
    };
  } catch {
    throw new Error(`"${zone}" is not a recognised time zone.`);
  }
}

/** Calendar dates are handled in UTC so daylight saving cannot shift a day. */
export function parseDate(value: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = m ? new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!)) : null;
  if (!date || date.toISOString().slice(0, 10) !== value) throw new Error(`"${value}" is not a valid YYYY-MM-DD date.`);
  return date;
}

export function addToDate(value: string, amount: number, unit: "days" | "weeks" | "months" | "years"): string {
  const d = parseDate(value);
  if (unit === "days" || unit === "weeks") return new Date(d.getTime() + amount * (unit === "weeks" ? 7 : 1) * DAY).toISOString().slice(0, 10);
  const months = amount * (unit === "years" ? 12 : 1);
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d.getUTCDate(), last));
  return target.toISOString().slice(0, 10);
}

export const daysBetween = (a: string, b: string) => Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / DAY);

export const weekday = (value: string) => new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" }).format(parseDate(value));

/** Resolve a tool's in_minutes / due_at pair to a timestamp. */
export function resolveDue(input: { in_minutes?: number; due_at?: string }, now = Date.now()): number | null {
  if (input.in_minutes !== undefined) {
    if (!(input.in_minutes > 0) || input.in_minutes > 60 * 24 * 366) throw new Error("The delay must be between 1 second and a year.");
    return Math.round(now + input.in_minutes * 60_000);
  }
  if (input.due_at) {
    const at = new Date(input.due_at).getTime();
    if (Number.isNaN(at)) throw new Error("That date and time could not be understood.");
    if (at <= now) throw new Error("That time is already in the past.");
    return at;
  }
  return null;
}
