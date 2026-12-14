import { test } from "node:test";
import assert from "node:assert/strict";
import { sniffResume, cleanFileName, formatBytes } from "./resume.ts";

const bytes = (...b: number[]) => new Uint8Array([...b, 0, 0, 0, 0, 0, 0, 0, 0]);

test("a PDF is recognised by its bytes, whatever its name", () => {
  assert.equal(sniffResume(bytes(0x25, 0x50, 0x44, 0x46), "cv.PDF")?.ext, "pdf");
  assert.equal(sniffResume(bytes(0x25, 0x50, 0x44, 0x46), "cv.bin")?.ext, "pdf");
});

test("Word files need both the right bytes and the right ending", () => {
  assert.equal(sniffResume(bytes(0x50, 0x4b, 0x03, 0x04), "cv.docx")?.ext, "docx");
  assert.equal(sniffResume(bytes(0x50, 0x4b, 0x03, 0x04), "photos.zip"), null);
  assert.equal(sniffResume(bytes(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1), "old.doc")?.ext, "doc");
});

test("pictures and programs renamed to .pdf are refused", () => {
  assert.equal(sniffResume(bytes(0x89, 0x50, 0x4e, 0x47), "cv.pdf"), null);
  assert.equal(sniffResume(bytes(0x4d, 0x5a), "cv.docx"), null);
});

test("file names are cleaned for display", () => {
  assert.equal(cleanFileName("C:\\Users\\me\\My CV.pdf"), "My CV.pdf");
  assert.equal(cleanFileName('../../a"b.pdf'), "ab.pdf");
  assert.equal(cleanFileName(""), "resume");
  assert.equal(formatBytes(2048), "2 KB");
  assert.equal(formatBytes(3 * 1024 * 1024), "3.0 MB");
});
