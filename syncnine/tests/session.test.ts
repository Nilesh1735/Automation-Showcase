import { describe, expect, it } from "vitest";
import { hashPassword, passwordMatches, unknownPassword } from "@/lib/db/password";
import { newSigned, readSigned } from "@/lib/session";
import { signingKey } from "@/lib/signing";

const secret = "a".repeat(64);

describe("the sign-in cookie", () => {
  it("names its database and is only good when this app made it", async () => {
    const { value, id } = await newSigned(secret, "session", "bcdfghjkmn");
    expect(await readSigned(secret, "session", value)).toEqual({ database: "bcdfghjkmn", id });
    const [database, token, signature] = value.split(".") as [string, string, string];
    const other = await newSigned(secret, "session", "bcdfghjkmn");
    for (const changed of [
      `zzzzzzzzzz.${token}.${signature}`,
      `${database}.${other.value.split(".")[1]}.${signature}`,
      `${database}.${token}.${"0".repeat(64)}`,
      `${database}.${token}`,
      `${value}x`,
      "",
      undefined
    ])
      expect(await readSigned(secret, "session", changed), String(changed)).toBeNull();
    expect(await readSigned("b".repeat(64), "session", value)).toBeNull();
  });

  it("isn't a password link, and a link isn't a cookie", async () => {
    const link = await newSigned(secret, "link", "bcdfghjkmn");
    expect(await readSigned(secret, "session", link.value)).toBeNull();
    expect(await readSigned(secret, "link", link.value)).not.toBeNull();
  });

  it("lets nobody in while the key isn't set", async () => {
    const before = process.env.SYNCNINE_ENCRYPTION_KEY;
    delete process.env.SYNCNINE_ENCRYPTION_KEY;
    expect(await signingKey("session")).toBe("");
    const { value } = await newSigned("", "session", "bcdfghjkmn").catch(() => ({ value: "" }));
    expect(await readSigned("", "session", value)).toBeNull();
    process.env.SYNCNINE_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
    expect(await signingKey("session")).toMatch(/^[0-9a-f]{64}$/);
    expect(await signingKey("session")).not.toBe(await signingKey("file"));
    if (before === undefined) delete process.env.SYNCNINE_ENCRYPTION_KEY;
    else process.env.SYNCNINE_ENCRYPTION_KEY = before;
  });
});

describe("passwords", () => {
  it("are kept as salted hashes that only the right password matches", () => {
    const one = hashPassword("a long password");
    expect(one).not.toContain("a long password");
    expect(hashPassword("a long password")).not.toBe(one);
    expect(passwordMatches("a long password", one)).toBe(true);
    expect(passwordMatches("a long passwore", one)).toBe(false);
    for (const stored of ["", "a long password", unknownPassword]) expect(passwordMatches("", stored)).toBe(false);
    expect(() => hashPassword("short")).toThrow();
  });
});
