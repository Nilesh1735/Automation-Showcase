import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { localFolder, localSql } from "@/lib/db/local";
import { FileBox } from "@/lib/file-box";
import type { FileStore } from "@/lib/files";

// On globalThis, because `next dev` loads this file again after every change and for every page.
const key = Symbol.for("syncnine.localFiles");
const holder = globalThis as typeof globalThis & { [key]?: Map<string, FileBox> };

/** For `next dev`, where there are no Durable Objects: the same file databases, one per business, in a folder here. */
export function localStore(): FileStore {
  const at = (name: string) => {
    holder[key] ??= new Map();
    const [workspace = ""] = name.split("/");
    let box = holder[key].get(workspace);
    if (!box) {
      const folder = join(localFolder(), "files");
      mkdirSync(folder, { recursive: true });
      box = new FileBox(localSql(join(folder, `${workspace}.sqlite`)));
      holder[key].set(workspace, box);
    }
    return box;
  };
  return {
    put: (name, body, type, size) => at(name).put(name, body, type, size),
    get: (name, range) => at(name).get(name, range),
    list: (prefix, cursor) => at(prefix).list(prefix, cursor)
  };
}
