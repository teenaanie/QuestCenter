/** "2027-01-04" → "4 Jan 2027". Safe on server and client (UTC, no time zone shift). */
export function fmt(iso: string, withYear = true) {
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
}
