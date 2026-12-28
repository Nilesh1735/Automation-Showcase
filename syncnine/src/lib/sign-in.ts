import "server-only";
import { cookies } from "next/headers";
import { cookieSeconds, newSigned, readSigned } from "@/lib/session";
import { sessionCookie, signingKey } from "@/lib/signing";

/** A fresh session for one business: `id` is for its database, and `keep` puts the cookie on the answer. */
export async function newSession(workspace: string) {
  const { value, id } = await newSigned(await signingKey("session"), "session", workspace);
  return {
    id,
    keep: async () =>
      (await cookies()).set(sessionCookie, value, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        // Lax, so coming back from Meta's sign-in finds the session.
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
export const newPasswordLink = async (workspace: string) => newSigned(await signingKey("session"), "link", workspace);
export const readPasswordLink = async (value: string) => readSigned(await signingKey("session"), "link", value);

/** What's wrong with a new password, or "". */
export function passwordProblem(password: string, repeat: string) {
  if (password.length < 10) return "Use at least 10 characters.";
  if (password.length > 200) return "Use at most 200 characters.";
  return password === repeat ? "" : "The two passwords don't match.";
}
