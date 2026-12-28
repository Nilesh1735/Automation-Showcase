import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { cookieSeconds, newSigned, readSigned, type Signed } from "@/lib/session";
import { databaseName, sessionCookie, signingKey } from "@/lib/signing";

/** The sign-in cookie, if the Console made it. Whether the session still counts is the database's to say. */
export const currentSession = cache(
  async (): Promise<Signed | null> =>
    readSigned(await signingKey("session"), "session", (await cookies()).get(sessionCookie)?.value)
);

/** A fresh session: `id` is for the database, and `keep` puts the cookie on the answer. */
export async function newSession() {
  const { value, id } = await newSigned(await signingKey("session"), "session", databaseName);
  return {
    id,
    keep: async () =>
      (await cookies()).set(sessionCookie, value, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: cookieSeconds
      })
  };
}

export async function forgetSession() {
  (await cookies()).set(sessionCookie, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0
  });
}

/** A one-time link for choosing a password: `id` is for the database, `value` goes in the address. */
export const newPasswordLink = async () => newSigned(await signingKey("session"), "link", databaseName);
export const readPasswordLink = async (value: string) => readSigned(await signingKey("session"), "link", value);

/** What's wrong with a new password, or "". */
export function passwordProblem(password: string, repeat: string) {
  if (password.length < 10) return "Use at least 10 characters.";
  if (password.length > 200) return "Use at most 200 characters.";
  return password === repeat ? "" : "The two passwords don't match.";
}
