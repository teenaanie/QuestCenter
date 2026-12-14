"use client";
import { useState } from "react";
import { FormDialog } from "./form-dialog";
import { ActionForm } from "./action-form";
import { uploadList } from "./upload/actions";
import { UPLOADS, MAX_UPLOAD_ROWS, type UploadKind } from "@/lib/uploads";
import { templateCsv } from "@/lib/csv";

/** "Upload list" next to a list's Add button: a CSV file or rows pasted from a sheet. */
export function UploadDialog({ kind, context = "", title }: { kind: UploadKind; context?: string; title?: string }) {
  const spec = UPLOADS[kind];
  const [text, setText] = useState("");
  const [fileNote, setFileNote] = useState("");
  const template = "data:text/csv;charset=utf-8," + encodeURIComponent(templateCsv(spec.columns, spec.example));
  return (
    <FormDialog label="Upload list" title={title ?? `Upload a list of ${spec.noun}`} variant="secondary">
      <p className="small" style={{ margin: 0 }}>
        Columns: <code>{spec.columns.join(", ")}</code>. {spec.help} Up to {MAX_UPLOAD_ROWS} rows at a time; each row is checked the same way as the Add form.
      </p>
      <p style={{ margin: 0 }}><a className="btn secondary small-btn" href={template} download={`thequestconnect-${kind}-template.csv`}>Download the template (CSV)</a></p>
      <label className="small">Choose a CSV file (save the sheet as CSV from Excel or Google Sheets)
        <input type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          if (f.size > 1_000_000) { setFileNote("That file is too big. Split it into smaller lists."); return; }
          setText(await f.text());
          setFileNote(`${f.name} loaded. Check the rows below, then upload.`);
        }} />
      </label>
      {fileNote && <p className="small muted" style={{ margin: 0 }}>{fileNote}</p>}
      <ActionForm action={uploadList} hidden={{ kind, context }} label="Upload" pendingLabel="Uploading…" variant="primary" note="Each row is being checked and saved.">
        <label className="small">Or paste rows here (straight from a sheet works)
          <textarea name="text" rows={8} value={text} onChange={(e) => setText(e.target.value)} required
            placeholder={`${spec.columns.join(",")}\n${spec.example.join(",")}`} />
        </label>
      </ActionForm>
    </FormDialog>
  );
}
