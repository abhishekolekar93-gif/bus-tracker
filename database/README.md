# Phase 1: Database Setup Guide (Supabase PostgreSQL)

This document guides you through setting up the database and authentication for the **College Bus Live Location Tracking System**.

---

## Step 1: Create a Free Supabase Project

1. Go to [https://supabase.com](https://supabase.com) and log in or create a free account.
2. Click **"New Project"**.
3. Fill in the project details:
   - **Name**: `college-bus-tracker` (or your preferred name)
   - **Database Password**: Choose a strong password and save it securely.
   - **Region**: Select the region closest to you (e.g., *South Asia (Mumbai)* or nearest).
4. Click **"Create new project"** and wait about 1-2 minutes for Supabase to provision the database.

---

## Step 2: Run the Database Schema

1. In your Supabase Dashboard, look at the left sidebar and click on **SQL Editor** (icon with `>_`).
2. Click **"New Query"**.
3. Open the file `database/schema.sql` located in this project:
   - Copy the entire SQL content from [`database/schema.sql`](./schema.sql).
4. Paste it into the Supabase SQL Editor text box.
5. Click **"Run"** (or press `Ctrl + Enter`).
6. You should see `Success. No rows returned`.

---

## Step 3: Run the Sample Seed Data (Optional but Recommended)

1. Open a new query in the **SQL Editor**.
2. Copy and paste the contents of [`database/seed.sql`](./seed.sql).
3. Click **"Run"**.
   - This seeds 3 buses, 1 sample college route, and 5 ordered bus stops with latitude/longitude coordinates.

---

## Step 4: Save Your Supabase Credentials

You will need these keys for both our backend API, web admin dashboard, and mobile app:

1. In Supabase, click the **Settings** icon (gear icon in left sidebar) -> **API** (or **Project Settings** -> **Data API**).
2. Note down:
   - **Project URL** (e.g., `https://xyzcompany.supabase.co`)
   - **anon / public key** (Client-side key used in Mobile App and React Admin)
   - **service_role key** (Secret backend key used ONLY in the Node.js Express server)

