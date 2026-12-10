import { isSupabaseConfigured } from "../supabase";
import type { DatabaseRepository } from "./repository";
import { SqliteRepository } from "./sqlite-repo";
import { SupabaseRepository } from "./supabase-repo";

let cachedSqlite: SqliteRepository | null = null;
let cachedSupabase: SupabaseRepository | null = null;

export function getRepository(): DatabaseRepository {
  if (isSupabaseConfigured()) {
    if (!cachedSupabase) cachedSupabase = new SupabaseRepository();
    return cachedSupabase;
  }
  if (!cachedSqlite) cachedSqlite = new SqliteRepository();
  return cachedSqlite;
}

export type {
  AnalyticsSummary,
  DatabaseRepository,
  LeadFilters,
  ResolvedSecrets,
  UpsertLeadInput,
  WorkspaceContext,
} from "./repository";
