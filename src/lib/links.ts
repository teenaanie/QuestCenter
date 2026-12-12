import { z } from "zod";

/**
 * Optional links on partners, contacts, teachers, batches and programmes
 * (migration 0022). The database checks the same rules; these give the
 * person a friendly message first.
 */
export const MAPS_MESSAGE = "Paste a Google Maps link, e.g. https://maps.app.goo.gl/… (Share → Copy link in Google Maps).";
export const WEB_MESSAGE = "Enter the full website address, starting https://";

const MAPS = [
  /^https:\/\/(www\.)?google\.[a-z.]+\/maps/i,
  /^https:\/\/maps\.google\.[a-z.]+\//i,
  /^https:\/\/(www\.)?goo\.gl\/maps\//i,
  /^https:\/\/maps\.app\.goo\.gl\//i,
];

export function isMapsLink(v: string) {
  return v.length <= 500 && !/\s/.test(v) && MAPS.some((r) => r.test(v));
}
export function isWebLink(v: string) {
  return v.length >= 12 && v.length <= 300 && /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?$/i.test(v);
}

/** Optional Google Maps link: empty becomes null. */
export const mapsLink = z.string().trim().optional().transform((v) => v || null)
  .refine((v) => v === null || isMapsLink(v), MAPS_MESSAGE);
/** Optional website: a bare "example.org" gets https:// added; empty becomes null. */
export const webLink = z.string().trim().optional()
  .transform((v) => (!v ? null : /^https?:\/\//i.test(v) ? v.replace(/^http:\/\//i, "https://") : `https://${v}`))
  .refine((v) => v === null || isWebLink(v), WEB_MESSAGE);
