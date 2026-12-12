import { getSetting } from "@/lib/data";

/**
 * AI providers bill in US dollars and usage is logged in dollars, but TQC
 * plans in rupees: the budget is set in ₹ and every amount is shown in ₹,
 * converted at the rate in Settings ("ai.inr_per_usd").
 */
export async function inrPerUsd(): Promise<number> {
  const r = Number(await getSetting<number>("ai.inr_per_usd", 86));
  return Number.isFinite(r) && r > 0 ? r : 86;
}

/** The monthly AI budget in dollars, for comparing with logged spend. */
export async function monthlyBudgetUsd(): Promise<number> {
  const [inr, rate, usd] = await Promise.all([
    getSetting<number | null>("ai.monthly_cap_inr", null), inrPerUsd(), getSetting<number>("ai.monthly_cap_usd", 25),
  ]);
  return inr != null && Number(inr) > 0 ? Number(inr) / rate : Number(usd);
}

export const inr = (n: number, digits = 0) =>
  `₹${n.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
