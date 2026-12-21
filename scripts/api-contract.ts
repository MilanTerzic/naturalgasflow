// lovable-skill: expo-backend-api@14. A newer skill release replaces this file; extend behavior in app code.
// Writes <app>/lib/api-contract.json and the phone's typed client <app>/lib/api.gen.ts from apiHandlers() routes.

import type { ModuleNode, Plugin, ViteDevServer } from "vite";

import { compile } from "json-schema-to-typescript";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import * as vite from "vite";
import { z } from "zod/v4";

import type { ApiMethod, ApiOperationEntry } from "../src/lib/api-route";

const ROUTES_DIR = "src/routes/api/public";
const URL_PREFIX = "/api/public";
const VERSION_ROUTE = `${ROUTES_DIR}/version.ts`;
const FLOOR_FILE = "src/lib/lovable-api-floor.json";
const WHOLE_NUMBER_FROM_1 = /^\d*[1-9]\d*$/;
// The key api-route.ts registers the entries under; a runtime import of it would load supabase-js into the Vite config.
const API_CONTRACT = Symbol.for("lovable.apiContract");
const MARKER = "// lovable-skill: expo-backend-api@14.";
// What the generated client hands a screen in place of an output enum value the build was not generated with.
const UNKNOWN_ENUM_VALUE = "__unknown__";
const PLUGIN_NAME = "lovable-api-contract";

// One older schema of an operation, as its route declares it with withPrevious. It answers every API-Version at or
// below `until` that no older entry covers.
export interface ContractPreviousSchema {
  until: number;
  // The operation answers these versions 426; the entry holds no schema.
  retired?: true;
  // Present when the route declares that side; an absent one is the next newer entry's that states it, else the
  // current schema's. A null input means this version sends none.
  input?: Record<string, unknown> | null;
  output?: Record<string, unknown>;
}

export interface ContractOperation {
  name: string;
  method: ApiMethod;
  path: string;
  file: string;
  summary?: string;
  public: boolean;
  // The current schema, the one the generated client is typed from.
  input: Record<string, unknown> | null;
  output: Record<string, unknown>;
  // The older schemas the operation still answers or has dropped, newest first; absent when it has none.
  previous?: ContractPreviousSchema[];
}

export interface ApiContract {
  // The API_VERSION every operation's top-level input and output belong to: the phone's lovable-api-version.ts,
  // which the generated client sends, else the version route's. Absent when neither is a whole number of 1 or more.
  apiVersion?: number;
  // The literal the client generated beside this file puts in place of an output enum value it does not know, so
  // Lovable's compatibility check does not count a new value as a break for the build.
  unknownEnumValue: string;
  operations: ContractOperation[];
  // Project-relative path -> "sha256:<hex>" of every file the operations were read from: the route files and the
  // modules they import, each hashed from the bytes the generator loaded. A hash that no longer matches the tree
  // marks the contract stale, which Lovable's compatibility check must not read as "nothing changed".
  sources: Record<string, string>;
}

export type LoadModule = (absolutePath: string) => Promise<Record<string, unknown>>;
// The files a loaded module imported, transitively, as absolute paths; from the loading server's module graph.
export type SourcesOf = (absolutePath: string) => string[];
// Absolute path -> "sha256:<hex>" of the bytes a file was loaded from; a later entry for a path wins.
export type LoadedHashes = Iterable<readonly [string, string]>;

export class ContractError extends Error {}

// The two folders Lovable reads a phone app from, taken the way install.sh takes them: the first whose
// package.json declares expo.
export function phoneAppDir(root: string): string | null {
  for (const dir of ["expo", "mobile"]) {
    const manifest = path.join(root, dir, "package.json");
    if (!existsSync(manifest)) continue;
    try {
      const pkg = JSON.parse(readFileSync(manifest, "utf8")) as Record<string, Record<string, unknown> | undefined>;
      if ("expo" in pkg || "expo" in (pkg["dependencies"] ?? {}) || "expo" in (pkg["devDependencies"] ?? {}))
        return dir;
    } catch {
      // Not a manifest the generator can read; the next folder may be the phone app.
    }
  }
  return null;
}

async function routeFiles(dir: string, base = dir): Promise<string[]> {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    // TanStack ignores "-" prefixed files and folders; tests are not routes.
    if (entry.name.startsWith("-")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await routeFiles(full, base)));
    else if (/\.tsx?$/.test(entry.name) && !/\.(test|spec)\.tsx?$/.test(entry.name))
      out.push(path.relative(base, full));
  }
  return out.sort();
}

// notes/$id.ts and notes.$id.ts both serve /api/public/notes/$id.
export function routePath(file: string): string {
  const segments = file
    .replace(/\.tsx?$/, "")
    .split(/[/.]/)
    .filter(
      (segment) => segment !== "index" && segment !== "route" && !/^\(.*\)$/.test(segment) && !segment.startsWith("_"),
    )
    .map((segment) => segment.replace(/_$/, ""));
  return [URL_PREFIX, ...segments].join("/");
}

