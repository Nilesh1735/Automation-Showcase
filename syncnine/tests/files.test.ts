import { randomBytes } from "node:crypto";
import { expect, it } from "vitest";
import { localSql } from "@/lib/db/local";
import { FileBox, partBytes } from "@/lib/file-box";

function box() {
  const sql = localSql();
  const count = (table: string) => sql.all(`select count(*) as n from ${table}`)[0]?.n;
  return { sql, files: new FileBox(sql), count };
}
const read = async (file: { body: ReadableStream } | null) => Buffer.from(await new Response(file?.body).arrayBuffer());
const video = randomBytes(partBytes * 2 + 700);
/** As a browser sends it: in pieces that don't match the parts it's kept in. */
const sent = (bytes: Buffer, breaks = false) =>
  new ReadableStream({
    start(controller) {
      for (let at = 0; at < bytes.length; at += 65_000)
        controller.enqueue(new Uint8Array(bytes.subarray(at, at + 65_000)));
      if (breaks) controller.error(new Error("The connection dropped."));
      else controller.close();
    }
  });

it("gives back a file kept in parts, whole or any piece of it", async () => {
  const { files, count } = box();
  expect(await files.put("shop/a.mp4", sent(video), "video/mp4", video.length)).toBe(true);
  expect(count("parts")).toBe(3);
  const whole = await files.get("shop/a.mp4");
  expect(whole).toMatchObject({ size: video.length, type: "video/mp4", from: 0, length: video.length });
  expect((await read(whole)).equals(video)).toBe(true);
  for (const [offset, length] of [
    [0, 2],
    [partBytes - 1, 2],
    [partBytes, partBytes],
    [10, video.length]
  ] as const) {
    const piece = await files.get("shop/a.mp4", { offset, length });
    expect((await read(piece)).equals(video.subarray(offset, offset + length))).toBe(true);
  }
  expect((await read(await files.get("shop/a.mp4", { suffix: 900 }))).equals(video.subarray(-900))).toBe(true);
  await expect(files.get("shop/a.mp4", { offset: video.length })).rejects.toThrow(RangeError);
  expect(await files.get("shop/b.mp4")).toBeNull();
});

it("keeps nothing of an upload that breaks off, comes up short, or was under way when it stopped", async () => {
  const { sql, files, count } = box();
  await expect(files.put("shop/a.mp4", sent(video, true), "video/mp4", video.length)).rejects.toThrow("dropped");
  await expect(files.put("shop/a.mp4", sent(video), "video/mp4", video.length + 1)).rejects.toThrow("whole");
  expect([count("files"), count("parts"), count("uploads")]).toEqual([0, 0, 0]);
  sql.script("insert into uploads (id) values (90); insert into parts values (90, 0, x'00');");
  new FileBox(sql);
  expect([count("parts"), count("uploads")]).toEqual([0, 0]);
  expect(await files.put("shop/a.mp4", sent(video), "video/mp4", video.length)).toBe(true);
});

it("never replaces a file, even when two uploads race for its name", async () => {
  const { files, count } = box();
  const [one, two] = [Buffer.from("first"), Buffer.from("later")];
  const saved = await Promise.all([
    files.put("shop/a.jpg", sent(one), "image/jpeg", 5),
    files.put("shop/a.jpg", sent(two), "image/jpeg", 5)
  ]);
  expect(saved.filter(Boolean)).toHaveLength(1);
  const kept = await read(await files.get("shop/a.jpg"));
  expect(await files.put("shop/a.jpg", sent(two), "image/jpeg", 5)).toBe(false);
  expect((await read(await files.get("shop/a.jpg"))).equals(kept)).toBe(true);
  expect([count("files"), count("parts"), count("uploads")]).toEqual([1, 1, 0]);
});

it("lists one folder's files, a thousand at a time", async () => {
  const { sql, files } = box();
  for (let n = 1; n <= 1002; n += 1)
    sql.all("insert into files values (?, 'image/png', 1, ?)", [`shop/up/${String(n).padStart(4, "0")}.png`, n + 10]);
  await files.put("shop/other.png", new Blob(["1"]), "image/png", 1);
  const first = await files.list("shop/up/");
  expect([first.files.length, first.next]).toEqual([1000, "shop/up/1000.png"]);
  const second = await files.list("shop/up/", first.next ?? "");
  expect(second).toEqual({
    files: [
      { name: "shop/up/1001.png", size: 1 },
      { name: "shop/up/1002.png", size: 1 }
    ],
    next: null
  });
});
