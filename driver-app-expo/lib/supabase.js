import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

const supabaseUrl =
  process.env.EXPO_PUBLIC_SUPABASE_URL ||
  'https://aucvjgwcpvptsvlxotqd.supabase.co';

const supabaseAnonKey =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImF1Y3ZqZ3djcHZwdHN2bHhvdHFkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU0MzUzNDQsImV4cCI6MjExMTAxMTM0NH0.0YUvoV9PpiKXiYckcW9wEBkyaIZ33gNhX6qyXvoV3XI';

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});