function pathParams(routePathValue: string): string[] {
  return routePathValue
    .split("/")
    .filter((segment) => segment.startsWith("$") && segment.length > 1)
    .map((segment) => segment.slice(1));
}

function toJsonSchema(schema: z.ZodType, io: "input" | "output", where: string): Record<string, unknown> {
  try {
    return z.toJSONSchema(schema, { io, target: "draft-7" }) as Record<string, unknown>;
  } catch (error) {
    throw new ContractError(
      `${where}: the ${io} schema cannot be sent as JSON (${error instanceof Error ? error.message : String(error)}). ` +
        "Use JSON types only, e.g. z.iso.datetime({ offset: true }) instead of z.date().",
    );
  }
}

// A path param arrives from the URL as text, laid over the body by the route helper; a schema that takes only a
// number would answer 400 to every call while the generated client types it as number.
function acceptsString(schema: z.ZodType | undefined, jsonSchema: unknown): boolean {
  if ((schema?.def as { coerce?: boolean } | undefined)?.coerce) return true;
  const type = (jsonSchema as { type?: unknown } | undefined)?.type;
  if (type === undefined) return true;
  return Array.isArray(type) ? type.includes("string") : type === "string";
}

// The route helper lays the URL's path params over every input before its schema checks it.
function checkPathParams(
  schema: z.ZodType | undefined,
  jsonSchema: Record<string, unknown> | null,
  params: string[],
  at: string,
): void {
  if (params.length === 0) return;
  const properties = (jsonSchema?.["properties"] ?? {}) as Record<string, unknown>;
  const shape = (schema as { shape?: Record<string, z.ZodType> } | undefined)?.shape ?? {};
  const missing = params.filter((param) => !(param in properties));
  if (missing.length > 0) {
    throw new ContractError(`${at}: the input schema must declare the path param(s) ${missing.join(", ")}`);
  }
  const numeric = params.filter((param) => !acceptsString(shape[param], properties[param]));
  if (numeric.length > 0) {
    throw new ContractError(
      `${at}: the path param(s) ${numeric.join(", ")} must accept the string the URL carries: ` +
        "z.string(), z.uuid(), or z.coerce.number() for a numeric id",
    );
  }
}

function previousSchemas(
  previous: NonNullable<ApiOperationEntry["previous"]>,
  params: string[],
  at: string,
): ContractPreviousSchema[] {
  return previous.map((older) => {
    if ("retired" in older) return { until: older.until, retired: true };
    const where = `${at} until ${older.until}`;
    const schemas: ContractPreviousSchema = { until: older.until };
    if (older.input) {
      // z.undefined() is how a version that sent no input is declared, and it has no JSON schema.
      const noInput = (older.input.def as { type?: string } | undefined)?.type === "undefined";
      schemas.input = noInput ? null : toJsonSchema(older.input, "input", where);
      checkPathParams(older.input, schemas.input, params, where);
    }
    if (older.output) schemas.output = toJsonSchema(older.output, "output", where);
    return schemas;
  });
}

function declaredOperations(mod: Record<string, unknown>): ApiOperationEntry[] | null {
  const route = mod["Route"] as { options?: { server?: { handlers?: unknown } } } | undefined;
  const handlers = route?.options?.server?.handlers;
  if (!handlers || typeof handlers !== "object") return null;
  const entries = (handlers as Record<symbol, unknown>)[API_CONTRACT];
  return Array.isArray(entries) ? (entries as ApiOperationEntry[]) : null;
}

// The API_VERSION literal a file declares, as Lovable reads it for a store build: a commented-out or computed one
// is none.
function apiVersionConstant(root: string, relative: string): string | undefined {
  const file = path.join(root, relative);
  return existsSync(file) ? apiVersionIn(readFileSync(file, "utf8")) : undefined;
}

function apiVersionIn(source: string): string | undefined {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "");
  return /^(?:export\s+)?const\s+API_VERSION\s*(?::\s*string)?\s*=\s*["']([^"']*)["'](?:\s+as\s+const)?\s*;?\s*(?:\/\/.*)?$/m.exec(
    code,
  )?.[1];
}

function phoneVersionFile(phoneApp: string): string {
  return `${phoneApp}/lib/lovable-api-version.ts`;
}

