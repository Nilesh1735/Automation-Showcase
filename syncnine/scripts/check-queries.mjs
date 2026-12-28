// Checks every database query in src/ against the app's schema (src/lib/db/schema.ts): table names, selected, embedded
// and filtered columns, the keys written by insert, update and upsert, upsert conflict targets, and function names.
// Typecheck can't see these, because the database client is untyped. Run with `npm run check:queries`.
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const repo = process.cwd();
const source = pathToFileURL(join(repo, "src/")).href;
// Lets this script load the app's own TypeScript files, with their "@/" addresses.
registerHooks({
  resolve: (name, context, next) => next(name.startsWith("@/") ? `${source}${name.slice(2)}.ts` : name, context),
  load(url, context, next) {
    if (!url.startsWith(source) || !url.endsWith(".ts")) return next(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
    });
    return { format: "module", source: outputText, shortCircuit: true };
  }
});
const load = (name) => import(`${source}lib/db/${name}.ts`);

const { schema } = await load("schema");
const tables = Object.fromEntries(
  Object.entries(schema.tables).map(([name, table]) => [name, Object.keys(table.columns)])
);
const functions = new Set(Object.keys(schema.functions));
if (existsSync(join(repo, "src/lib/db/directory.ts"))) {
  for (const name of Object.keys((await load("directory")).directorySchema.functions)) functions.add(name);
}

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
    // Parts that are string consts (a shared column list) are followed; anything else stands in as X.
    return (
      node.head.text +
      node.templateSpans.map((span) => `${templateText(span.expression) ?? "X"}${span.literal.text}`).join("")
    );
  return null;
};

function related(table, name) {
  // name is a table name (embedding by foreign key) or a foreign key column.
  if (tables[name]) return name;
  return schema.relations.find((relation) => relation.from === table && relation.column === name)?.to ?? null;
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
  for (const match of text.matchAll(/([a-z_.]+)\.(eq|neq|lt|lte|gt|gte|is|in|not|like|ilike)\./g)) {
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

const filterMethods = new Set(["eq", "neq", "gt", "gte", "lt", "lte", "like", "ilike", "is", "in", "not", "order"]);

function visit(node) {
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === "rpc"
  ) {
    const name = literal(node.arguments[0]);
    if (name === null) report(node, "rpc() name isn't a plain string");
    else if (!functions.has(name)) report(node, `no function "${name}"`);
  }
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === "from"
  ) {
    const table = literal(node.arguments[0]);
    if (table !== null) {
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
process.stdout.write(`${chains} database queries checked against the schema, ${problems.length} problems\n`);
