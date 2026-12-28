import type { Locator, Page } from "@playwright/test";
import { type Business, expect, form, open, press, test } from "./app";

test.use({ topic: "posts" });

/** A picture made here, so no file is needed. */
async function photo(page: Page) {
  const buffer = await page.screenshot({ type: "jpeg", clip: { x: 0, y: 0, width: 600, height: 600 } });
  return { name: "photo.jpg", mimeType: "image/jpeg", buffer };
}
async function attach(page: Page, post: Locator, most = 1) {
  const file = await photo(page);
  await post
    .locator('input[type="file"]')
    .setInputFiles(Array.from({ length: most }, (_, index) => ({ ...file, name: `photo-${index}.jpg` })));
  await expect(post.getByRole("button", { name: /^Remove/ })).toHaveCount(most);
}
async function save(page: Page, post: Locator, when: string, says: RegExp) {
  await post.locator(`[name="when"][value="${when}"]`).check();
  await press(page, post, "Save", says);
}
const status = (business: Business, caption: string) => async () => (await business.row("posts", { caption }))?.status;
const listed = (page: Page, caption: string) => page.locator("li, article").filter({ hasText: caption }).last();

test("publishes an Instagram photo", async ({ page, business }) => {
  await open(page, "/instagram/content");
  const post = form(page, "Save");
  await post.locator('[name="caption"]').fill("Fresh from the oven");
  await attach(page, post);
  await save(page, post, "now", /publish|posted|saved|minute/i);
  await business.tick();
  await business.tick();
  await expect.poll(status(business, "Fresh from the oven")).toBe("published");
  const [made] = await business.calls("Fresh from the oven", business.numbers.instagram);
  // Meta fetches the photo from this address, without signing in.
  const address = String(made?.sent?.image_url);
  const file = await fetch(address);
  expect(file.headers.get("content-type")).toBe("image/jpeg");
  expect(await business.calls("media_publish", business.numbers.instagram)).toHaveLength(1);
});

test("keeps a carousel as a draft, and removes it", async ({ page, business }) => {
  await open(page, "/instagram/content");
  const post = form(page, "Save");
  await post.locator('[name="kind"]').selectOption("carousel");
  await post.locator('[name="caption"]').fill("Three plates");
  await attach(page, post, 3);
  await save(page, post, "draft", /draft|saved/i);
  expect(JSON.parse(String((await business.row("posts", { caption: "Three plates" }))?.media))).toHaveLength(3);
  await open(page, "/instagram/content");
  await listed(page, "Three plates").getByRole("button", { name: "Remove" }).click();
  await expect.poll(status(business, "Three plates")).toBeUndefined();
});

test("schedules a post, and cancels it", async ({ page, business }) => {
  await open(page, "/instagram/content");
  const post = form(page, "Save");
  await post.locator('[name="caption"]').fill("For later");
  await attach(page, post);
  await save(page, post, "later", /schedul|saved/i);
  expect(await status(business, "For later")()).toBe("scheduled");
  await open(page, "/instagram/content");
  await listed(page, "For later").getByRole("button", { name: "Cancel" }).click();
  await expect.poll(status(business, "For later")).toBe("cancelled");
});

test("refuses a photo post without a photo", async ({ page }) => {
  await open(page, "/instagram/content");
  const post = form(page, "Save");
  await post.locator('[name="caption"]').fill("No photo");
  await save(page, post, "now", /photo|file|choose|add/i);
});

test("posts to Instagram and Facebook together", async ({ page, business }) => {
  await open(page, "/posts/cross-post");
  const post = form(page, "Save");
  await post.locator('[name="caption"]').fill("On both pages");
  await attach(page, post);
  await save(page, post, "now", /publish|posted|saved|minute/i);
  await business.tick();
  await business.tick();
  await expect
    .poll(async () =>
      (await business.rows("posts")).filter((row) => row.caption === "On both pages").map((row) => row.status)
    )
    .toEqual(["published", "published"]);
});

test("invites brands to a collab post, and needs a name for one", async ({ page, business }) => {
  await open(page, "/instagram/collabs");
  const post = form(page, "Save");
  await expect(post.locator('[name="collaborators"]')).toHaveAttribute("required", "");
  await post.locator('[name="caption"]').fill("Made with a brand");
  await post.locator('[name="collaborators"]').fill("@brand_four, brand_five");
  await post.locator('[name="paid_partnership"]').check();
  await attach(page, post);
  await save(page, post, "now", /publish|posted|saved|minute/i);
  await business.tick();
  await business.tick();
  expect(await business.calls("brand_four", "brand_five", business.numbers.instagram)).toHaveLength(1);
});

for (const word of ["Accept", "Decline"]) {
  test(`answers a collab invite: ${word}`, async ({ page, business }) => {
    const answers = async () =>
      (await business.calls("collaboration_invites", business.numbers.instagram)).filter(
        (call) => call.method === "POST"
      );
    const before = (await answers()).length;
    await open(page, "/instagram/collabs");
    await page.getByRole("button", { name: word }).first().click();
    await expect.poll(async () => (await answers()).length).toBe(before + 1);
  });
}

for (const channel of ["instagram", "facebook"]) {
  test(`answers, hides and deletes comments on ${channel}`, async ({ page, business }) => {
    const comment = page.locator("li.anc-comment").first();
    const asked = async (...texts: string[]) => (await business.calls(...texts)).length;
    const thanks = `Thanks from ${channel} ${business.name}`;
    const quietly = `Privately from ${channel} ${business.name}`;
    await open(page, `/${channel}/comments`);
    const reply = comment.locator("form").filter({ has: page.getByRole("button", { name: "Reply", exact: true }) });
    await reply.locator('input[name="text"]').fill(thanks);
    await reply.getByRole("button").click();
    await expect.poll(() => asked(thanks)).toBe(1);
    await open(page, `/${channel}/comments`);
    await comment.locator("summary").click();
    await comment.locator('details input[name="text"]').fill(quietly);
    await comment.locator("details form").getByRole("button").click();
    await expect.poll(() => asked(quietly)).toBe(1);
    await open(page, `/${channel}/comments`);
    const hidden = await asked("hid");
    await comment.getByRole("button", { name: "Hide" }).click();
    await expect.poll(() => asked("hid")).toBe(hidden + 1);
    const deleted = await asked('"DELETE"');
    await page.locator("li.anc-comment").last().getByRole("button", { name: "Delete" }).click();
    await expect.poll(() => asked('"DELETE"')).toBe(deleted + 1);
  });
}

test("the calendar moves between months and opens a day", async ({ page }) => {
  await open(page, "/posts/calendar");
  const month = page.locator("main h2").first();
  const now = (await month.textContent()) ?? "";
  await page.getByRole("link", { name: "Next" }).click();
  await expect(month).not.toHaveText(now);
  await page.getByRole("link", { name: "Previous" }).click();
  await expect(month).toHaveText(now);
  await page.locator(".anc-calendar-grid a").first().click();
  await expect(page.locator("#day")).toBeVisible();
});