// The version the contract states as apiVersion, the file it was read from and the hash of the bytes read.
function currentApiVersion(root: string): { version: number; file: string; hash: string } | undefined {
  const phoneApp = phoneAppDir(root);
  for (const file of [...(phoneApp ? [phoneVersionFile(phoneApp)] : []), VERSION_ROUTE]) {
    const absolute = path.join(root, file);
    if (!existsSync(absolute)) continue;
    const bytes = readFileSync(absolute);
    const value = apiVersionIn(bytes.toString("utf8"));
    if (value !== undefined && WHOLE_NUMBER_FROM_1.test(value))
      return { version: Number(value), file, hash: bytesHash(bytes) };
  }
  return undefined;
}

function bytesHash(bytes: Uint8Array): string {
  return "sha256:" + createHash("sha256").update(bytes).digest("hex");
}

// The key of an existing file in LoadedHashes: its real path, which is how Vite names a loaded module.
function loadedKey(absolutePath: string): string {
  return path.normalize(realpathSync(absolutePath));
}

export async function buildContract(
  root: string,
  load: LoadModule,
  sourcesOf: SourcesOf = () => [],
  loaded: LoadedHashes = [],
): Promise<ApiContract> {
  const dir = path.join(root, ROUTES_DIR);
  const operations: ContractOperation[] = [];
  const problems: string[] = [];
  const sourceFiles = new Set<string>();
  for (const file of await routeFiles(dir)) {
    const where = `${ROUTES_DIR}/${file}`;
    const absolute = path.join(dir, file);
    let declared: ApiOperationEntry[] | null;
    try {
      declared = declaredOperations(await load(absolute));
    } catch (error) {
      problems.push(`${where}: failed to load (${error instanceof Error ? error.message : String(error)})`);
      continue;
    }
    sourceFiles.add(absolute);
    for (const imported of sourcesOf(absolute)) sourceFiles.add(imported);
    if (!declared) {
      // Routes written without apiHandlers (the version route, webhooks) are not part of the phone API. One that
      // calls it but exposes no entries lost its server handlers on the way in, and silence would empty the contract.
      if (/\bapiHandlers\s*\(/.test(await readFile(path.join(dir, file), "utf8"))) {
        problems.push(
          `${where}: calls apiHandlers but the loaded module exposes no operations; keep the call at ` +
            "export const Route = createFileRoute(...)({ server: { handlers: apiHandlers(...) } })",
        );
      }
      continue;
    }
    const urlPath = routePath(file);
    for (const { method, operation, previous } of declared) {
      const at = `${where} ${method}`;
      try {
        if (!/^[a-z][A-Za-z0-9]*$/.test(operation.name)) {
          throw new ContractError(`${at}: name "${operation.name}" must be camelCase, e.g. listNotes`);
        }
        const input = operation.input ? toJsonSchema(operation.input, "input", at) : null;
        const params = pathParams(urlPath);
        checkPathParams(operation.input, input, params, at);
        operations.push({
          name: operation.name,
          method,
          path: urlPath,
          file: where,
          ...(operation.summary ? { summary: operation.summary } : {}),
          public: operation.public === true,
          input,
          output: toJsonSchema(operation.output, "output", at),
          ...(previous?.length ? { previous: previousSchemas(previous, params, at) } : {}),
        });
      } catch (error) {
        problems.push(error instanceof Error ? error.message : String(error));
      }
    }
  }
  const seen = new Map<string, string>();
  for (const op of operations) {
    const other = seen.get(op.name);
    if (other) problems.push(`operation name "${op.name}" is declared twice: ${other} and ${op.file}`);
    seen.set(op.name, op.file);
  }
  if (problems.length > 0) throw new ContractError(problems.join("\n"));
  operations.sort((a, b) => a.name.localeCompare(b.name));
  const current = currentApiVersion(root);
  const hashes = new Map(loaded);
  // Hashed with the sources, so a contract generated before an API_VERSION change reads stale. A version file a
  // route also loaded keeps the hash of the bytes that route was loaded from.
  if (current) {
    const versionFile = path.join(root, current.file);
    sourceFiles.add(versionFile);
    if (!hashes.has(loadedKey(versionFile))) hashes.set(loadedKey(versionFile), current.hash);
  }
  const sources: Record<string, string> = {};
  for (const absolute of [...sourceFiles].sort()) {
    const relative = path.relative(root, absolute).split(path.sep).join("/");
    // Dependencies outside the project (node_modules, a linked package) change only with the lockfile.
    if (relative.startsWith("../") || relative.split("/").includes("node_modules") || !existsSync(absolute)) continue;
    // A file whose load was not recorded (another plugin loaded it) is hashed from disk.
    sources[relative] = hashes.get(loadedKey(absolute)) ?? bytesHash(readFileSync(absolute));
  }
  return {
    ...(current ? { apiVersion: current.version } : {}),
    unknownEnumValue: UNKNOWN_ENUM_VALUE,
    operations,
    sources,
  };
}

// Every project file a loaded module imports, transitively, read from the loading server's module graph.
export function moduleSources(server: ViteDevServer): SourcesOf {
  return (absolutePath) => {
    const imported = new Set<string>();
    const seen = new Set<ModuleNode>();
    const queue = [...(server.moduleGraph.getModulesByFile(absolutePath) ?? [])];
    while (queue.length > 0) {
      const mod = queue.pop()!;
      if (seen.has(mod)) continue;
      seen.add(mod);
      if (mod.file && mod.file !== absolutePath) imported.add(mod.file);
      queue.push(...mod.importedModules, ...mod.ssrImportedModules);
    }
    return [...imported];
  };
}

// json-schema-to-typescript capitalizes a letter after a digit in the type name it declares (verify2fa ->
// Verify2FaOutput), so the signature uses the same spelling.
function typeName(operationName: string, suffix: string): string {
  return (operationName.charAt(0).toUpperCase() + operationName.slice(1) + suffix).replace(
    /([\d$]+[a-zA-Z])/g,
    (match) => match.toUpperCase(),
  );
}

// Where zod's draft-7 output nests a schema that can hold an array: one schema or a list of them, and schemas by name.
const SUBSCHEMAS = ["items", "additionalItems", "additionalProperties", "anyOf", "oneOf", "allOf", "not"];
const NAMED_SUBSCHEMAS = ["properties", "patternProperties", "definitions"];

// Takes the length limits off an array of one item type and returns them as the tags json-schema-to-typescript writes
// for a limit. A tuple keeps its limits.
function takeArrayLimits(schema: JsonSchema): string[] {
  if (Array.isArray(schema["items"])) return [];
  const limits = ["minItems", "maxItems"].filter((key) => key in schema);
  const tags = limits.map((key) => `@${key} ${schema[key]}`);
  for (const key of limits) delete schema[key];
  return tags;
}

// The schema the client's types are emitted from. zod types an array of one item type as a plain array, so its length
// limits become comment tags, and no tuple types.
function withoutArrayLimits(schema: JsonSchema): JsonSchema {
  const typed = { ...schema };
  const tags = takeArrayLimits(typed);
  // json-schema-to-typescript writes no comment for a member of a union, so a member's tags go on the union.
  for (const key of ["anyOf", "oneOf"]) {
    const members = typed[key];
    if (Array.isArray(members))
      typed[key] = members.map((member) => {
        if (!isSchema(member)) return member;
        const copy = { ...member };
        tags.push(...takeArrayLimits(copy));
        return copy;
      });
  }
  if (tags.length > 0) {
    const text = tags.join("\n");
    typed["description"] = typed["description"] ? `${typed["description"]}\n\n${text}` : text;
  }
  const inner = (value: unknown) => (isSchema(value) ? withoutArrayLimits(value) : value);
  for (const key of SUBSCHEMAS) {
    const value = typed[key];
    if (key in typed) typed[key] = Array.isArray(value) ? value.map(inner) : inner(value);
  }
  for (const key of NAMED_SUBSCHEMAS) {
    const named = typed[key];
    if (isSchema(named))
      typed[key] = Object.fromEntries(Object.entries(named).map(([name, value]) => [name, inner(value)]));
  }
  return typed;
}

async function emitType(schema: Record<string, unknown>, name: string): Promise<string> {
  const { $schema: _ignored, ...rest } = withoutArrayLimits(schema);
  return compile({ ...rest, title: name } as Parameters<typeof compile>[0], name, {
    bannerComment: "",
    additionalProperties: false,
    format: true,
    strictIndexSignatures: true,
  });
}

// Where a response carries enum values and which ones the build knows there, as the generated client reads it.
interface EnumShape {
  enum?: unknown[];
  props?: Record<string, EnumShape>;
  items?: EnumShape;
  // An anyOf with one branch per JSON type, keyed by that type.
  anyOf?: Record<string, EnumShape>;
}

type JsonSchema = Record<string, unknown>;

function isSchema(value: unknown): value is JsonSchema {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasProperties(schema: JsonSchema): boolean {
  return isSchema(schema["properties"]) && Object.keys(schema["properties"]).length > 0;
}

// The values of an enum, a literal, or a union of them at any depth; null for any other schema.
function literalValues(schema: JsonSchema): unknown[] | null {
  const anyOf = schema["anyOf"];
  if (Array.isArray(anyOf)) {
    const values = anyOf.map((branch) =>
      isSchema(branch) && !hasProperties(branch) && !("items" in branch) ? literalValues(branch) : null,
    );
    return values.length > 0 && values.every((branchValues) => branchValues !== null) ? values.flat() : null;
  }
  const listed: unknown[] = Array.isArray(schema["enum"]) ? schema["enum"] : [];
  const values = "const" in schema ? [...listed, schema["const"]] : listed;
  return values.length > 0 ? values : null;
}

function jsonTypeOf(value: unknown): string {
  return value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
}

function declaredTypes(schema: JsonSchema): string[] | null {
  const declared = schema["type"];
  return typeof declared === "string" ? [declared] : Array.isArray(declared) ? (declared as string[]) : null;
}

// The one type the members of a union of literals declare, "" when none declares one, and null when they declare
// several: the compatibility check reads only the first two as one enum.
function literalUnionType(members: JsonSchema[]): string | null {
  const types = new Set<string>();
  for (const member of members) {
    const nested = member["anyOf"];
    const declared = Array.isArray(nested) ? literalUnionType(nested.filter(isSchema)) : declaredTypes(member);
    if (declared === null && Array.isArray(nested)) return null;
    if (Array.isArray(declared) && declared.length > 1) return null;
    const type = Array.isArray(declared) ? declared[0] : declared;
    if (type) types.add(type);
  }
  return types.size > 1 ? null : ([...types][0] ?? "");
}

// The JSON types a union branch is picked by, integer read as number; null for a branch the compatibility check
// reads no type from, which makes it keep the whole union strict (unreplaced in api_contract_diff.go).
function schemaTypes(schema: JsonSchema): string[] | null {
  const anyOf = schema["anyOf"];
  const folded = Array.isArray(anyOf) && literalValues(schema) ? literalUnionType(anyOf.filter(isSchema)) : null;
  const types = declaredTypes(schema) ?? (folded ? [folded] : null);
  return types && [...new Set(types.map((type) => (type === "integer" ? "number" : type)))];
}

// Adds UNKNOWN_ENUM_VALUE to each enum of an output schema, for the client's types, and returns where those enums
// sit, for the run-time step. It must reach every enum Lovable's compatibility check compares.
function withUnknownEnumValue(schema: JsonSchema): { schema: JsonSchema; shape: EnumShape | null } {
  const walked = walkEnums(schema);
  if (!walked.shape) return { schema, shape: null };
  // json-schema-to-typescript declares a titled node under that name, which an input may declare unchanged.
  const { title: _title, ...untitled } = walked.schema;
  return { schema: untitled, shape: walked.shape };
}

function walkEnums(schema: JsonSchema): { schema: JsonSchema; shape: EnumShape | null } {
  const anyOf = schema["anyOf"];
  const known = literalValues(schema);
  if (known && Array.isArray(anyOf)) {
    return { schema: { ...schema, anyOf: [...anyOf, { const: UNKNOWN_ENUM_VALUE }] }, shape: { enum: known } };
  }
  if (known) {
    const { const: _single, ...rest } = schema;
    return { schema: { ...rest, enum: [...new Set([...known, UNKNOWN_ENUM_VALUE])] }, shape: { enum: known } };
  }
  if (Array.isArray(anyOf)) {
    if (!anyOf.every(isSchema)) return { schema, shape: null };
    const branches: JsonSchema[] = anyOf;
    const types = branches.map(schemaTypes);
    const all = types.flatMap((branchTypes) => branchTypes ?? []);
    // Branches that share a type, or one that admits any, cannot be told apart by the value that arrives.
    if (types.includes(null) || new Set(all).size !== all.length) return { schema, shape: null };
    const byType: Record<string, EnumShape> = {};
    const typed = branches.map((branch, at) => {
      const inner = withUnknownEnumValue(branch);
      if (inner.shape) for (const type of types[at] ?? []) byType[type] = inner.shape;
      return inner.schema;
    });
    return { schema: { ...schema, anyOf: typed }, shape: Object.keys(byType).length > 0 ? { anyOf: byType } : null };
  }
  const typed: JsonSchema = { ...schema };
  const shape: EnumShape = {};
  if (isSchema(schema["properties"])) {
    // In the client's object literal and its assignment this name sets the prototype, not a key.
    if (Object.prototype.hasOwnProperty.call(schema["properties"], "__proto__"))
      throw new ContractError('an output field cannot be named "__proto__"; rename it');
    const walked = Object.entries(schema["properties"]).map(
      ([name, property]) =>
        [name, isSchema(property) ? withUnknownEnumValue(property) : { schema: property, shape: null }] as const,
    );
    typed["properties"] = Object.fromEntries(walked.map(([name, inner]) => [name, inner.schema]));
    const props = Object.fromEntries(walked.flatMap(([name, inner]) => (inner.shape ? [[name, inner.shape]] : [])));
    if (Object.keys(props).length > 0) shape.props = props;
  }
  if (isSchema(schema["items"])) {
    const inner = withUnknownEnumValue(schema["items"]);
    typed["items"] = inner.schema;
    if (inner.shape) shape.items = inner.shape;
  }
  return { schema: typed, shape: shape.props || shape.items ? shape : null };
}

// The step the generated client runs on a response whose schema has an enum.
const KNOWN_ENUMS = `// An enum value in a response that this build was not generated with reaches screens as this literal.
export const UNKNOWN_ENUM_VALUE = ${JSON.stringify(UNKNOWN_ENUM_VALUE)};

interface EnumShape {
  enum?: unknown[];
  props?: Record<string, EnumShape>;
  items?: EnumShape;
  anyOf?: Record<string, EnumShape>;
}

function _knownEnums(value: unknown, shape: EnumShape): unknown {
  if (shape.enum) return shape.enum.includes(value) ? value : UNKNOWN_ENUM_VALUE;
  if (shape.anyOf) {
    const branch = shape.anyOf[value === null ? "null" : Array.isArray(value) ? "array" : typeof value];
    return branch ? _knownEnums(value, branch) : value;
  }
  if (Array.isArray(value)) {
    const items = shape.items;
    return items ? value.map((item) => _knownEnums(item, items)) : value;
  }
  if (value !== null && typeof value === "object" && shape.props) {
    const record = value as Record<string, unknown>;
    for (const [key, prop] of Object.entries(shape.props)) {
      if (Object.prototype.hasOwnProperty.call(record, key)) record[key] = _knownEnums(record[key], prop);
    }
  }
  return value;
}
`;

export async function renderClient(contract: ApiContract): Promise<string> {
  const outputs = contract.operations.map((op) => withUnknownEnumValue(op.output));
  const lines: string[] = [
    `${MARKER} Generated from ${ROUTES_DIR}/ by \`bun run gen:api\`; do not edit.`,
    'import { api, setTokenProvider } from "./lovable-api";',
    'import { getAccessToken } from "./api-auth";',
    "",
    'export { ApiError } from "./lovable-api";',
    "",
    "setTokenProvider(getAccessToken);",
    "",
  ];
  if (outputs.some((output) => output.shape)) lines.push(KNOWN_ENUMS);
  for (const [at, op] of contract.operations.entries()) {
    const output = outputs[at] ?? { schema: op.output, shape: null };
    const inputType = typeName(op.name, "Input");
    const outputType = typeName(op.name, "Output");
    if (op.input) lines.push((await emitType(op.input, inputType)).trim());
    lines.push((await emitType(output.schema, outputType)).trim());

    const params = pathParams(op.path);
    const urlExpr =
      "`" +
      op.path
        .split("/")
        .map((segment) =>
          segment.startsWith("$") ? "${encodeURIComponent(String(" + segment.slice(1) + "))}" : segment,
        )
        .join("/") +
      "`";
    const body: string[] = [];
    const payload = op.input
      ? params.length > 0
        ? (body.push(`  const { ${params.join(", ")}, ...rest } = input;`), "rest")
        : "input"
      : null;
    const required = (op.input?.["required"] ?? []) as unknown[];
    const parameter = op.input ? (required.length === 0 ? `input: ${inputType} = {}` : `input: ${inputType}`) : "";
    const call = `api.${op.method.toLowerCase()}<${outputType}>`;
    const known = output.shape
      ? `.then((data) => _knownEnums(data, ${JSON.stringify(output.shape)}) as ${outputType})`
      : "";
    if (op.method === "GET" || op.method === "DELETE") {
      const query = payload ? ` + "?input=" + encodeURIComponent(JSON.stringify(${payload}))` : "";
      body.push(`  return ${call}(${urlExpr}${query})${known};`);
    } else {
      body.push(`  return ${call}(${urlExpr}${payload ? `, ${payload}` : ""})${known};`);
    }
    if (op.summary) lines.push(`/** ${op.summary.replace(/\*\//g, "* /")} */`);
    lines.push(`export function ${op.name}(${parameter}): Promise<${outputType}> {`, ...body, "}", "");
  }
  return lines.join("\n");
}

export interface GenerateResult {
  phoneApp: string;
  operations: number;
  changed: string[];
}

// A source was loaded again from other bytes during the run, so the operations may mix two versions of it;
// nothing was written.
export class SourcesChangedError extends ContractError {
  constructor() {
    super("a source file changed while the routes were being loaded; run again");
  }
}

// The loads one generator run caused itself, as opposed to loads another request to the server caused.
interface RunLoads {
  // Real path -> hash of the bytes the run first loaded the file from.
  hashes: Map<string, string>;
  // The run loaded one file from two different contents.
  conflict: boolean;
}

// What apiContractPlugin records as the server loads files as server-side modules, keyed by real path.
interface LoadRecord {
  // "sha256:<hex>" of the bytes the file was last loaded from.
  hashes: Map<string, string>;
  // For a file loaded again from other bytes: the value of count at that load.
  reloads: Map<string, number>;
  count: number;
  // Holds the run whose module request led to the load in progress.
  run: AsyncLocalStorage<RunLoads>;
}

// With check set, writes nothing and reports the files that are out of date. settled is asked about the
// contract's project-relative source files before anything is written.
export async function generateApiContract(
  root: string,
  load: LoadModule,
  options: {
    check?: boolean;
    sources?: SourcesOf;
    loaded?: LoadedHashes;
    settled?: (sources: string[]) => boolean;
  } = {},
): Promise<GenerateResult> {
  const phoneApp = phoneAppDir(root);
  if (!phoneApp)
    throw new ContractError("no phone app: neither expo/package.json nor mobile/package.json declares expo");
  const contract = await buildContract(root, load, options.sources, options.loaded);
  if (options.settled && !options.settled(Object.keys(contract.sources))) throw new SourcesChangedError();
  const files: Record<string, string> = {
    [`${phoneApp}/lib/api-contract.json`]: JSON.stringify(contract, null, 2) + "\n",
    [`${phoneApp}/lib/api.gen.ts`]: await renderClient(contract),
  };
  const changed: string[] = [];
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(root, relative);
    const current = existsSync(target) ? await readFile(target, "utf8") : null;
    if (current === content) continue;
    changed.push(relative);
    if (!options.check) {
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, content);
    }
  }
  return { phoneApp, operations: contract.operations.length, changed };
}

