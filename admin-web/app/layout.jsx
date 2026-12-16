import './globals.css';
import 'leaflet/dist/leaflet.css';
import { AuthProvider } from '../context/AuthContext';

export const metadata = {
  title: 'CampusBus Fleet — Enterprise Transit Command',
  description:
    'Map-centric enterprise college bus live location tracking, route planning, driver assignments, and fleet telemetry dashboard.',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className="dark">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap"
        />
      </head>
      <body>
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
