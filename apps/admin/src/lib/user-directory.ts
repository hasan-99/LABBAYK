import type { Database } from '@labbayk/shared/database.types'
import { supabase } from './supabase'

export type DirectoryUser = Database['public']['Functions']['admin_list_users']['Returns'][number]
export type AccountName = { display_name: string; email: string }
export type UserCounts = { total: number; pendingDrivers: number; suspended: number }

// Error codes for a function or column the database does not have yet (migration not applied).
const MISSING_CODES = new Set(['PGRST202', 'PGRST204', 'PGRST205', '42883', '42703', '42P01'])
export const isMissing = (error: { code?: string } | null) => !!error && MISSING_CODES.has(error.code ?? '')

let lookupFunctions: 'present' | 'missing' | null = null

/** True once the database answered that the paged user functions are missing (old database). */
export const pagedDirectoryMissing = () => lookupFunctions === 'missing'

/**
 * Name and email for the given account ids only. Before the admin_user_lookup migration this falls back
 * to admin_list_users (the newest 500 accounts). Returns null when the request failed.
 */
export async function lookUpAccounts(ids: string[]): Promise<Map<string, AccountName> | null> {
  const unique = [...new Set(ids)]
  const found = new Map<string, AccountName>()
  if (!supabase || !unique.length) return found
  if (lookupFunctions !== 'missing') {
    const chunks: string[][] = []
    for (let index = 0; index < unique.length; index += 500) chunks.push(unique.slice(index, index + 500))
    const results = await Promise.all(chunks.map((chunk) => supabase!.rpc('admin_user_names', { p_ids: chunk })))
    const failure = results.find((result) => result.error)?.error ?? null
    if (!failure) {
      lookupFunctions = 'present'
      for (const result of results) for (const row of result.data ?? []) found.set(row.user_id, { display_name: row.display_name, email: row.email })
      return found
    }
    if (!isMissing(failure)) return null
    lookupFunctions = 'missing'
  }
  const { data, error } = await supabase.rpc('admin_list_users')
  if (error) return null
  for (const row of data ?? []) found.set(row.user_id, { display_name: row.display_name, email: row.email })
  return found
}

export type DirectoryPage = { rows: DirectoryUser[]; hasMore: boolean; paged: boolean }

/**
 * One page of the user directory, newest first, searched on the server. `after` is the last row of the
 * previous page. On an old database the whole (500 newest) directory comes back once with paged: false,
 * and the page filters it locally as before.
 */
export async function searchDirectory(query: string, after: DirectoryUser | null, pageSize = 50): Promise<DirectoryPage | null> {
  if (!supabase) return null
  if (lookupFunctions !== 'missing') {
    const { data, error } = await supabase.rpc('admin_search_users', {
      p_query: query.trim() || null,
      p_before_created_at: after?.created_at ?? null,
      p_before_id: after?.user_id ?? null,
      p_limit: pageSize + 1,
    })
    if (!error) {
      lookupFunctions = 'present'
      const rows = data ?? []
      return { rows: rows.slice(0, pageSize), hasMore: rows.length > pageSize, paged: true }
    }
    if (!isMissing(error)) return null
    lookupFunctions = 'missing'
  }
  const { data, error } = await supabase.rpc('admin_list_users')
  if (error) return null
  return { rows: data ?? [], hasMore: false, paged: false }
}

/** Headline numbers for the users page; null on an old database or when the request failed. */
export async function loadUserCounts(): Promise<UserCounts | null> {
  if (!supabase || lookupFunctions === 'missing') return null
  const { data, error } = await supabase.rpc('admin_user_counts')
  const row = data?.[0]
  if (error || !row) return null
  return { total: Number(row.total_users), pendingDrivers: Number(row.pending_drivers), suspended: Number(row.suspended_users) }
}
