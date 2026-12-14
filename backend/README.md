# College Bus Tracker - Backend API

Node.js & Express REST API integrated with Supabase PostgreSQL and Auth.

---

## Architecture & Responsibilities

- **Authentication**: Validates Supabase JWTs (`Bearer <token>`) and attaches verified profiles & roles to requests.
- **Role-Based Access Control (RBAC)**: Enforces permissions for `admin`, `driver`, and `student`.
- **Trip Lifecycle**: Drivers start and end trips, activating and deactivating bus location sharing.
- **Live GPS Ingestion**: Validates that a trip is actively in progress before storing live coordinates into `bus_locations` and archiving them into `location_history`.
- **Fleet & Route Management**: Admin operations for buses, routes, and ordered bus stops.

---

## Environment Configuration

Make sure `backend/.env` has your valid Supabase project credentials:

```env
PORT=5000
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_ANON_KEY=your-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
```

---

## API Endpoints Reference

### 1. Health Check
- `GET /api/health` — Verifies backend is running.

### 2. Authentication & Profile
- `GET /api/auth/me` — Returns current logged-in user's profile and driver details (if driver).

### 3. Buses
- `GET /api/buses` — List all buses, assigned drivers, and current routes (Student / Driver / Admin).
- `GET /api/buses/:id` — Single bus details with active stops and live location.
- `POST /api/buses` — Create a bus (*Admin only*).
- `PUT /api/buses/:id` — Update bus (*Admin only*).
- `DELETE /api/buses/:id` — Delete bus (*Admin only*).
- `POST /api/buses/:id/assign` — Assign driver and route to bus (*Admin only*).

### 4. Routes & Stops
- `GET /api/routes` — List all routes with ordered stops (Student / Driver / Admin).
- `GET /api/routes/:id` — Get single route and stops.
- `POST /api/routes` — Create route (*Admin only*).
- `PUT /api/routes/:id` — Update route (*Admin only*).
- `DELETE /api/routes/:id` — Delete route (*Admin only*).
- `POST /api/routes/:id/stops` — Add stop to route (*Admin only*).
- `DELETE /api/routes/stops/:stopId` — Remove a stop (*Admin only*).

### 5. Trips (Driver & Fleet)
- `GET /api/trips/active` — List all currently active in-progress trips.
- `GET /api/trips/my-current` — Driver views their current active trip and assigned bus.
- `POST /api/trips/start` — Driver starts a trip (activates bus and enables GPS updates).
- `POST /api/trips/end` — Driver ends a trip (deactivates bus and stops GPS updates).

### 6. Live Location
- `POST /api/location/update` — Driver sends live GPS coordinates during an active trip.
- `GET /api/location/:busId` — Retrieve live coordinates of a specific bus.
- `GET /api/location/all/live` — Retrieve live coordinates of all buses currently on the road.

