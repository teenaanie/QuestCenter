"use client";

/** "Select all" for the checkboxes named `email` in the same form. */
export function SelectAll({ count }: { count: number }) {
  return (
    <label className="small" style={{ display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 600 }}>
      <input
        type="checkbox"
        onChange={(e) => {
          const form = e.currentTarget.form;
          form?.querySelectorAll<HTMLInputElement>('input[name="email"]:not(:disabled)').forEach((c) => { c.checked = e.currentTarget.checked; });
        }}
      />
      Select all ({count})
    </label>
  );
}
