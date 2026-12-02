import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useAuth } from './auth';
import { getSupabaseClient } from './supabase';

const LEGACY_GUEST_STORAGE_KEY = 'fulltime:following';
const USER_STORAGE_PREFIX = 'fulltime:following:user:';
const TABLE_NAME = 'user_followed_teams';

export interface FollowingValue {
  following: number[];
  isFollowing: (teamId: number) => boolean;
  toggle: (teamId: number) => void;
  loading: boolean;
  syncing: boolean;
  syncError: string | null;
  cloudSynced: boolean;
}

const FollowingContext = createContext<FollowingValue | null>(null);

export function userStorageKey(userId: string): string {
  return `${USER_STORAGE_PREFIX}${userId}`;
}

export function isMissingTableError(error: { code?: string; message?: string }): boolean {
  return (
    error.code === 'PGRST205' ||
    error.code === '42P01' ||
    Boolean(error.message && /could not find the table|relation .* does not exist/i.test(error.message))
  );
}

function readStored(key: string): number[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((value): value is number => typeof value === 'number') : [];
  } catch {
    return [];
  }
}

function writeStored(key: string, ids: number[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(ids));
  } catch {
    /* storage can be unavailable in private mode */
  }
}

function clearStored(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

/**
 * Loads followed team IDs from Supabase strictly for `userId`.
 * Exported for unit testing per-account isolation.
 */
export async function fetchFollowedTeamsForUser(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ ids: number[]; error: string | null; missingTable: boolean }> {
  const { data, error } = await supabase
    .from(TABLE_NAME)
    .select('team_id')
    .eq('user_id', userId);

  if (error) {
    return {
      ids: [],
      error: error.message,
      missingTable: isMissingTableError(error),
    };
  }

  const ids = (data ?? [])
    .map((row) => (typeof row.team_id === 'number' ? row.team_id : Number(row.team_id)))
    .filter((id) => Number.isFinite(id));

  return {
    ids: Array.from(new Set(ids)),
    error: null,
    missingTable: false,
  };
}

/**
 * Inserts or deletes a favourite team row in Supabase strictly scoped to `userId`.
 * Exported for unit testing.
 */
export async function persistTeamFollowForUser(
  supabase: SupabaseClient,
  userId: string,
  teamId: number,
  shouldFollow: boolean,
): Promise<{ error: string | null; missingTable: boolean }> {
  const { error } = shouldFollow
    ? await supabase
        .from(TABLE_NAME)
        .upsert({ user_id: userId, team_id: teamId }, { onConflict: 'user_id,team_id' })
    : await supabase
        .from(TABLE_NAME)
        .delete()
        .eq('user_id', userId)
        .eq('team_id', teamId);

  if (error) {
    return { error: error.message, missingTable: isMissingTableError(error) };
  }
  return { error: null, missingTable: false };
}

export function FollowingProvider({ children }: { children: ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const [following, setFollowing] = useState<number[]>([]);
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [cloudUnavailable, setCloudUnavailable] = useState(false);

  const userId = user?.id ?? null;

  // Ensure any legacy shared guest storage key is removed so accounts never inherit old guest data.
  useEffect(() => {
    clearStored(LEGACY_GUEST_STORAGE_KEY);
  }, []);

  // Persist user-scoped local fallback only if Supabase table isn't created yet.
  useEffect(() => {
    if (authLoading || !userId) return;
    if (cloudUnavailable && loadedUserId === userId) {
      writeStored(userStorageKey(userId), following);
    }
  }, [authLoading, userId, cloudUnavailable, loadedUserId, following]);

  // Load followed teams strictly scoped to the active authenticated user.
  useEffect(() => {
    if (authLoading) return;

    if (!userId) {
      setFollowing([]);
      setLoadedUserId(null);
      setCloudUnavailable(false);
      setSyncError(null);
      setSyncing(false);
      return;
    }

    const activeUserId = userId;
    let active = true;

    // Immediately wipe any previous account's teams from state before loading the active user's teams.
    setFollowing([]);
    setLoadedUserId(null);
    setSyncing(true);
    setSyncError(null);
    setCloudUnavailable(false);

    async function syncFromCloud() {
      const supabase = await getSupabaseClient();
      const userFallbackIds = readStored(userStorageKey(activeUserId));

      if (!active || !supabase) {
        if (active) {
          setCloudUnavailable(true);
          setFollowing(userFallbackIds);
          setLoadedUserId(activeUserId);
          setSyncing(false);
        }
        return;
      }

      // If this specific user had offline/fallback picks before schema.sql was applied, sync only their own key.
      if (userFallbackIds.length > 0) {
        const rows = userFallbackIds.map((teamId) => ({ user_id: activeUserId, team_id: teamId }));
        const { error: mergeError } = await supabase
          .from(TABLE_NAME)
          .upsert(rows, { onConflict: 'user_id,team_id', ignoreDuplicates: true });
        if (!active) return;

        if (mergeError) {
          if (isMissingTableError(mergeError)) {
            setCloudUnavailable(true);
            setFollowing(userFallbackIds);
          }
          setLoadedUserId(activeUserId);
          setSyncError(mergeError.message);
          setSyncing(false);
          return;
        }
        clearStored(userStorageKey(activeUserId));
      }

      const result = await fetchFollowedTeamsForUser(supabase, activeUserId);
      if (!active) return;

      if (result.error) {
        if (result.missingTable) {
          setCloudUnavailable(true);
          setFollowing(userFallbackIds);
        }
        setLoadedUserId(activeUserId);
        setSyncError(result.error);
        setSyncing(false);
        return;
      }

      setFollowing(result.ids);
      setLoadedUserId(activeUserId);
      setSyncing(false);
    }

    void syncFromCloud();

    return () => {
      active = false;
    };
  }, [authLoading, userId]);

  const toggle = useCallback(
    (teamId: number) => {
      if (!userId || loadedUserId !== userId) return;

      const activeUserId = userId;
      const wasFollowing = following.includes(teamId);
      const shouldFollow = !wasFollowing;
      const next = wasFollowing ? following.filter((id) => id !== teamId) : [...following, teamId];

      setFollowing(next);
      setSyncError(null);

      if (cloudUnavailable) {
        writeStored(userStorageKey(activeUserId), next);
        return;
      }

      void (async () => {
        const supabase = await getSupabaseClient();
        if (!supabase) {
          setCloudUnavailable(true);
          writeStored(userStorageKey(activeUserId), next);
          return;
        }

        const result = await persistTeamFollowForUser(supabase, activeUserId, teamId, shouldFollow);
        if (result.error) {
          setSyncError(result.error);
          if (result.missingTable) {
            setCloudUnavailable(true);
            writeStored(userStorageKey(activeUserId), next);
            return;
          }
          // Revert optimistic update on unexpected DB failure
          setFollowing((current) => {
            if (wasFollowing) {
              return current.includes(teamId) ? current : [...current, teamId];
            }
            return current.filter((id) => id !== teamId);
          });
        }
      })();
    },
    [following, userId, loadedUserId, cloudUnavailable],
  );

  const loading = authLoading || (userId !== null && loadedUserId !== userId);

  const value = useMemo<FollowingValue>(
    () => ({
      following,
      toggle,
      isFollowing: (teamId: number) => userId !== null && loadedUserId === userId && following.includes(teamId),
      loading,
      syncing,
      syncError,
      cloudSynced: !cloudUnavailable && !syncError,
    }),
    [following, toggle, userId, loadedUserId, loading, syncing, syncError, cloudUnavailable],
  );

  return <FollowingContext.Provider value={value}>{children}</FollowingContext.Provider>;
}

export function useFollowing(): FollowingValue {
  const context = useContext(FollowingContext);
  if (!context) throw new Error('useFollowing must be used inside FollowingProvider');
  return context;
}
