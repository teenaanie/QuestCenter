import { addDays, isoWeekday, dateInBreak, type Break, type ClassSlot } from "./schedule.ts";

/**
 * Month views (attendance and the student's own month). A month is "YYYY-MM";
 * dates are "YYYY-MM-DD" in India time, like everywhere else.
 */
export type Month = string;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The month asked for in the address (?month=YYYY-MM), else the month of `today`. */
export function pickMonth(value: unknown, today: string): Month {
  return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : today.slice(0, 7);
}

export function shiftMonth(m: Month, by: number): Month {
  const [y, mo] = m.split("-").map(Number);
  const t = y * 12 + (mo - 1) + by;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

export function monthLabel(m: Month): string {
  const [y, mo] = m.split("-").map(Number);
  return `${MONTHS[mo - 1]} ${y}`;
}

export function firstDay(m: Month): string {
  return `${m}-01`;
}

export function lastDay(m: Month): string {
  return addDays(`${shiftMonth(m, 1)}-01`, -1);
}

/** Every date of the month. */
export function daysOf(m: Month): string[] {
  const out: string[] = [];
  for (let d = firstDay(m); d <= lastDay(m); d = addDays(d, 1)) out.push(d);
  return out;
}

/**
 * The class days of a month: days with a register, plus timetable days (not in
 * a break, inside the batch, not in the future) that have none yet.
 */
export function classDaysOf(m: Month, opts: {
  slots: ClassSlot[]; breaks: Break[]; taken: Iterable<string>; startsOn: string; endsOn: string; today: string;
}): { date: string; taken: boolean }[] {
  const taken = new Set(opts.taken);
  const weekdays = new Set(opts.slots.map((s) => s.weekday));
  const out: { date: string; taken: boolean }[] = [];
  for (const d of daysOf(m)) {
    if (taken.has(d)) out.push({ date: d, taken: true });
    else if (weekdays.has(isoWeekday(d)) && !dateInBreak(d, opts.breaks) && d >= opts.startsOn && d <= opts.endsOn && d <= opts.today) {
      out.push({ date: d, taken: false });
    }
  }
  return out;
}

/** Can this person still change the register for `date`? Teachers and partner admins: up to 7 days back. */
export function canEditDay(date: string, today: string, isStaff: boolean): boolean {
  return isStaff || date >= addDays(today, -7);
}

/** Calendar rows for a month view: weeks Monday to Sunday, with null outside the month. */
export function calendarWeeks(m: Month): (string | null)[][] {
  const days = daysOf(m);
  const lead = isoWeekday(days[0]) - 1;
  const cells: (string | null)[] = [...Array(lead).fill(null), ...days];
  while (cells.length % 7) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** Quote a CSV cell, and stop spreadsheet formulas from running when the file is opened. */
export function csvCell(v: string | number | null | undefined): string {
  const s = String(v ?? "").replace(/"/g, '""');
  return `"${/^[=+\-@\t\r]/.test(s) ? "'" + s : s}"`;
}

/** A CSV file body with a byte-order mark, so Excel reads Indian names and ₹ correctly. */
export function csvBody(rows: (string | number | null | undefined)[][]): string {
  return "﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export function csvFilename(...parts: string[]): string {
  return parts.join("-").replace(/[^A-Za-z0-9-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 80) + ".csv";
}

export type Mark = "present" | "late" | "absent" | "excused";
export const MARK_SHORT: Record<Mark, string> = { present: "P", late: "L", absent: "A", excused: "E" };
export const MARK_TEXT: Record<Mark, string> = { present: "Present", late: "Late", absent: "Absent", excused: "Excused" };

/** Late counts as attended; excused classes are left out (the register's rule). */
export function monthPercent(marks: (Mark | undefined | null)[]): number | null {
  const counted = marks.filter((m): m is Mark => !!m && m !== "excused");
  if (!counted.length) return null;
  return Math.round((100 * counted.filter((m) => m === "present" || m === "late").length) / counted.length);
}

/** Every month from `from` to `to`, both included ("YYYY-MM"). */
export function monthsBetween(from: Month, to: Month): Month[] {
  const out: Month[] = [];
  for (let m = from; m <= to && out.length < 120; m = shiftMonth(m, 1)) out.push(m);
  return out;
}

export type MonthStat = { month: Month; classes: number; students: number; marked: number; attended: number; pct: number | null };

/**
 * Attendance month by month, for the analytics view. A month's students are
 * those marked in at least one class that month. Late counts as attended;
 * excused classes are left out of the percentage.
 */
export function monthlyAttendance(
  sessions: { held_on: string; marks: { student_id: string; status: Mark }[] }[],
  months: Month[],
): MonthStat[] {
  const by = new Map<Month, { classes: number; students: Set<string>; marked: number; attended: number }>(
    months.map((m) => [m, { classes: 0, students: new Set(), marked: 0, attended: 0 }]),
  );
  for (const s of sessions) {
    const m = by.get(s.held_on.slice(0, 7));
    if (!m) continue;
    m.classes++;
    for (const k of s.marks) {
      m.students.add(k.student_id);
      if (k.status === "excused") continue;
      m.marked++;
      if (k.status === "present" || k.status === "late") m.attended++;
    }
  }
  return months.map((month) => {
    const m = by.get(month)!;
    return { month, classes: m.classes, students: m.students.size, marked: m.marked, attended: m.attended,
      pct: m.marked ? Math.round((100 * m.attended) / m.marked) : null };
  });
}
