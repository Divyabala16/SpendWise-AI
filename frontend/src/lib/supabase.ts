import { createClient, Session, SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();

export const isSupabaseClientConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    !supabaseUrl.includes('your-project-ref') &&
    !supabaseAnonKey.includes('your-supabase') &&
    !supabaseAnonKey.startsWith('sb_secret_')
);

export const supabase: SupabaseClient | null = isSupabaseClientConfigured
  ? createClient(supabaseUrl!, supabaseAnonKey!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export function isValidJwtStructure(token?: string | null): token is string {
  if (!token) return false;
  const trimmed = token.trim();
  if (!trimmed || trimmed.startsWith('sb_')) return false;
  const parts = trimmed.split('.');
  return parts.length === 3 && parts.every((p) => p.length > 0);
}

function isSessionExpiringSoon(session: Session | null): boolean {
  if (!session?.expires_at) return false;
  const nowSeconds = Math.floor(Date.now() / 1000);
  return session.expires_at - nowSeconds <= 30;
}

export async function refreshAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.auth.refreshSession();
  if (error || !isValidJwtStructure(data.session?.access_token)) {
    return null;
  }
  return data.session!.access_token;
}

export async function getValidAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    return null;
  }
  const session = data.session;
  if (!session || !isValidJwtStructure(session.access_token)) {
    return null;
  }
  if (isSessionExpiringSoon(session)) {
    return await refreshAccessToken();
  }
  return session.access_token;
}
