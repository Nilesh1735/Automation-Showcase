import { afterEach, describe, expect, it, vi } from "vitest";
import { getTableByCode } from "@/lib/data";

const row = vi.fn();
const query = { select: () => query, eq: () => query, maybeSingle: () => row() };
vi.mock("@/lib/supabase/server", () => ({ serviceClient: () => ({ from: () => query }) }));

const table = (code: string) => ({ id: "t", label: "2", code, active: true, position: 2, pickup: false, room: false });

afterEach(() => {
  vi.unstubAllEnvs();
  row.mockReset();
});

describe("getTableByCode", () => {
  it("opens a real random code", async () => {
    const code = "9f3a61c0be27d4458e1b0c7d";
    row.mockResolvedValue({ data: table(code) });
    expect(await getTableByCode(code)).toEqual(table(code));
  });

  it("refuses the demo's fixed codes outside the showcase, without asking the database", async () => {
    vi.stubEnv("TABLENINE_DEMO", "");
    for (const code of ["de3000000000000000000002", "de3000000000000000000003", "de3000000000000000000101"])
      expect(await getTableByCode(code)).toBeNull();
    expect(row).not.toHaveBeenCalled();
  });

  it("opens the demo's fixed codes on the showcase", async () => {
    vi.stubEnv("TABLENINE_DEMO", "1");
    const code = "de3000000000000000000003";
    row.mockResolvedValue({ data: table(code) });
    expect(await getTableByCode(code)).toEqual(table(code));
  });

  it("refuses malformed and switched-off codes", async () => {
    expect(await getTableByCode("de300000000000000000000")).toBeNull();
    expect(await getTableByCode("../../admin")).toBeNull();
    row.mockResolvedValue({ data: { ...table("a".repeat(24)), active: false } });
    expect(await getTableByCode("a".repeat(24))).toBeNull();
  });
});
