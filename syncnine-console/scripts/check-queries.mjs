// Checks every Supabase query in src/ against the database the migrations make: table names, selected, embedded and
// filtered columns, the keys written by insert, update and upsert, and upsert conflict targets. Typecheck can't see
// these, because the Supabase client here is untyped. Run with `npm run check:queries`.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import ts from "typescript";

const repo = process.cwd();
const db = await PGlite.create({ extensions: { pgcrypto } });
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth; create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create schema extensions; create publication supabase_realtime;
`);
const migrations = join(repo, "supabase", "migrations");
for (const file of readdirSync(migrations)
  .filter((name) => name.endsWith(".sql"))
  .sort()) {
  await db.exec(readFileSync(join(migrations, file), "utf8"));
}
const tables = {};
const columns = await db.query(
  "select table_name, column_name from information_schema.columns where table_schema = 'public' order by table_name, ordinal_position"
);
for (const row of columns.rows) {
  tables[row.table_name] ??= [];
  tables[row.table_name].push(row.column_name);
}
const fks = (
  await db.query(`select tc.table_name as from_table, ccu.table_name as to_table, kcu.column_name
    from information_schema.table_constraints tc
    join information_schema.key_column_usage kcu on kcu.constraint_name = tc.constraint_name
    join information_schema.constraint_column_usage ccu on ccu.constraint_name = tc.constraint_name
    where tc.constraint_type = 'FOREIGN KEY' and tc.table_schema = 'public'`)
).rows;
await db.close();

const config = ts.parseJsonConfigFileContent(
  ts.readConfigFile(join(repo, "tsconfig.json"), ts.sys.readFile).config,
  ts.sys,
  repo
);
const program = ts.createProgram(config.fileNames, config.options);
const checker = program.getTypeChecker();
const problems = [];
let chains = 0;

const where = (node) => {
  const file = node.getSourceFile();
  const { line } = file.getLineAndCharacterOfPosition(node.getStart());
  return `${file.fileName.replace(/\\/g, "/").split("/src/")[1] ?? file.fileName}:${line + 1}`;
};
const report = (node, text) => problems.push(`${where(node)}  ${text}`);
const literal = (node) =>
  node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : null;
const templateText = (node) => {
  if (!node) return null;
  if (ts.isIdentifier(node)) {
    // A const declared elsewhere: follow it to its string.
    const symbol = checker.getSymbolAtLocation(node);
    const target = symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
    const declaration = target?.valueDeclaration;
    if (declaration && ts.isVariableDeclaration(declaration)) return templateText(declaration.initializer);
  }
  if (literal(node) !== null) return literal(node);
  if (ts.isTemplateExpression(node))
    // Spans that are string consts (a shared column list) are followed; anything else stands in as X.
    return (
      node.head.text +
      node.templateSpans.map((span) => `${templateText(span.expression) ?? "X"}${span.literal.text}`).join("")
    );
  return null;
};

function related(table, name) {
  // name is a table name (embedding by foreign key) or a foreign key column.
  if (tables[name]) return name;
  const viaColumn = fks.find((fk) => fk.from_table === table && fk.column_name === name);
  return viaColumn?.to_table ?? null;
}

function splitTop(text) {
  const parts = [];
  let depth = 0;
  let current = "";
  for (const char of text) {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (char === "," && depth === 0) {
      parts.push(current);
      current = "";
    } else current += char;
  }
  if (current.trim()) parts.push(current);
  return parts.map((part) => part.trim()).filter(Boolean);
}

/** Checks a select string against a table; returns alias -> table for embedded resources. */
function checkSelect(node, table, text) {
  const embeds = {};
  for (const part of splitTop(text.replace(/\s+/g, " "))) {
    const embed = /^(?:([a-z_]+):)?([a-z_]+)(?:!([a-z_]+))?\s*\((.*)\)$/s.exec(part);
    if (embed) {
      const [, alias, name, , inner] = embed;
      const target = related(table, name);
      if (!target) {
        report(node, `${table}: can't embed "${name}"`);
        continue;
      }
      embeds[alias ?? name] = target;
      embeds[name] = target;
      checkSelect(node, target, inner);
      continue;
    }
    if (part === "*" || /^count(\(\))?$/.test(part)) continue;
    const column = /^(?:[a-z_]+:)?([a-z_]+)(?:::[a-z]+)?$/.exec(part)?.[1];
    if (!column) {
      report(node, `${table}: can't read select part "${part}"`);
      continue;
    }
    if (!tables[table].includes(column)) report(node, `${table}: no column "${column}" in select`);
  }
  return embeds;
}

