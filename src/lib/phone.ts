/**
 * Indian mobile numbers in one form, +91 and ten digits, as the database
 * stores them. Accepts "98765 43210", "+91-98765-43210", "098765 43210".
 * Returns null for an empty value; throws a friendly message for a bad one.
 */
export const PHONE_MESSAGE = "Enter a 10-digit Indian mobile number, for example 98765 43210.";

export function normalisePhone(input: string | null | undefined): string | null {
  let d = (input ?? "").replace(/\D/g, "");
  if (!d) return null;
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  if (!/^[6-9]\d{9}$/.test(d)) throw new Error(PHONE_MESSAGE);
  return "+91" + d;
}

/** "+919876543210" → "98765 43210" for display. */
export function showPhone(stored: string | null | undefined): string {
  if (!stored) return "";
  const d = stored.replace(/^\+91/, "");
  return d.length === 10 ? `${d.slice(0, 5)} ${d.slice(5)}` : stored;
}
