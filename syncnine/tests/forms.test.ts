import { describe, expect, it } from "vitest";
import { csvCell, csvRows } from "@/lib/csv";
import { field, stillUploading, uploadedFiles } from "@/lib/forms";

const path = "uploads/2026-12/0b6f8a9e-3c1d-4f6a-9b2e-7d5c4a3b2a10.jpg";
const form = (entries: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(entries)) data.set(name, value);
  return data;
};

describe("form fields", () => {
  it("cleans and caps text", () => {
    expect(field(form({ a: "  hi\u0007 there " }), "a")).toBe("hi there");
    expect(field(form({ a: "abcdef" }), "a", 3)).toBe("abc");
    expect(field(form({}), "missing")).toBe("");
  });
  it("accepts only files SyncNine uploaded, of kinds it keeps", () => {
    const media = JSON.stringify([
      { path, mime: "image/jpeg", name: "photo.jpg" },
      { path: "../secret/file.jpg", mime: "image/jpeg", name: "x" },
      { path: "whatsapp/in/0b6f8a9e-3c1d-4f6a-9b2e-7d5c4a3b2a10.jpg", mime: "image/jpeg", name: "x" },
      { path, mime: "text/html", name: "page.html" },
      "junk"
    ]);
    expect(uploadedFiles(form({ media }))).toEqual([{ path, mime: "image/jpeg", name: "photo.jpg" }]);
    expect(uploadedFiles(form({ media: "not json" }))).toEqual([]);
    expect(uploadedFiles(form({ media: JSON.stringify({ path }) }))).toEqual([]);
  });
  it("caps how many files a form sends", () => {
    const media = JSON.stringify(Array.from({ length: 12 }, () => ({ path, mime: "image/jpeg", name: "a" })));
    expect(uploadedFiles(form({ media }), "media", 10)).toHaveLength(10);
  });
  it("notices a form sent mid-upload", () => {
    expect(stillUploading(form({ uploading: "1" }))).toBe(true);
    expect(stillUploading(form({}))).toBe(false);
  });
});

describe("CSV export", () => {
  it("quotes cells and neutralises spreadsheet formulas", () => {
    expect(csvCell('Say "hi"')).toBe('"Say ""hi"""');
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvCell("+919800000001")).toBe('"\'+919800000001"');
    expect(csvCell(null)).toBe('""');
    expect(
      csvRows([
        ["Phone", "When"],
        [919800000001, "2026-12-17"]
      ])
    ).toBe('"Phone","When"\r\n"919800000001","2026-12-17"\r\n');
  });
});