type CreateModuleRunner = (
  environment: unknown,
  options: { hmr: false; sourcemapInterceptor: false },
) => { import(file: string): Promise<Record<string, unknown>>; close(): Promise<void> };

// Generates from the routes as the server loads them now.
//
// Each run loads through a module runner of its own: the server's shared loader hands back a module it evaluated
// before an edit when another request made the server transform the file again first. A fingerprint is the hash
// apiContractPlugin recorded of the bytes the run loaded, or for a module the server already held, of the bytes
// the server loaded it from. A source someone else reloaded from other bytes during the run, which the run may
// hold either version of, fails it with SourcesChangedError.
export async function generateFromServer(
  server: ViteDevServer,
  options: { check?: boolean } = {},
): Promise<GenerateResult> {
  const root = server.config.root;
  const record = server.config.plugins.find((plugin) => plugin.name === PLUGIN_NAME)?.api as LoadRecord | undefined;
  const before = record?.count ?? 0;
  const own: RunLoads = { hashes: new Map(), conflict: false };
  const createRunner = (vite as { createServerModuleRunner?: CreateModuleRunner }).createServerModuleRunner;
  const environment = (server as { environments?: Record<string, unknown> }).environments?.["ssr"];
  // Vite before 6 has no module runner; its ssrLoadModule evaluates a changed module again.
  const runner =
    createRunner && environment ? createRunner(environment, { hmr: false, sourcemapInterceptor: false }) : undefined;
  const generate = () =>
    generateApiContract(root, (file) => (runner ? runner.import(file) : server.ssrLoadModule(file)), {
      check: options.check === true,
      sources: moduleSources(server),
      loaded: {
        *[Symbol.iterator]() {
          yield* record?.hashes ?? [];
          yield* own.hashes;
        },
      },
      settled: (sources) =>
        !own.conflict &&
        sources.every((relative) => {
          const file = loadedKey(path.join(root, relative));
          return own.hashes.has(file) || (record?.reloads.get(file) ?? 0) <= before;
        }),
    });
  try {
    return await (record ? record.run.run(own, generate) : generate());
  } finally {
    await runner?.close();
  }
}

