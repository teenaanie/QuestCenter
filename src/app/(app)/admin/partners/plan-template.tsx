"use client";

/**
 * Plan templates (FR-PLAN-1): picking one fills in the batch's plan unit and
 * planned end date from its start date. Everything stays editable after.
 */
const TEMPLATES = [
  { id: "ngo-3m", label: "Nonprofit (e.g. LH, Panaah): 3 months, weekly", months: 3, cadence: "weekly" },
  { id: "college-9m", label: "College, Data Analytics: 9 months, monthly", months: 9, cadence: "monthly" },
  { id: "college-2y", label: "College, two-year: 24 months, monthly", months: 24, cadence: "monthly" },
] as const;

function addMonths(iso: string, months: number) {
  const [y, m, d] = iso.split("-").map(Number);
  const end = new Date(Date.UTC(y, m - 1 + months, d));
  end.setUTCDate(end.getUTCDate() - 1);
  return end.toISOString().slice(0, 10);
}

export function PlanTemplate() {
  return (
    <label className="small">Start from a plan template (optional)
      <select defaultValue="" onChange={(e) => {
        const t = TEMPLATES.find((x) => x.id === e.target.value);
        const form = e.target.closest("form");
        if (!t || !form) return;
        const start = form.querySelector<HTMLInputElement>('input[name="starts_on"]');
        const end = form.querySelector<HTMLInputElement>('input[name="ends_on"]');
        const cadence = form.querySelector<HTMLSelectElement>('select[name="cadence"]');
        if (cadence) cadence.value = t.cadence;
        if (start && !start.value) start.value = new Date().toISOString().slice(0, 10);
        if (start && end) end.value = addMonths(start.value, t.months);
      }}>
        <option value="">Choose a template…</option>
        {TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
      </select>
    </label>
  );
}
