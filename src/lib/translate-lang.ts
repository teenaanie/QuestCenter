/** Languages a tutor answer can be shown in (PRD D58). Safe to import in the browser. */
export const LANGS = { hi: { name: "Hindi", label: "हिंदी" }, mr: { name: "Marathi", label: "मराठी" } } as const;
export type Lang = keyof typeof LANGS;
export const isLang = (v: unknown): v is Lang => v === "hi" || v === "mr";
