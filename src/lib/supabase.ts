import type { SupabaseClient } from '@supabase/supabase-js';
import { api } from './api';

let client: SupabaseClient | null = null;
let initPromise: Promise<SupabaseClient | null> | null = null;

function readBuildEnv(): { url: string; anonKey: string } | null {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (typeof url === 'string' && url.trim() && typeof anonKey === 'string' && anonKey.trim()) {
    return { url: url.trim(), anonKey: anonKey.trim() };
  }
  return null;
}

async function buildClient(url: string, anonKey: string): Promise<SupabaseClient> {
  const { createClient } = await import('@supabase/supabase-js');
  return createClient(url, anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
}

/**
 * Returns the cached Supabase client, lazily loading `@supabase/supabase-js` on demand.
 * Uses build-time Vite env vars if set, otherwise reads public runtime configuration from `/api/config`.
 */
export async function getSupabaseClient(): Promise<SupabaseClient | null> {
  if (client) return client;

  if (!initPromise) {
    initPromise = (async () => {
      const buildEnv = readBuildEnv();
      if (buildEnv) {
        client = await buildClient(buildEnv.url, buildEnv.anonKey);
        return client;
      }

      try {
        const config = await api.config();
        if (config.supabaseUrl && config.supabaseAnonKey) {
          client = await buildClient(config.supabaseUrl, config.supabaseAnonKey);
        }
      } catch {
        return null;
      }
      return client;
    })();
  }

  return initPromise;
}
