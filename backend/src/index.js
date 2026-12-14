import express from 'express';
import cors from 'cors';
import morgan from 'morgan';
import dotenv from 'dotenv';

import authRoutes from './routes/authRoutes.js';
import busRoutes from './routes/busRoutes.js';
import routeRoutes from './routes/routeRoutes.js';
import tripRoutes from './routes/tripRoutes.js';
import locationRoutes from './routes/locationRoutes.js';
import studentRoutes from './routes/studentRoutes.js';
import { errorHandler } from './middlewares/errorHandler.js';

// Load environment variables
dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// ==========================================
// Standard Middlewares
// ==========================================
app.use(cors()); // Allow requests from React Admin Web & Expo Mobile App
app.use(express.json()); // Parse JSON request bodies
app.use(morgan('dev')); // HTTP request logger

// ==========================================
// Health Check Endpoint
// ==========================================
app.get('/api/health', (req, res) => {
  res.json({
    status: 'online',
    timestamp: new Date().toISOString(),
    service: 'College Bus Live Tracking Backend API',
  });
});

// ==========================================
// API Routes
// ==========================================
app.use('/api/auth', authRoutes);
app.use('/api/buses', busRoutes);
app.use('/api/routes', routeRoutes);
app.use('/api/trips', tripRoutes);
app.use('/api/location', locationRoutes);
app.use('/api/students', studentRoutes);

// ==========================================
// Global Error Handler
// ==========================================
app.use(errorHandler);

// Start Server locally (Vercel imports `app` as a serverless handler)
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`🚀 College Bus Tracker Backend running on: http://localhost:${PORT}`);
    console.log(`📡 Health Check URL: http://localhost:${PORT}/api/health`);
  });
}

export default app;

