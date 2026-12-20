# CampusBus — College Bus Live Location Tracking System

A full-stack, real-time college bus tracking platform consisting of a **Next.js Admin Portal**, **Node.js + Express Backend**, **Supabase PostgreSQL + Auth**, and cross-platform **React Native (Expo)** mobile apps for **Students** and **Drivers** (Android & iOS).

---

## Architecture

```text
bus-tracker/
├── admin-web/          # Next.js 14 Admin Portal (fleet, routes, stops, drivers, students, live map)
├── backend/            # Node.js + Express REST API (RBAC, Supabase Admin, Places search, geofencing)
├── student-app-expo/   # React Native + Expo Student App (Android & iOS)
├── driver-app-expo/    # React Native + Expo Driver App (Android & iOS live GPS broadcaster)
└── database/           # PostgreSQL schema, seed data, and SQL migrations
```

---

## Key Features

- **Live Fleet Tracking:** Drivers stream real-time GPS coordinates (`expo-location`) while a trip is active; students and admins view live locations, speed, and road/Haversine ETAs.
- **60 km Operating Area & Per-Stop Geofences:**
  - Operating area centered on **Chikodi, Karnataka** (~60 km radius) for place search and route coverage.
  - Individual bus stop geofence radius (default `150 m`, configurable `20–5000 m`) with Haversine arrival/departure detection.
  - Supports **Google Places API** (when `GOOGLE_MAPS_API_KEY` is configured) with strict OpenStreetMap/Photon fallback and Google Maps URL/coordinate paste.
- **College-Only Student Access:**
  - Admins register & approve students in `/students` (with USN, full name, official college email, password, and status), automatically creating and linking their Supabase Auth account.
  - Enforces `ALLOWED_COLLEGE_DOMAIN` and `approved` status on login (`/api/auth/verify-student`) and every protected API call.
- **Cross-Platform Mobile Apps:** Shared React Native + Expo codebases for **Android** (APK / AAB) and **iOS** (Expo Go / TestFlight).

---

## 1. Database Setup (Supabase)

Run the SQL scripts in **Supabase Dashboard → SQL Editor** in order:

1. `database/schema.sql` — Core tables (`profiles`, `buses`, `drivers`, `routes`, `bus_stops`, `bus_assignments`, `trips`, `bus_locations`, `location_history`), enums, triggers, and RLS policies.
2. `database/migrations/002_students_table.sql` — `public.students` table, normalization trigger, RLS policies, and role grants.
3. `database/migrations/003_stop_geofence_radius.sql` — Adds `geofence_radius_meters` (default `150`) to `public.bus_stops`.

---

## 2. Environment Variables

### `backend/.env`
```env
PORT=5000
SUPABASE_URL=https://<your-project>.supabase.co
SUPABASE_ANON_KEY=<your-anon-key>
SUPABASE_SERVICE_ROLE_KEY=<your-service-role-key>
ALLOWED_COLLEGE_DOMAIN=klecet.edu.in
# Optional: enables Google Places API search for bus stops
GOOGLE_MAPS_API_KEY=<your-google-maps-api-key>
```

### `admin-web/.env`
```env
NEXT_PUBLIC_API_BASE_URL=http://localhost:5000/api
NEXT_PUBLIC_SUPABASE_URL=https://<your-project>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<your-anon-key>
NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=
```

### `student-app-expo/.env` & `driver-app-expo/.env`
```env
EXPO_PUBLIC_API_BASE_URL=https://<your-backend-domain>/api
EXPO_PUBLIC_SUPABASE_URL=https://<your-project>.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=<your-anon-key>
```

---

## 3. Local Development

### Backend API
```bash
cd backend
npm install
npm run dev
# Health check: http://localhost:5000/api/health
```

### Admin Portal
```bash
cd admin-web
npm install
npm run dev
# Open http://localhost:3000
```

### Mobile Apps (Expo Go)
```bash
# Student App
cd student-app-expo
npm install
npx expo start

# Driver App
cd driver-app-expo
npm install
npx expo start
```

---

## 4. Deployment

### Backend & Admin Portal (Vercel)
- **Backend (`backend/`):** Configured via `backend/vercel.json`. Add `backend/.env` keys in Vercel Environment Variables.
- **Admin Portal (`admin-web/`):** Set `NEXT_PUBLIC_API_BASE_URL=https://<your-backend-domain>/api` (Type: **Config**), `NEXT_PUBLIC_SUPABASE_URL`, and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in Vercel Environment Variables, then deploy.

### Mobile Builds (EAS Build)
Both `student-app-expo` and `driver-app-expo` include `eas.json` profiles for **Android APK** (`preview`) and **iOS TestFlight / App Store** (`production`):

```bash
# Login & link project (first time)
npx --yes eas-cli login
npx --yes eas-cli init

# Android APK
npm run build:android:apk

# iOS TestFlight (requires Apple Developer Program account)
npm run build:ios:testflight
npm run submit:ios
```
