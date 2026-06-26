export const config = {
  supabaseUrl: import.meta.env.VITE_SUPABASE_URL || "",
  supabaseKey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || "",
  functionsUrl: import.meta.env.VITE_SUPABASE_FUNCTIONS_URL || "",
  appUrl: import.meta.env.VITE_APP_URL || window.location.origin,
  localMediaUrl: import.meta.env.VITE_CTZ_LOCAL_MEDIA_URL || "http://127.0.0.1:4175",
};

export const isSupabaseConfigured = Boolean(
  config.supabaseUrl &&
  config.supabaseKey &&
  !config.supabaseUrl.includes("YOUR_PROJECT")
);

export const isLocalSupabase = /^https?:\/\/(127\.0\.0\.1|localhost):54321\b/.test(config.supabaseUrl);
