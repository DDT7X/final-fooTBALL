import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useAuth } from './auth';
import { isMissingTableError } from './following';
import { getSupabaseClient } from './supabase';

export type PredictionPick = 'home' | 'draw' | 'away';

export interface UserPrediction {
  matchId: string;
  pick: PredictionPick;
  homeName?: string;
  awayName?: string;
  updatedAt: string;
}

interface PredictionsValue {
  predictions: Record<string, UserPrediction>;
  getPick: (matchId: string) => PredictionPick | null;
  setPick: (matchId: string, pick: PredictionPick, homeName?: string, awayName?: string) => void;
  loading: boolean;
  cloudSynced: boolean;
}

const PredictionsContext = createContext<PredictionsValue | null>(null);
const TABLE_NAME = 'user_match_predictions';

function storageKey(userId: string): string {
  return `fulltime:predictions:user:${userId}`;
}

function readLocal(userId: string): Record<string, UserPrediction> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, UserPrediction>) : {};
  } catch {
    return {};
  }
}

function writeLocal(userId: string, map: Record<string, UserPrediction>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey(userId), JSON.stringify(map));
  } catch {
    /* ignore */
  }
}

export function PredictionsProvider({ children }: { children: ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const [predictions, setPredictions] = useState<Record<string, UserPrediction>>({});
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null);
  const [cloudUnavailable, setCloudUnavailable] = useState(false);

  const userId = user?.id ?? null;

  useEffect(() => {
    if (authLoading) return;
    if (!userId) {
      setPredictions({});
      setLoadedUserId(null);
      setCloudUnavailable(false);
      return;
    }

    const activeUserId = userId;
    let active = true;
    setPredictions({});
    setLoadedUserId(null);
    setCloudUnavailable(false);

    async function loadFromCloud() {
      const supabase = await getSupabaseClient();
      const localMap = readLocal(activeUserId);

      if (!active || !supabase) {
        if (active) {
          setCloudUnavailable(true);
          setPredictions(localMap);
          setLoadedUserId(activeUserId);
        }
        return;
      }

      const { data, error } = await supabase
        .from(TABLE_NAME)
        .select('match_id, pick, home_name, away_name, updated_at')
        .eq('user_id', activeUserId);

      if (!active) return;

      if (error) {
        if (isMissingTableError(error)) {
          setCloudUnavailable(true);
          setPredictions(localMap);
        }
        setLoadedUserId(activeUserId);
        return;
      }

      const map: Record<string, UserPrediction> = {};
      for (const row of data ?? []) {
        const pick = row.pick === 'home' || row.pick === 'draw' || row.pick === 'away' ? row.pick : null;
        if (!pick || typeof row.match_id !== 'string') continue;
        map[row.match_id] = {
          matchId: row.match_id,
          pick,
          homeName: typeof row.home_name === 'string' ? row.home_name : undefined,
          awayName: typeof row.away_name === 'string' ? row.away_name : undefined,
          updatedAt: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
        };
      }
      setPredictions(map);
      setLoadedUserId(activeUserId);
    }

    void loadFromCloud();
    return () => {
      active = false;
    };
  }, [authLoading, userId]);

  const setPick = useCallback(
    (matchId: string, pick: PredictionPick, homeName?: string, awayName?: string) => {
      if (!userId || loadedUserId !== userId) return;
      const activeUserId = userId;
      const entry: UserPrediction = {
        matchId,
        pick,
        homeName,
        awayName,
        updatedAt: new Date().toISOString(),
      };
      const next = { ...predictions, [matchId]: entry };
      setPredictions(next);

      if (cloudUnavailable) {
        writeLocal(activeUserId, next);
        return;
      }

      void (async () => {
        const supabase = await getSupabaseClient();
        if (!supabase) {
          setCloudUnavailable(true);
          writeLocal(activeUserId, next);
          return;
        }
        const { error } = await supabase.from(TABLE_NAME).upsert(
          {
            user_id: activeUserId,
            match_id: matchId,
            pick,
            home_name: homeName ?? null,
            away_name: awayName ?? null,
            updated_at: entry.updatedAt,
          },
          { onConflict: 'user_id,match_id' },
        );
        if (error && isMissingTableError(error)) {
          setCloudUnavailable(true);
          writeLocal(activeUserId, next);
        }
      })();
    },
    [predictions, userId, loadedUserId, cloudUnavailable],
  );

  const loading = authLoading || (userId !== null && loadedUserId !== userId);

  const value = useMemo<PredictionsValue>(
    () => ({
      predictions,
      getPick: (matchId: string) => (userId && loadedUserId === userId ? (predictions[matchId]?.pick ?? null) : null),
      setPick,
      loading,
      cloudSynced: !cloudUnavailable,
    }),
    [predictions, setPick, userId, loadedUserId, loading, cloudUnavailable],
  );

  return <PredictionsContext.Provider value={value}>{children}</PredictionsContext.Provider>;
}

export function usePredictions(): PredictionsValue {
  const ctx = useContext(PredictionsContext);
  if (!ctx) throw new Error('usePredictions must be used inside PredictionsProvider');
  return ctx;
}
