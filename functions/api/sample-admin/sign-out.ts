import { type Context, clearedCookie, isSampleSlug } from "../../_shared/sample-admin";

// POST /api/sample-admin/sign-out (the sign-out button's form). Clears the session and returns to the sign-in page.
export async function onRequest({ request }: Context): Promise<Response> {
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
  const form = await request.formData().catch(() => null);
  const slug = String(form?.get("slug") ?? "");
  const location = isSampleSlug(slug) ? `/showcase/${slug}/admin` : "/";
  return new Response(null, { status: 303, headers: { Location: location, "Set-Cookie": clearedCookie, "Cache-Control": "no-store" } });
}
