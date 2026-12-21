// lovable-skill: expo-backend-api@14. Generated from src/routes/api/public/ by `bun run gen:api`; do not edit.
import { api, setTokenProvider } from "./lovable-api";
import { getAccessToken } from "./api-auth";

export { ApiError } from "./lovable-api";

setTokenProvider(getAccessToken);

// An enum value in a response that this build was not generated with reaches screens as this literal.
export const UNKNOWN_ENUM_VALUE = "__unknown__";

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

export interface GetAccountOutput {
  email: string;
  status: "pending" | "approved" | "rejected" | "disabled" | "__unknown__";
  role: "admin" | "user" | "__unknown__";
}
export function getAccount(): Promise<GetAccountOutput> {
  return api.get<GetAccountOutput>(`/api/public/account`).then((data) => _knownEnums(data, {"props":{"status":{"enum":["pending","approved","rejected","disabled"]},"role":{"enum":["admin","user"]}}}) as GetAccountOutput);
}

export interface GetBalanceInput {
  savedOnly?: boolean;
}
export interface GetBalanceOutput {
  today: string;
  days: {
    date: string;
    isForecast: boolean;
    provisional: boolean;
    temperatureC: number | null;
    demandMcm: number | null;
    supplyMcm: number | null;
    hungaryMcm: number | null;
    bulgariaMcm: number | null;
    domesticMcm: number | null;
    balanceMcm: number | null;
  }[];
  warnings: string[];
}
export function getBalance(input: GetBalanceInput = {}): Promise<GetBalanceOutput> {
  return api.get<GetBalanceOutput>(`/api/public/balance` + "?input=" + encodeURIComponent(JSON.stringify(input)));
}

export interface ListNominationsInput {
  from: string;
  to: string;
}
export interface ListNominationsOutput {
  nominations: {
    gasDay: string;
    nominatedMwh: number;
    updatedAt: string;
    updatedByEmail: string;
  }[];
}
export function listNominations(input: ListNominationsInput): Promise<ListNominationsOutput> {
  return api.get<ListNominationsOutput>(`/api/public/nominations` + "?input=" + encodeURIComponent(JSON.stringify(input)));
}

export interface RemoveNominationInput {
  gasDay: string;
}
export interface RemoveNominationOutput {
  gasDay: string;
}
export function removeNomination(input: RemoveNominationInput): Promise<RemoveNominationOutput> {
  return api.delete<RemoveNominationOutput>(`/api/public/nominations` + "?input=" + encodeURIComponent(JSON.stringify(input)));
}

export interface SaveNominationInput {
  gasDay: string;
  nominatedMwh: number;
}
export interface SaveNominationOutput {
  gasDay: string;
  nominatedMwh: number;
  updatedAt: string;
  updatedByEmail: string;
}
export function saveNomination(input: SaveNominationInput): Promise<SaveNominationOutput> {
  return api.put<SaveNominationOutput>(`/api/public/nominations`, input);
}
