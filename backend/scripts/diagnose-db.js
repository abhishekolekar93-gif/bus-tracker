import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

const supabase = createClient(supabaseUrl, supabaseServiceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function diagnose() {
  console.log('🔍 Checking Supabase project tables...\n');

  // Check 1: profiles
  const { data: profData, error: profErr } = await supabase.from('profiles').select('*').limit(1);
  if (profErr) {
    console.log('❌ Table "profiles": NOT FOUND or error:', profErr.message);
  } else {
    console.log('✅ Table "profiles": EXISTS (Rows readable)');
  }

  // Check 2: buses
  const { data: busData, error: busErr } = await supabase.from('buses').select('*').limit(1);
  if (busErr) {
    console.log('❌ Table "buses": NOT FOUND or error:', busErr.message);
  } else {
    console.log('✅ Table "buses": EXISTS (Rows readable)');
  }

  // Check 3: routes
  const { data: routeData, error: routeErr } = await supabase.from('routes').select('*').limit(1);
  if (routeErr) {
    console.log('❌ Table "routes": NOT FOUND or error:', routeErr.message);
  } else {
    console.log('✅ Table "routes": EXISTS (Rows readable)');
  }

  // Check 4: List users
  const { data: usersData, error: userErr } = await supabase.auth.admin.listUsers();
  if (userErr) {
    console.log('❌ Auth users API error:', userErr.message);
  } else {
    console.log(`✅ Auth users accessible: Found ${usersData.users.length} existing user(s)`);
    usersData.users.forEach((u) => console.log(`   - ${u.email} (ID: ${u.id})`));
  }

  console.log('\n---------------------------------------------');
  if (profErr || busErr || routeErr) {
    console.log('⚠️ DIAGNOSIS: The database schema has not been executed yet in your Supabase project.');
    console.log('   You must run database/schema.sql in Supabase SQL Editor first!');
  } else {
    console.log('⚠️ DIAGNOSIS: Tables exist, but the "handle_new_user" trigger on auth.users is causing "Database error creating new user".');
    console.log('   Run the Trigger Fix SQL in your Supabase SQL Editor!');
  }
  console.log('---------------------------------------------\n');
}

diagnose().catch(console.error);

