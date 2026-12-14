/** Student resumes: one PDF or Word file per student, up to 4 MB (migration 0032). */
export const RESUME_MAX_BYTES = 4 * 1024 * 1024;
export const RESUME_BUCKET = "resumes";
export const RESUME_ACCEPT = ".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const KINDS = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
} as const;
export type ResumeKind = keyof typeof KINDS;

/**
 * Works out what a file really is from its first bytes, not its name, so a
 * renamed program or picture is refused. Word .docx files are zip files.
 */
export function sniffResume(head: Uint8Array, fileName: string): { ext: ResumeKind; mime: string } | null {
  const starts = (...b: number[]) => b.every((x, i) => head[i] === x);
  const name = fileName.toLowerCase();
  if (starts(0x25, 0x50, 0x44, 0x46)) return { ext: "pdf", mime: KINDS.pdf }; // %PDF
  if (starts(0x50, 0x4b, 0x03, 0x04) && name.endsWith(".docx")) return { ext: "docx", mime: KINDS.docx };
  if (starts(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1) && name.endsWith(".doc")) return { ext: "doc", mime: KINDS.doc };
  return null;
}

/** A safe display name: no folders, no control characters, at most 200 characters. */
export function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "resume";
  const clean = base.replace(/[\u0000-\u001f\u007f"]/g, "").trim();
  return (clean || "resume").slice(0, 200);
}

export function formatBytes(n: number): string {
  return n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}
