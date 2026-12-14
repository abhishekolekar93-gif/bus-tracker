import WebSocket from 'ws';
global.WebSocket = WebSocket;

import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';

dotenv.config();

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseServiceKey) {
  console.warn(
    '⚠️ [WARNING]: SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing in your .env file.\n' +
    'Please set these environment variables to connect to your Supabase project.'
  );
}

/**
 * Admin client with Service Role privileges.
 * Bypasses Row Level Security (RLS) for trusted server-side operations
 * like managing users, role verification, and admin CRUD.
 */
export const supabaseAdmin = createClient(supabaseUrl || 'https://placeholder.supabase.co', supabaseServiceKey || 'placeholder', {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
  realtime: {
    WebSocket,
  },
});

/**
 * Standard client for user‑scoped operations (using the Anon key).
 */
export const supabaseAnon = createClient(supabaseUrl || 'https://placeholder.supabase.co', supabaseAnonKey || 'placeholder', {
  realtime: {
    WebSocket,
  },
});
