// Writes Cloudflare Pages' _headers and _redirects into the exported site (out/). Runs after `next build`.
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { redirects, securityHeaders } from "./cloudflare-routes.mjs";

const outDir = "out";
if (!existsSync(outDir)) {
  throw new Error("out/ is missing: run next build first.");
}

// Next.js names link-prefetch files by turning "/" into "." (__next.about.__PAGE__.txt), but on Windows its paths
// use "\\", so the export writes nested folders instead (__next.about/__PAGE__.txt) and every prefetch 404s.
// Flatten them to the names the browser asks for. On Linux, where Cloudflare builds, there is nothing to flatten.
let flattened = 0;
const flatten = (dir) => {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (!statSync(full).isDirectory() || name === "_next") continue;
    if (name.startsWith("__next.")) {
      const files = [];
      const collect = (current, parts) => {
        for (const child of readdirSync(current)) {
          const childPath = path.join(current, child);
          if (statSync(childPath).isDirectory()) collect(childPath, [...parts, child]);
          else files.push([childPath, [...parts, child].join(".")]);
        }
      };
      collect(full, [name]);
      for (const [source, target] of files) {
        mkdirSync(dir, { recursive: true });
        renameSync(source, path.join(dir, target));
        flattened += 1;
      }
      rmSync(full, { recursive: true, force: true });
    } else {
      flatten(full);
    }
  }
};
flatten(outDir);

// Share images are exported without a file extension, so they need their type set.
const shareImages = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name !== "_next") walk(full);
    } else if (name === "opengraph-image") {
      shareImages.push(`/${path.relative(outDir, full).split(path.sep).join("/")}`);
    }
  }
};
walk(outDir);

const indent = (pairs) => pairs.map(([key, value]) => `  ${key}: ${value}`).join("\n");
const headers = [
  `/*\n${indent(securityHeaders())}`,
  `/_next/static/*\n  Cache-Control: public, max-age=31536000, immutable`,
  `/sitemap.xml\n  Cache-Control: public, max-age=3600, stale-while-revalidate=86400`,
  `/llms.txt\n  Cache-Control: public, max-age=3600, stale-while-revalidate=86400\n  Content-Type: text/plain; charset=utf-8`,
  `/manifest.webmanifest\n  Content-Type: application/manifest+json`,
  ...shareImages.map((route) => `${route}\n  Content-Type: image/png`)
].join("\n\n");

writeFileSync(path.join(outDir, "_headers"), `${headers}\n`);
writeFileSync(path.join(outDir, "_redirects"), `${redirects.map((line) => line.join(" ")).join("\n")}\n`);
process.stdout.write(
  `cloudflare files: _headers (${shareImages.length} share images), _redirects (${redirects.length} rules), ${flattened} prefetch files flattened\n`
);