function checkColumn(node, table, embeds, column, what) {
  if (column.includes(".")) {
    const [first, rest] = column.split(".");
    const target = embeds[first] ?? related(table, first);
    if (!target) return report(node, `${table}: unknown embedded "${first}" in ${what}`);
    if (!tables[target].includes(rest)) report(node, `${target}: no column "${rest}" in ${what}`);
    return;
  }
  if (!tables[table].includes(column)) report(node, `${table}: no column "${column}" in ${what}`);
}

function checkLogic(node, table, embeds, text) {
  for (const match of text.matchAll(/([a-z_.]+)\.(eq|neq|lt|lte|gt|gte|is|in|not|like|ilike|cs|cd|ov)\./g)) {
    const column = match[1].replace(/\.not$/, "");
    if (["and", "or", "not"].includes(column)) continue;
    checkColumn(node, table, embeds, column, "or()");
  }
}

function keysOf(node) {
  const type = checker.getTypeAtLocation(node);
  const element = checker.isArrayType(type) ? checker.getTypeArguments(type)[0] : type;
  return element ? element.getProperties().map((symbol) => symbol.getName()) : [];
}

const filterMethods = new Set([
  "eq",
  "neq",
  "gt",
  "gte",
  "lt",
  "lte",
  "like",
  "ilike",
  "is",
  "in",
  "contains",
  "containedBy",
  "overlaps",
  "not",
  "filter",
  "order",
  "textSearch",
  "match"
]);

function visit(node) {
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === "from"
  ) {
    const owner = node.expression.expression;
    const isStorage = ts.isPropertyAccessExpression(owner) && owner.name.text === "storage";
    const table = literal(node.arguments[0]);
    if (!isStorage && table !== null) {
      chains += 1;
      if (!tables[table]) report(node, `no table "${table}"`);
      else {
        // Walk up the chain: from(...).select(...).eq(...)...
        let embeds = {};
        let current = node;
        while (ts.isPropertyAccessExpression(current.parent) && ts.isCallExpression(current.parent.parent)) {
          const call = current.parent.parent;
          const method = current.parent.name.text;
          const [first, second] = call.arguments;
          if (method === "select" && first) {
            const text = templateText(first);
            if (text !== null) embeds = { ...embeds, ...checkSelect(call, table, text) };
            else report(call, `${table}: select isn't a plain string`);
          } else if (["insert", "update", "upsert"].includes(method) && first) {
            for (const key of keysOf(first)) {
              if (!tables[table].includes(key)) report(call, `${table}: ${method} writes unknown column "${key}"`);
            }
            if (method === "upsert" && second && ts.isObjectLiteralExpression(second)) {
              for (const property of second.properties) {
                if (property.name?.text === "onConflict") {
                  for (const column of (literal(property.initializer) ?? "").split(",")) {
                    if (!tables[table].includes(column.trim()))
                      report(call, `${table}: onConflict "${column}" unknown`);
                  }
                }
              }
            }
          } else if (method === "or" && first) {
            const text = templateText(first);
            if (text !== null) checkLogic(call, table, embeds, text);
          } else if (method === "match" && first) {
            for (const key of keysOf(first)) checkColumn(call, table, embeds, key, "match()");
          } else if (filterMethods.has(method) && first) {
            const column = literal(first);
            if (column !== null) checkColumn(call, table, embeds, column, `${method}()`);
            else report(call, `${table}: ${method}() column isn't a plain string`);
          }
          current = call;
        }
      }
    }
  }
  ts.forEachChild(node, visit);
}

for (const file of program.getSourceFiles()) {
  if (file.isDeclarationFile || !file.fileName.replace(/\\/g, "/").includes("/src/")) continue;
  visit(file);
}
if (problems.length) {
  process.stderr.write(`${problems.join("\n")}\n`);
  process.exitCode = 1;
}
process.stdout.write(`${chains} database queries checked against the migrations, ${problems.length} problems\n`);
