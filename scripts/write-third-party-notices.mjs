// Writes public/third-party-notices.txt: the licence of every package the site
// depends on in production, plus the Schibsted Grotesk font. The build strips licence
// comments from the shipped JavaScript, so this file carries them instead.
// Ported from the Studio site (Nilesh1735/testans, scripts/write-third-party-notices.mjs).
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const output = path.join(root, "public", "third-party-notices.txt");
const fontLicence = path.join(root, "app", "fonts", "SCHIBSTED-GROTESK-LICENSE.txt");
const licenceFile = /^(licen[cs]e|copying|notice)(\.(md|txt|markdown))?$/i;

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));

function findPackage(name, fromDir) {
  let dir = fromDir;
  while (true) {
    const candidate = path.join(dir, "node_modules", name);
    if (existsSync(path.join(candidate, "package.json"))) {
      return candidate;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      return null;
    }
    dir = parent;
  }
}

function headerNotice(dir, manifest) {
  const entries = [manifest.main, manifest.module, "index.js"].filter(Boolean);
  for (const entry of entries) {
    const file = path.join(dir, entry);
    if (!existsSync(file)) {
      continue;
    }
    const match = readFileSync(file, "utf8").match(/\/\*![\s\S]*?\*\//);
    if (match && /licen[cs]e|copyright/i.test(match[0])) {
      return match[0];
    }
  }
  return null;
}

function licenceText(dir, manifest) {
  const files = readdirSync(dir)
    .filter((name) => licenceFile.test(name))
    .sort();
  if (files.length > 0) {
    return files.map((name) => readFileSync(path.join(dir, name), "utf8").trim()).join("\n\n");
  }
  return headerNotice(dir, manifest) ?? `Licence: ${licenceName(manifest)}`;
}

function licenceName(manifest) {
  if (typeof manifest.license === "string") {
    return manifest.license;
  }
  return manifest.license?.type ?? "not stated";
}

const packages = new Map();
const visit = (name, fromDir) => {
  const dir = findPackage(name, fromDir);
  if (!dir) {
    return;
  }
  const manifest = readJson(path.join(dir, "package.json"));
  const key = `${manifest.name}@${manifest.version}`;
  if (packages.has(key)) {
    return;
  }
  packages.set(key, {
    licence: licenceName(manifest),
    text: licenceText(dir, manifest).replace(/\r\n/g, "\n")
  });
  for (const child of Object.keys({
    ...manifest.dependencies,
    ...manifest.optionalDependencies
  })) {
    visit(child, dir);
  }
};

for (const name of Object.keys(readJson(path.join(root, "package.json")).dependencies)) {
  visit(name, root);
}

const byText = new Map();
for (const [key, { licence, text }] of [...packages].sort(([a], [b]) => a.localeCompare(b))) {
  const group = byText.get(text) ?? { licences: new Set(), names: [] };
  group.licences.add(licence);
  group.names.push(key);
  byText.set(text, group);
}

const rule = "=".repeat(78);
const sections = [...byText].map(
  ([text, { licences, names }]) => `${rule}\n${names.join("\n")}\nLicence: ${[...licences].join(", ")}\n${rule}\n\n${text}\n`
);

const font = `${rule}\nSchibsted Grotesk font (The Schibsted Grotesk Project Authors), served from this site and used in its share images\nLicence: SIL Open Font License 1.1\n${rule}\n\n${readFileSync(fontLicence, "utf8").replace(/\r\n/g, "\n").trim()}\n`;

const notice = [
  "Third-party software and fonts used by the AgentNine Studio Automation Showcase",
  "",
  "The Automation Showcase is built with the open-source packages and the font",
  "listed below. Each is used under its own licence, reproduced in full.",
  "Packages that share an identical licence text are listed together above it.",
  `${packages.size} packages and 1 font.`,
  "",
  "Names of other products, platforms and companies on this site, such as",
  "WhatsApp, Streamlit, CrewAI, FastAPI, React and Next.js, belong to their",
  "owners. They are named only to describe what a build uses or connects to;",
  "it does not mean those companies endorse or partner with AgentNine Studio.",
  "",
  font,
  ...sections
].join("\n");

writeFileSync(output, notice);
process.stdout.write(`Wrote ${path.relative(root, output)} (${packages.size} packages).\n`);
