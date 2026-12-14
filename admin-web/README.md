# College Bus Tracker - Admin Web Dashboard (Next.js)

A modern web dashboard built with **Next.js (App Router)** and **React 18** for college transit administrators.

---

## Capabilities & Features

- **Dashboard Overview (`/`)**: Real-time fleet metrics (active buses, running trips, registered routes, assigned drivers) and table of in-progress trips.
- **Fleet Management (`/buses`)**: Add, edit, remove buses, and assign drivers & routes with capacity and status management.
- **Route Manager (`/routes`)**: Define transit paths with ordered stops, GPS coordinates (latitude/longitude), and estimated arrival minutes.
- **Driver Management (`/drivers`)**: Register authorized drivers (automatically creating user accounts and driver profiles), manage licenses, and copy Driver IDs for bus assignments.
- **Live Fleet Radar (`/live-fleet`)**: Real-time GPS tracking powered by Supabase Realtime WebSockets, streaming telemetry (speed, heading, live pings, coordinates) and Google Maps embedding.
- **Role-Based Security (`/login`)**: Powered by Supabase Auth with Row-Level Security (RLS) enforcement. Only users with the `'admin'` role can access administrative pages.

---

## Environment Configuration

Both `admin-web/.env` and `admin-web/.env.local` are pre-configured with your Supabase credentials:

```env
# Backend REST API URL
NEXT_PUBLIC_API_BASE_URL=http://localhost:5000/api
VITE_API_BASE_URL=http://localhost:5000/api

# Supabase Project Credentials
NEXT_PUBLIC_SUPABASE_URL=https://aucvjgwcpvptsvlxotqd.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-public-key

# Google Maps JavaScript API Key (Optional for web radar map, but recommended)
NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=your-google-maps-api-key
```

---

## Setup & Running the Dashboard

### 1. Install Dependencies
Open your terminal in the `admin-web` folder and run:
```bash
cd "admin-web"
npm install
```

### 2. Run the Next.js Development Server
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) in your browser.

### 3. Production Build
```bash
npm run build
npm run start
```
