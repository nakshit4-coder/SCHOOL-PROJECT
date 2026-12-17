import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { resolveApiUrl } from './firebase';

export interface SupabasePublicProviderConfig {
  enabled: boolean;
  url: string;
  publishableKey: string;
}

let cachedBrowserClient: SupabaseClient | null = null;
let cachedConfigKey = '';

// Memory-only storage adapter so Supabase Auth tokens are never persisted in localStorage
const memoryStorageMap = new Map<string, string>();
const inMemoryStorage = {
  getItem: (key: string) => memoryStorageMap.get(key) ?? null,
  setItem: (key: string, value: string) => {
    memoryStorageMap.set(key, value);
  },
  removeItem: (key: string) => {
    memoryStorageMap.delete(key);
  },
};

export async function fetchAuthProviders(): Promise<{
  firebase: boolean;
  supabase: SupabasePublicProviderConfig;
}> {
  const res = await fetch(resolveApiUrl('/api/auth/providers'));
  if (!res.ok) {
    return { firebase: true, supabase: { enabled: false, url: '', publishableKey: '' } };
  }
  return res.json();
}

export async function getSupabaseBrowserClient(): Promise<SupabaseClient | null> {
  const envUrl = (import.meta.env?.['VITE_SUPABASE_URL'] as string | undefined) || '';
  const envKey = (import.meta.env?.['VITE_SUPABASE_PUBLISHABLE_KEY'] as string | undefined) || '';

  let url = envUrl;
  let key = envKey;

  if (!url || !key) {
    const providers = await fetchAuthProviders();
    if (!providers.supabase.enabled) return null;
    url = providers.supabase.url;
    key = providers.supabase.publishableKey;
  }

  const cacheKey = `${url}:${key.slice(0, 12)}`;
  if (!cachedBrowserClient || cachedConfigKey !== cacheKey) {
    cachedBrowserClient = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storage: inMemoryStorage,
      },
    });
    cachedConfigKey = cacheKey;
  }
  return cachedBrowserClient;
}
