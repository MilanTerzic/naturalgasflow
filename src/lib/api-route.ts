// lovable-skill: expo-backend-api@11. A newer skill release replaces this file; extend behavior in app code.
// Declares the phone app's API; `bun run gen:api` turns it into <app>/lib/api.gen.ts, the phone's only way to data.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod/v4";

import type { Database } from "@/integrations/supabase/types";

import { ApiAuthError, authenticateApiRequest } from "./api-auth.server";

export type ApiMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface ApiContext<Input, UserId> {
  input: Input;
  // Reads and writes as the caller, so row-level security applies.
  supabase: SupabaseClient<Database>;
  userId: UserId;
  request: Request;
}

export interface ApiOperation<
  I extends z.ZodType = z.ZodType,
  O extends z.ZodType = z.ZodType,
  P extends boolean = boolean,
> {
  // The phone client's function name; renaming it breaks installed builds.
  name: string;
  summary?: string;
  // An object schema. Path params ($id) are merged in as the URL's strings; GET and DELETE send the rest as ?input=<json>.
  input?: I;
  output: O;
  // Callable without sign-in; userId is then null when the caller sent no token.
  public?: P;
  handler: (ctx: ApiContext<z.output<I>, P extends true ? string | null : string>) => Promise<z.input<O>> | z.input<O>;
}

// An older schema of one operation, kept for installed builds that send an older API-Version.
//
// Chain the older schemas after the current operation, newest first:
//   apiGet({ name: "getHike", output: Hike, handler })
//     .withPrevious({ until: 2, output: HikeV2, down: (hike) => ({ ...hike, km: hike.meters / 1000 }) })
//     .withPrevious({ until: 1, retired: true })
// A call gets the entry with the smallest `until` at or above its API-Version; a missing or unreadable one counts
// as 1. A translation gets only the value and knows only the next newer schema.
export type ApiPreviousSchema<
  I extends z.ZodType = z.ZodType,
  O extends z.ZodType = z.ZodType,
  NextI extends z.ZodType = z.ZodType,
  NextO extends z.ZodType = z.ZodType,
> = {
  // The last API_VERSION this schema answers, a whole number below the `until` of the entry before it.
  until: number;
} & (
  | {
      // What this version sends, path params included; `up` makes the next newer schema's input from it.
      input: I;
      up: (input: z.output<I>) => z.input<NextI>;
    }
  // Leave both out when the input is the next newer schema's.
  | { input?: undefined; up?: undefined }
) &
  (
    | {
        // What this version reads; `down` makes it from the next newer schema's output.
        output: O;
        down: (output: z.output<NextO>) => z.input<O>;
      }
    // Leave both out when the output is the next newer schema's.
    | { output?: undefined; down?: undefined }
  );

// Drops every API-Version at or below `until`: this operation answers them 426. The app's client treats any 426 as
// app-wide and shows its update screen until its next successful version check.
export interface ApiRetiredSchema {
  until: number;
  retired: true;
}

export interface ApiOperationEntry {
  method: ApiMethod;
  operation: ApiOperation;
  // The operation's older schemas, newest first.
  previous?: (ApiPreviousSchema | ApiRetiredSchema)[];
}

export interface ApiVersionedEntry<I extends z.ZodType, O extends z.ZodType> extends ApiOperationEntry {
  // Declares the schema one step older than the last one declared. A retired entry is the oldest and ends the chain.
  withPrevious(retired: ApiRetiredSchema): ApiOperationEntry;
  withPrevious<PI extends z.ZodType = I, PO extends z.ZodType = O>(
    previous: ApiPreviousSchema<PI, PO, I, O>,
  ): ApiVersionedEntry<PI, PO>;
}

export const API_CONTRACT = Symbol.for("lovable.apiContract");

// The generator reads the declared operations from this property of the handlers object.
export type ApiHandlers = Partial<
  Record<ApiMethod | "OPTIONS", (ctx: { request: Request; params?: unknown }) => Promise<Response>>
> & { [API_CONTRACT]: ApiOperationEntry[] };

export class ApiRouteError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiRouteError";
    this.status = status;
  }
}

// Throw from a handler to answer with this status, e.g. `throw apiError(404, "Not found")`.
export function apiError(status: number, message: string): ApiRouteError {
  return new ApiRouteError(status, message);
}

// Drops keys whose value is undefined, so an input with optional fields can feed a Supabase update.
export function withoutUndefined<T extends Record<string, unknown>>(
  value: T,
): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };
}

type NoInput = z.ZodUndefined;
const NO_INPUT = z.undefined();

function isRetired(entry: ApiPreviousSchema | ApiRetiredSchema): entry is ApiRetiredSchema {
  return "retired" in entry;
}