const FLOOR_KEYS = ["*", "ios", "android"];
const FLOOR_FIELDS = ["min", "updateAvailable"];

// What is wrong with the version values the version route reads: API_VERSION in the route and in the phone's
// lovable-api-version.ts, and every entry of the floor file. The route ignores a value it cannot read, so a
// typo that reached a publish would silently stop blocking builds; the build refuses it first.
export function versionProblems(root: string): string[] {
  const problems: string[] = [];
  const apiVersionIn = (relative: string) => {
    const value = apiVersionConstant(root, relative);
    if (value !== undefined && !WHOLE_NUMBER_FROM_1.test(value))
      problems.push(`${relative}: API_VERSION "${value}" is not a whole number of 1 or more`);
  };
  apiVersionIn(VERSION_ROUTE);
  const phoneApp = phoneAppDir(root);
  if (phoneApp) apiVersionIn(phoneVersionFile(phoneApp));

  const floorPath = path.join(root, FLOOR_FILE);
  if (!existsSync(floorPath)) return problems;
  let floors: unknown;
  try {
    floors = JSON.parse(readFileSync(floorPath, "utf8"));
  } catch {
    return [...problems, `${FLOOR_FILE}: not valid JSON`];
  }
  if (!floors || typeof floors !== "object" || Array.isArray(floors)) {
    return [...problems, `${FLOOR_FILE}: must be a JSON object keyed by "*", "ios" or "android"`];
  }
  for (const [key, entry] of Object.entries(floors)) {
    if (!FLOOR_KEYS.includes(key)) {
      problems.push(`${FLOOR_FILE}: unknown key "${key}"; use "*", "ios" or "android"`);
      continue;
    }
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      problems.push(`${FLOOR_FILE}: "${key}" must be an object with min and updateAvailable`);
      continue;
    }
    for (const [field, value] of Object.entries(entry)) {
      if (!FLOOR_FIELDS.includes(field)) {
        problems.push(`${FLOOR_FILE}: "${key}".${field} is not read; use min or updateAvailable`);
      } else if (typeof value !== "string" || !/^\d+(\.\d+){0,2}$/.test(value)) {
        problems.push(
          `${FLOOR_FILE}: "${key}".${field} ${JSON.stringify(value)} is not one to three dot-separated integers`,
        );
      }
    }
  }
  return problems;
}

