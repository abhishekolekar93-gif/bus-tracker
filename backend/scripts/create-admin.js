import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseServiceKey) {
  console.error('❌ Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in backend/.env');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseServiceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function createAdmin() {
  const email = process.argv[2] || 'admin@college.edu.in';
  const password = process.argv[3] || 'admin123';
  const fullName = process.argv[4] || 'Transit Administrator';

  console.log(`\n⏳ Setting up admin user: ${email}...`);

  // Step 1: Pre-check if tables exist
  const { error: checkErr } = await supabase.from('profiles').select('id').limit(1);
  if (checkErr && (checkErr.message.includes('relation') || checkErr.code === '42P01')) {
    console.log('\n❌ DATABASE SCHEMA NOT FOUND:');
    console.log('   The "profiles" table does not exist in your Supabase project yet.');
    console.log('   👉 Please copy and run "database/schema.sql" in your Supabase SQL Editor first!\n');
    process.exit(1);
  }

  let userId = null;

  // Step 2: Check if user already exists
  const { data: usersData, error: listErr } = await supabase.auth.admin.listUsers();
  if (!listErr && usersData?.users) {
    const existing = usersData.users.find((u) => u.email === email);
    if (existing) {
      userId = existing.id;
      console.log(`ℹ️ User ${email} already exists in Auth. Updating password and role...`);
      const { error: updateErr } = await supabase.auth.admin.updateUserById(userId, {
        password,
        email_confirm: true,
      });
      if (updateErr) console.warn('Warning updating auth user:', updateErr.message);
    }
  }

  // Step 3: If not existing, create user
  if (!userId) {
    const { data: newUser, error: createErr } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });

    if (createErr) {
      console.log(`\n❌ Error creating user: ${createErr.message}`);
      if (createErr.message.includes('Database error')) {
        console.log('\n💡 CAUSE OF "Database error creating new user":');
        console.log('   Your Supabase database trigger "handle_new_user" encountered an error.');
        console.log('   👉 To fix this, run the quick SQL snippet provided in the chat into your Supabase SQL Editor!\n');
      }
      process.exit(1);
    }
    userId = newUser.user.id;
    console.log(`✅ Created auth user account with ID: ${userId}`);
  }

  // Step 4: Ensure profile table has role = 'admin'
  const { error: profileErr } = await supabase
    .from('profiles')
    .upsert({
      id: userId,
      email,
      full_name: fullName,
      role: 'admin',
      updated_at: new Date().toISOString(),
    });

  if (profileErr) {
    console.warn(`Warning on profile update: ${profileErr.message}`);
  } else {
    console.log(`✅ Profile successfully verified with role: 'admin'`);
  }

  console.log('\n=============================================');
  console.log('🎉 SUCCESS! You can now log in:');
  console.log(`   Email:    ${email}`);
  console.log(`   Password: ${password}`);
  console.log('=============================================\n');
}

createAdmin().catch((err) => {
  console.error('❌ Failed:', err.message);
  process.exit(1);
});
