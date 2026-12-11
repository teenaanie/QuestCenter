/**
 * Reads a pasted or uploaded list: CSV from Excel or Google Sheets (commas,
 * quotes, "" inside quotes), or tab-separated rows pasted straight from a sheet.
 * Rows come back keyed by the template's column names. A first row that names
 * the columns is used to match them in any order; without one, columns are
 * taken in the template's order.
 */
export function parseTable(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const sep = firstLine.includes("\t") && !firstLine.includes(",") ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell.trim() === "") { quoted = true; cell = ""; }
    else if (c === sep) { row.push(cell.trim()); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell.trim()); cell = "";
      if (row.some((v) => v !== "")) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell.trim());
  if (row.some((v) => v !== "")) rows.push(row);
  return rows;
}

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

export function readRows(text: string, columns: readonly string[]): { rows: Record<string, string>[]; header: boolean } {
  const table = parseTable(text);
  if (!table.length) return { rows: [], header: false };
  const want = columns.map(norm);
  const first = table[0].map(norm);
  const header = first.filter((h) => want.includes(h)).length >= Math.min(2, columns.length);
  const order = header ? first.map((h) => { const k = want.indexOf(h); return k >= 0 ? columns[k] : null; }) : [...columns];
  const body = header ? table.slice(1) : table;
  return {
    header,
    rows: body.map((cells) => {
      const r: Record<string, string> = {};
      order.forEach((col, i) => { if (col) r[col] = cells[i] ?? ""; });
      return r;
    }),
  };
}

/** A CSV template: the header row plus one example row. */
export function templateCsv(columns: readonly string[], example: readonly string[]): string {
  const q = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [columns.map(q).join(","), example.map(q).join(",")].join("\n") + "\n";
}
