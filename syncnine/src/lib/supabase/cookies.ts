/** The sign-in cookie travels over https only. Local development runs on plain http, so not there. */
export const cookieOptions = { secure: process.env.NODE_ENV === "production" };
