import { describe, expect, it } from "vitest";
import { isInside, typeOf } from "../scripts/backup.mjs";

// What a backup holds and putting one back: tests/workspaces.test.ts.
describe("the backup's folder", () => {
  it("stays out of the code folder", () => {
    expect(isInside(process.cwd(), process.cwd())).toBe(true);
    expect(isInside(process.cwd(), `${process.cwd()}/backups`)).toBe(true);
    expect(isInside(process.cwd(), `${process.cwd()}/../backups`)).toBe(false);
  });

  it("knows a file's kind from its name", () => {
    expect(typeOf("uploads/2026-12/a.jpg")).toBe("image/jpeg");
    expect(typeOf("whatsapp/in/a.bin")).toBe("application/octet-stream");
  });
});