// A declaration the helper could not serve stops the route from loading, where `bun run gen:api` reports it.
function checkPrevious(
  { operation, previous = [] }: ApiOperationEntry,
  older: ApiPreviousSchema | ApiRetiredSchema,
): void {
  const fail = (problem: string): never => {
    throw new Error(`${operation.name}: withPrevious ${problem}`);
  };
  if (!Number.isInteger(older.until) || older.until < 1) fail("needs until as a whole number of 1 or more");
  const newer = previous[previous.length - 1];
  if (newer && older.until >= newer.until)
    fail(`until ${older.until} must be below ${newer.until}, the entry before it`);
  if (isRetired(older)) return;
  if (!older.input !== !older.up) fail(`until ${older.until} needs input and up together`);
  if (!older.output !== !older.down) fail(`until ${older.until} needs output and down together`);
  if (!older.input && !older.output) fail(`until ${older.until} declares neither an input nor an output`);
}

function versioned<I extends z.ZodType, O extends z.ZodType>(entry: ApiOperationEntry): ApiVersionedEntry<I, O> {
  const withPrevious = (older: ApiPreviousSchema | ApiRetiredSchema): ApiOperationEntry => {
    checkPrevious(entry, older);
    const next = { ...entry, previous: [...(entry.previous ?? []), older] };
    return isRetired(older) ? next : versioned(next);
  };
  return { ...entry, withPrevious } as ApiVersionedEntry<I, O>;
}

function define(method: ApiMethod) {
  return <I extends z.ZodType = NoInput, O extends z.ZodType = z.ZodType, P extends boolean = false>(
    operation: ApiOperation<I, O, P>,
  ): ApiVersionedEntry<I, O> => versioned({ method, operation: operation as unknown as ApiOperation });
}

export const apiGet = define("GET");
export const apiPost = define("POST");
export const apiPut = define("PUT");
export const apiPatch = define("PATCH");
export const apiDelete = define("DELETE");

const ALLOWED_HEADERS = "Content-Type, Authorization, API-Version, App-Version, App-Platform, App-Env";
const MAX_BODY_BYTES = 1 << 20;

function corsHeaders(methods: string): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": methods,
    "Access-Control-Allow-Headers": ALLOWED_HEADERS,
  };
}

// A chunked body carries no Content-Length, so the header check alone would not cap it.
async function readBody(request: Request): Promise<string> {
  if (Number(request.headers.get("Content-Length")) > MAX_BODY_BYTES) throw apiError(413, "Request body too large");
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let received = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > MAX_BODY_BYTES) {
      await reader.cancel();
      throw apiError(413, "Request body too large");
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

async function readInput(request: Request, method: ApiMethod, params: unknown): Promise<unknown> {
  const fromPath = params && typeof params === "object" ? (params as Record<string, unknown>) : {};
  let fromRequest: unknown = undefined;
  if (method === "GET" || method === "DELETE") {
    const raw = new URL(request.url).searchParams.get("input");
    if (raw !== null) fromRequest = JSON.parse(raw);
  } else {
    const text = await readBody(request);
    if (text) fromRequest = JSON.parse(text);
  }
  if (Object.keys(fromPath).length === 0) return fromRequest;
  if (
    fromRequest !== undefined &&
    (typeof fromRequest !== "object" || fromRequest === null || Array.isArray(fromRequest))
  ) {
    throw apiError(400, "Input must be a JSON object");
  }
  return { ...(fromRequest as object | undefined), ...fromPath };
}

// Errors from supabase-js are plain objects with a PostgREST code; their text names tables, constraints and
// policies, so a fixed message answers and the original goes to the server log.
const SUPABASE_ERROR_ANSWERS: Record<string, { status: number; message: string }> = {
  PGRST116: { status: 404, message: "Not found" },
  "42501": { status: 403, message: "Not allowed" },
  "23505": { status: 409, message: "Already exists" },
};

function supabaseErrorAnswer(error: unknown): { status: number; message: string } | undefined {
  const code = error && typeof error === "object" ? (error as { code?: unknown }).code : undefined;
  return typeof code === "string" ? SUPABASE_ERROR_ANSWERS[code] : undefined;
}

function isNewSupabaseApiKey(value: string): boolean {
  return value.startsWith("sb_publishable_") || value.startsWith("sb_secret_");
}

function createSupabaseFetch(supabaseKey: string, getAccessToken: () => Promise<string | null>): typeof fetch {
  return async (input, init) => {
    const headers = new Headers(typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined);
    if (init?.headers) new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    // New Supabase API keys are opaque strings, not bearer JWTs.
    if (isNewSupabaseApiKey(supabaseKey) && headers.get("Authorization") === `Bearer ${supabaseKey}`) {
      headers.delete("Authorization");
    }
    const token = await getAccessToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);
    headers.set("apikey", supabaseKey);
    return fetch(input, { ...init, headers });
  };
}

