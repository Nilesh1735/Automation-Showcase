import { answerFile } from "@/lib/files";
import { signingKey } from "@/lib/signing";
import { fileStore } from "@/lib/storage";

/** Stored files, by a signed address (src/lib/files.ts). On Cloudflare worker.ts answers these before Next.js. */
async function answer(request: Request) {
  return answerFile(request, await fileStore(), await signingKey("file"));
}

export { answer as GET, answer as PUT };
