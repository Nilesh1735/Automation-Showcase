import { type Context, isSameOrigin, isSampleSlug, readSmallForm, signIn } from "../../_shared/sample-admin";

// POST /api/sample-admin/sign-in with username, password and slug (form data).
// Answers with JSON: { ok: true, next } and the session cookie, or { ok: false, message }.
export async function onRequest({ request, env }: Context): Promise<Response> {
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });

  if (!isSameOrigin(request)) return Response.json({ ok: false, message: "Sign in from this site's own page." }, { status: 403 });

  const form = await readSmallForm(request);
  const slug = String(form?.get("slug") ?? "");
  if (!form || !isSampleSlug(slug)) return Response.json({ ok: false, message: "This sample admin doesn't exist." }, { status: 400 });

  const result = await signIn(request, env, String(form.get("username") ?? ""), String(form.get("password") ?? ""));
  if (!result.ok) return Response.json({ ok: false, message: result.message }, { status: 401, headers: { "Cache-Control": "no-store" } });
  return Response.json(
    { ok: true, next: `/showcase/${slug}/admin/panel` },
    { headers: { "Set-Cookie": result.cookie, "Cache-Control": "no-store" } }
  );
}