function createApiDatabaseClient(getAccessToken: () => Promise<string | null>): SupabaseClient<Database> {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key)
    throw new Error("Missing SUPABASE_URL or SUPABASE_PUBLISHABLE_KEY. Connect Supabase in Lovable Cloud.");
  return createClient<Database>(url, key, {
    global: {
      fetch: createSupabaseFetch(key, getAccessToken),
    },
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
}

// A missing or unreadable API-Version counts as 1; a dotted one counts by its first part, as in the version route.
function callerApiVersion(request: Request): number {
  const core = (request.headers.get("API-Version") ?? "").split(/[+-]/)[0] ?? "";
  const match = /^(\d+)(\.\d+){0,2}$/.exec(core);
  return match ? Number(match[1]) : 1;
}

function respond(entry: ApiOperationEntry, cors: Record<string, string>) {
  const { method, operation, previous = [] } = entry;
  const currentInput = operation.input ?? NO_INPUT;
  const retired = previous.find(isRetired);
  const older = previous.filter((schema) => !isRetired(schema)) as ApiPreviousSchema[];
  // The input schema each older entry is checked against: its own, else the next newer entry's.
  const inputs: z.ZodType[] = [];
  older.forEach((previous, i) => inputs.push(previous.input ?? inputs[i - 1] ?? currentInput));
  return async ({ request, params }: { request: Request; params?: unknown }): Promise<Response> => {
    const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });
    const mismatch = (what: string, issues: unknown) => {
      console.error(`[api] ${operation.name}: ${what} does not match its schema`, issues);
      return json({ error: "Internal error" }, 500);
    };
    try {
      // Sign-in is checked before the version, so a dropped version answers 401 to a caller without one.
      const { userId, getDataAccessToken } = await authenticateApiRequest(request, operation.public);
      const version = callerApiVersion(request);
      if (retired && version <= retired.until) return json({ error: "Update required" }, 426);
      // The oldest entry that still covers the caller's version; -1 is the current schema.
      let picked = -1;
      older.forEach((previous, i) => {
        if (version <= previous.until) picked = i;
      });
      const supabase = createApiDatabaseClient(getDataAccessToken);

      let raw: unknown;
      try {
        raw = await readInput(request, method, params);
      } catch (error) {
        if (error instanceof ApiRouteError) throw error;
        return json({ error: "Input is not valid JSON" }, 400);
      }
      const inputSchema = inputs[picked] ?? currentInput;
      // An installed build keeps calling an operation after it gains optional input, sending none. An older
      // schema that takes no input keeps none.
      if (raw === undefined && inputSchema !== NO_INPUT) {
        const takesNone = inputSchema !== currentInput && inputSchema.safeParse(undefined).success;
        if (!takesNone) raw = {};
      }
      const parsedInput = inputSchema.safeParse(raw);
      if (!parsedInput.success) return json({ error: "Invalid input", issues: parsedInput.error.issues }, 400);
      let input: unknown = parsedInput.data;
      for (let i = picked; i >= 0; i--) {
        const up = older[i]?.up;
        if (!up) continue;
        const newer = (inputs[i - 1] ?? currentInput).safeParse(up(input));
        if (!newer.success)
          return mismatch(`input translated up from API-Version ${older[i]?.until}`, newer.error.issues);
        input = newer.data;
      }

      const result = await operation.handler({ input, supabase, userId: userId as string, request });
      // Stripping through the output schema keeps undeclared columns off the wire.
      const parsedOutput = operation.output.safeParse(result);
      if (!parsedOutput.success) return mismatch("output", parsedOutput.error.issues);
      let output: unknown = parsedOutput.data;
      for (let i = 0; i <= picked; i++) {
        const previous = older[i];
        if (!previous?.down) continue;
        const translated = previous.output.safeParse(previous.down(output));
        if (!translated.success)
          return mismatch(`output translated down to API-Version ${previous.until}`, translated.error.issues);
        output = translated.data;
      }
      return json(output ?? null);
    } catch (error) {
      if (error instanceof ApiAuthError) return json({ error: error.message }, 401);
      if (error instanceof ApiRouteError && error.status < 500) return json({ error: error.message }, error.status);
      const answer = supabaseErrorAnswer(error);
      if (answer) {
        console.warn(`[api] ${operation.name}: ${answer.message}`, error);
        return json({ error: answer.message }, answer.status);
      }
      console.error(`[api] ${operation.name} failed`, error);
      return json({ error: "Internal error" }, 500);
    }
  };
}

// Server handlers for one route file: CORS, sign-in check, a Supabase client scoped to the
// caller, and zod checks of input and output. A privileged step (email, a call behind a secret)
// loads the service-role client inside its handler after userId is checked, never to answer a read.
export function apiHandlers(...entries: ApiOperationEntry[]): ApiHandlers {
  const methods = entries.map((entry) => entry.method);
  const duplicate = methods.find((method, i) => methods.indexOf(method) !== i);
  if (duplicate) throw new Error(`apiHandlers: ${duplicate} is declared twice`);
  const cors = corsHeaders([...methods, "OPTIONS"].join(", "));
  const handlers: Record<string, unknown> = {
    OPTIONS: async () => new Response(null, { status: 204, headers: cors }),
  };
  for (const entry of entries) handlers[entry.method] = respond(entry, cors);
  Object.defineProperty(handlers, API_CONTRACT, { value: entries, enumerable: false });
  return handlers as ApiHandlers;
}
