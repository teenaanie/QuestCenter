"use server";
import { z } from "zod";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { AiUnavailable } from "@/lib/ai";
import { translateAnswer } from "@/lib/translate";
import { isLang } from "@/lib/translate-lang";

export type TranslateResult = { ok: boolean; text?: string; message?: string };

function failed(e: unknown): TranslateResult {
  if (e instanceof AiUnavailable) return { ok: false, message: e.message };
  console.error("translate failed", e instanceof Error ? e.message : e);
  return { ok: false, message: "Couldn't translate just now. Please try again." };
}

/** A student translates one of their own saved tutor answers. The translation is kept. */
export async function translateMyAnswer(messageId: string, lang: string): Promise<TranslateResult> {
  const me = await requireRole("student");
  if (!isLang(lang) || !z.uuid().safeParse(messageId).success) return { ok: false, message: "Choose Hindi or Marathi." };
  const supabase = await createClient();
  const { data: row } = await supabase.from("tutor_message").select("answer, translations").eq("id", messageId).maybeSingle();
  if (!row) return { ok: false, message: "That answer wasn't found." };
  const saved = (row.translations as Record<string, string> | null)?.[lang];
  if (saved) return { ok: true, text: saved };
  try {
    const text = await translateAnswer({ profileId: me.profileId, text: row.answer, lang });
    const { error } = await supabase.rpc("save_tutor_translation", { p_message: messageId, p_lang: lang, p_text: text });
    if (error) console.error("save translation failed", { code: error.code });
    return { ok: true, text };
  } catch (e) {
    return failed(e);
  }
}

/** Teachers and staff translate an answer from "Try the tutor" (nothing is saved). */
export async function translatePreview(text: string, lang: string): Promise<TranslateResult> {
  const me = await requireRole("teacher", "ops", "super_admin");
  if (!isLang(lang)) return { ok: false, message: "Choose Hindi or Marathi." };
  const t = z.string().trim().min(1).max(8000).safeParse(text);
  if (!t.success) return { ok: false, message: "Nothing to translate." };
  try {
    return { ok: true, text: await translateAnswer({ profileId: me.profileId, text: t.data, lang }) };
  } catch (e) {
    return failed(e);
  }
}
