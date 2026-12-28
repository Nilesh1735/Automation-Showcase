// Stands in for Meta in the browser tests, so nothing leaves this computer: answers the calls SyncNine makes, and
// remembers them. `node e2e/meta.mjs 3021`. The tests read them back from /calls?with=<text>.
import { randomUUID } from "node:crypto";
import http from "node:http";

const calls = [];
const ago = (hours) => new Date(Date.now() - hours * 3_600_000).toISOString();
const posts = [
  ["17900000000000001", "New winter menu, out this Friday", 5],
  ["17900000000000002", "Open till 11 pm this weekend", 30],
  ["17900000000000003", "Thank you for a full house last night", 54]
];
const words = [
  ["Customer 21", "How much is the set menu?"],
  ["Customer 22", "Do you take bookings for ten?"],
  ["Customer 23", "Looks great!"]
];
const handle = (name) => name.toLowerCase().replace(" ", "_");
/** One grey pixel, for files Meta hands over. */
const pixel = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkaGj4DwADhAIAjy3TJgAAAABJRU5ErkJggg==",
  "base64"
);

/** What Meta says to a read, by how the path ends. */
const reads = {
  "/posts": (path) =>
    posts.map(([id, message, hours]) => ({
      id: `${path.split("/")[1]}_${id.slice(-1)}`,
      message,
      created_time: ago(hours),
      permalink_url: "https://www.facebook.com/"
    })),
  "/media": () =>
    posts.map(([id, caption, hours]) => ({
      id,
      caption,
      timestamp: ago(hours),
      media_type: "IMAGE",
      permalink: "https://www.instagram.com/"
    })),
  "/comments": (path) =>
    words.map(([name, said], index) => ({
      id: `${path.split("/")[1]}0${index}`,
      message: said,
      text: said,
      username: handle(name),
      from: { id: `90${index}`, name, username: handle(name) },
      created_time: ago(index + 1),
      timestamp: ago(index + 1)
    })),
  "/collaboration_invites": () => [
    { media_id: "17900000000000050", media_owner_username: "brand_three", caption: "Our new collection, made together" }
  ],
  "/collaborative_media": () => [
    {
      id: "17900000000000060",
      caption: "Opening night with friends",
      timestamp: ago(70),
      permalink: "https://www.instagram.com/",
      total_like_count: 40,
      total_comments_count: 3
    }
  ],
  "/collaborators": () => [
    { id: "1", username: "brand_one", invite_status: "Accepted" },
    { id: "2", username: "brand_two", invite_status: "Pending" }
  ],
  "/content_publishing_limit": () => [{ quota_usage: 2, config: { quota_total: 100 } }],
  "/message_templates": () => [],
  "/flows": () => [],
  "/subscribed_apps": () => [],
  "/permissions": () =>
    ["pages_messaging", "pages_manage_posts", "pages_manage_engagement"].map((permission) => ({
      permission,
      status: "granted"
    }))
};

function answer(method, url, body, token) {
  const path = url.pathname.replace(/^\/v\d+\.\d+/, "");
  const text = body?.text?.body ?? body?.message?.text ?? (typeof body?.message === "string" ? body.message : "");
  if (/\bfail\b/i.test(text)) return [400, { error: { message: "Message undeliverable.", code: 131026 } }];
  if (path.endsWith("/access_token"))
    return [200, { access_token: `for-${url.searchParams.get("client_id")}`, expires_in: 5_000_000 }];
  if (path === "/me/accounts") {
    // The token holds the app's number, and a test's Page has the same one after its first digit.
    const page = `4${token.match(/for-1(\d{14})/)?.[1]}`;
    const instagram = { id: page.replace(/^4/, "5"), username: "sample_business" };
    return [
      200,
      {
        data: [
          { id: page, name: "Sample Business", access_token: "made-for-tests", instagram_business_account: instagram }
        ]
      }
    ];
  }
  if (path.endsWith("/messages"))
    return [200, { messages: [{ id: `wamid.${randomUUID()}` }], message_id: `mid.${randomUUID()}`, recipient_id: "1" }];
  if (method === "GET") {
    const end = Object.keys(reads).find((name) => path.endsWith(name));
    if (end) return [200, { data: reads[end](path) }];
    if (path.startsWith("/777"))
      return [200, { url: `${url.origin}/file`, mime_type: "image/png", file_size: pixel.length }];
    return [
      200,
      {
        id: path.split("/").pop(),
        status_code: "FINISHED",
        status: "PUBLISHED",
        permalink: "https://www.instagram.com/",
        display_phone_number: "+91 98000 00000",
        verified_name: "Sample Business",
        quality_rating: "GREEN",
        name: "Customer",
        username: "customer"
      }
    ];
  }
  return [200, { id: String(Date.now()) + calls.length, success: true, status: "PENDING", data: [] }];
}

http
  .createServer(async (request, response) => {
    const url = new URL(request.url, `http://${request.headers.host}`);
    const parts = [];
    for await (const part of request) parts.push(part);
    const raw = Buffer.concat(parts).toString("latin1");
    const say = (status, json) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(json));
    };
    if (url.pathname === "/calls") {
      const wanted = url.searchParams.getAll("with");
      return say(
        200,
        calls.filter((call) => wanted.every((text) => JSON.stringify(call).includes(text)))
      );
    }
    if (url.pathname === "/file") {
      response.writeHead(200, { "content-type": "image/png" });
      return response.end(pixel);
    }
    if (url.pathname.endsWith("/dialog/oauth")) {
      // Facebook's sign-in page, where everyone says yes at once.
      const back = new URL(url.searchParams.get("redirect_uri"));
      back.search = new URLSearchParams({ code: "yes", state: url.searchParams.get("state") }).toString();
      response.writeHead(302, { location: back.toString() });
      return response.end();
    }
    let body = null;
    if (/json/.test(request.headers["content-type"] ?? ""))
      body = JSON.parse(Buffer.concat(parts).toString() || "null");
    else if (/urlencoded/.test(request.headers["content-type"] ?? ""))
      body = Object.fromEntries(new URLSearchParams(raw));
    const { access_token: _, client_secret: __, ...query } = Object.fromEntries(url.searchParams);
    calls.push({ method: request.method, path: url.pathname, query, sent: body });
    // Meta is never instant: long enough to see a screen while it waits.
    await new Promise((done) => setTimeout(done, 150));
    return say(...answer(request.method, url, body, request.headers.authorization ?? ""));
  })
  .listen(Number(process.argv[2]), "127.0.0.1");
