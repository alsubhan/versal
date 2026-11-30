import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '0.0.0.0']);

function isLoopbackHost(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname) || hostname.endsWith('.localhost');
}

// A Supabase URL on localhost only works in a browser running on the server itself.
// When the app is opened from anywhere else (a public domain, a tunnel, a LAN IP),
// use the app's own origin instead: the app's nginx forwards /auth/v1, /rest/v1,
// /storage/v1 and /realtime/v1 to Supabase.
export function resolveBrowserSupabaseUrl(configuredUrl: string, pageOrigin: string = window.location.origin): string {
  try {
    const configured = new URL(configuredUrl);
    const page = new URL(pageOrigin);
    if (isLoopbackHost(configured.hostname) && !isLoopbackHost(page.hostname)) {
      return page.origin;
    }
  } catch {
    // Not a valid URL: leave it as it is
  }
  return configuredUrl;
}

let supabaseClient: ReturnType<typeof createClient<Database>> | null = null;
let configSource: 'backend' | 'fallback' | null = null;
let clientPromise: Promise<any> | null = null;

export async function getSupabaseClient() {
  if (supabaseClient) {
    console.log(`🔗 Using cached Supabase client (source: ${configSource})`);
    return supabaseClient;
  }

  // If client is already being initialized, wait for that instead of starting a new one
  if (clientPromise) {
    console.log('⏳ Waiting for existing client initialization...');
    return await clientPromise;
  }

  // Create and store the promise
  clientPromise = (async () => {
    try {
      console.log('🔄 Attempting to fetch Supabase configuration from backend...');
      
      // Fetch configuration from backend
      const response = await fetch('/api/config/supabase');
      console.log('📡 Backend response status:', response.status);
      console.log('📡 Backend response headers:', Object.fromEntries(response.headers.entries()));
      
      if (!response.ok) {
        throw new Error(`Backend responded with status: ${response.status}`);
      }
      
      const config = await response.json();
      console.log('📦 Raw config response:', config);
      
      // Validate the response structure
      if (!config.url || !config.publishable_key) {
        throw new Error('Invalid config structure: missing url or publishable_key');
      }
      
      const supabaseUrl = resolveBrowserSupabaseUrl(config.url);
      console.log('✅ Successfully fetched Supabase configuration from backend:', {
        url: config.url,
        browserUrl: supabaseUrl,
        publishable_key: config.publishable_key.substring(0, 20) + '...'
      });
      
      // Create Supabase client with fetched configuration
      supabaseClient = createClient<Database>(supabaseUrl, config.publishable_key, {
        auth: {
          storage: localStorage,
          persistSession: true,
          autoRefreshToken: true,
        }
      });
      
      configSource = 'backend';
      console.log('🎯 Supabase client created using BACKEND configuration');
      
      // Store the source in localStorage for debugging
      localStorage.setItem('supabase_config_source', 'backend');
      
      return supabaseClient;
    } catch (error) {
      console.error('❌ Failed to fetch Supabase configuration from backend:', error);
      console.log('🔄 Falling back to hardcoded configuration...');
      
      // Use fallback configuration
      const fallbackClient = getFallbackSupabaseClient();
      supabaseClient = fallbackClient;
      configSource = 'fallback';
      
      console.log('🎯 Supabase client created using FALLBACK configuration');
      
      // Store the source in localStorage for debugging
      localStorage.setItem('supabase_config_source', 'fallback');
      
      return fallbackClient;
    } finally {
      // Clear the promise when done
      clientPromise = null;
    }
  })();

  return await clientPromise;
}

// Fallback configuration (for development or if backend is not available)
const FALLBACK_CONFIG = {
  url: "https://versaldb.tolor.com:9000",
  publishable_key: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZlcnNhbGRiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3MDQxNTM2MDAsImV4cCI6MjAyMDkxNTIwMH0.X-X" // This needs to be the actual anon key from .env
};

export function getFallbackSupabaseClient() {
  console.log('🔄 Creating Supabase client with FALLBACK configuration');
  return createClient<Database>(FALLBACK_CONFIG.url, FALLBACK_CONFIG.publishable_key, {
    auth: {
      storage: localStorage,
      persistSession: true,
      autoRefreshToken: true,
    }
  });
}

// Utility function to check which configuration is being used
export function getConfigSource(): 'backend' | 'fallback' | null {
  return configSource;
}

// Utility function to get configuration info for debugging
export function getConfigInfo() {
  const source = localStorage.getItem('supabase_config_source') || 'unknown';
  return {
    source,
    currentConfigSource: configSource,
    hasClient: !!supabaseClient
  };
} 