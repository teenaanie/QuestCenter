"use client";
import { useEffect, useRef } from "react";

/** Above this a fresher's monthly salary is unusual enough to double-check. */
export const SALARY_CHECK = 150000;

/**
 * The monthly salary field. When the form is sent with a salary above
 * ₹1,50,000 it asks "Are you sure?" first, so a slipped zero isn't saved
 * (the server still refuses anything outside ₹3,000 to ₹5,00,000).
 */
export function SalaryInput({ defaultValue }: { defaultValue?: number | null }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    // Runs on the form itself, before React's own submit handler at the root.
    const check = (e: SubmitEvent) => {
      const n = Number(ref.current?.value);
      if (n > SALARY_CHECK && !window.confirm(
        `Are you sure? ₹${n.toLocaleString("en-IN")} a month is unusually high for a fresher.`)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    form.addEventListener("submit", check);
    return () => form.removeEventListener("submit", check);
  }, []);
  return (
    <input ref={ref} name="salary" type="number" inputMode="numeric" min={3000} max={500000} step={500}
      defaultValue={defaultValue ?? ""} placeholder="e.g. 18000" />
  );
}