// Regenerates on dev-server start and whenever a route file, a module a route imports (a shared schema) or the
// phone's API_VERSION file changes, and fails a build whose version values the route could not read.
export function apiContractPlugin(): Plugin {
  let server: ViteDevServer | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = Promise.resolve();
  let root = "";
  let command: "build" | "serve" = "serve";
  const record: LoadRecord = { hashes: new Map(), reloads: new Map(), count: 0, run: new AsyncLocalStorage() };
  const run = () => {
    running = running.then(async () => {
      if (!server) return;
      const logger = server.config.logger;
      try {
        const result = await generateFromServer(server);
        if (result.changed.length > 0) {
          logger.info(`[api-contract] wrote ${result.changed.join(", ")} (${result.operations} operations)`);
        }
      } catch (error) {
        if (error instanceof SourcesChangedError) {
          clearTimeout(timer);
          timer = setTimeout(run, 300);
          return;
        }
        logger.error(`[api-contract] ${error instanceof Error ? error.message : String(error)}`);
      }
    });
  };
  return {
    name: PLUGIN_NAME,
    enforce: "pre",
    api: record,
    // Reads the file just before Vite does, so the recorded hash is never of newer bytes than the module.
    async load(id, options) {
      const file = path.normalize(id.replace(/[?#].*$/, ""));
      // Only the environment the generator loads from counts; Vite before 6 has one server side and names none.
      const environment = (this as { environment?: { name?: string } }).environment?.name;
      const serverSide = environment === undefined ? options?.ssr === true : environment === "ssr";
      if (command !== "serve" || !serverSide || !path.isAbsolute(file)) return null;
      let hash: string;
      try {
        hash = bytesHash(await readFile(file));
      } catch {
        return null;
      }
      const own = record.run.getStore();
      if (own && !own.hashes.has(file)) own.hashes.set(file, hash);
      else if (own && own.hashes.get(file) !== hash) own.conflict = true;
      if (record.hashes.has(file) && record.hashes.get(file) !== hash) record.reloads.set(file, ++record.count);
      record.hashes.set(file, hash);
      return null;
    },
    configResolved(config) {
      root = config.root;
      command = config.command;
    },
    buildStart() {
      if (command !== "build") return;
      const problems = versionProblems(root);
      if (problems.length > 0) this.error(`[api-contract] ${problems.join("; ")}`);
    },
    configureServer(devServer) {
      if (process.env["LOVABLE_API_CONTRACT_CLI"]) return;
      server = devServer;
      for (const problem of versionProblems(devServer.config.root)) {
        devServer.config.logger.error(`[api-contract] ${problem}; the publish build refuses it`);
      }
      const routesDir = path.join(devServer.config.root, ROUTES_DIR) + path.sep;
      const isVersionFile = (file: string): boolean => {
        const phoneApp = phoneAppDir(devServer.config.root);
        return phoneApp !== null && file === path.join(devServer.config.root, phoneVersionFile(phoneApp));
      };
      const feedsARoute = (file: string): boolean => {
        if (file.startsWith(routesDir) || isVersionFile(file)) return true;
        const seen = new Set<ModuleNode>();
        const queue = [...(devServer.moduleGraph.getModulesByFile(file) ?? [])];
        while (queue.length > 0) {
          const mod = queue.pop()!;
          if (seen.has(mod)) continue;
          seen.add(mod);
          if (mod.file?.startsWith(routesDir)) return true;
          queue.push(...mod.importers);
        }
        return false;
      };
      const schedule = (file: string) => {
        if (!feedsARoute(file)) return;
        clearTimeout(timer);
        timer = setTimeout(run, 300);
      };
      devServer.watcher.on("add", schedule);
      devServer.watcher.on("change", schedule);
      devServer.watcher.on("unlink", schedule);
      devServer.httpServer?.once("listening", run);
      if (!devServer.httpServer) run();
    },
  };
}
