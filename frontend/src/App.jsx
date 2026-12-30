import React from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute';
import NammaBot from './components/NammaBot';
import { useAuth } from './lib/auth';

// Public Pages
import LandingPage from './pages/public/LandingPage';
import LoginPage from './pages/public/LoginPage';
import RegisterPage from './pages/public/RegisterPage';
import DriverRegisterPage from './pages/public/DriverRegisterPage';
import VerifyPage from './pages/public/VerifyPage';
import CitizenChallanPortal from './pages/public/CitizenChallanPortal';

// Passenger & Shared Pages (owned by frontend-pax-driver)
import PassengerDashboard from './pages/passenger/PassengerDashboard';
import AutoStandLocator from './pages/passenger/AutoStandLocator';
import AutoBooking from './pages/passenger/AutoBooking';
import FareCalculator from './pages/passenger/FareCalculator';
import MyTrips from './pages/passenger/MyTrips';
import GrievancePortal from './pages/passenger/GrievancePortal';

// Driver Pages (owned by frontend-pax-driver)
import DriverDashboard from './pages/driver/DriverDashboard';
import DriverTrips from './pages/driver/DriverTrips';
import DriverQrPage from './pages/driver/DriverQrPage';

// Police & Admin Pages (owned by frontend-police-admin)
import PoliceDashboard from './pages/police/PoliceDashboard';
import RegistrationsPage from './pages/police/RegistrationsPage';
import PermitsPage from './pages/police/PermitsPage';
import FareManagementPage from './pages/police/FareManagementPage';
import InspectionsPage from './pages/police/InspectionsPage';
import ViolationsPage from './pages/police/ViolationsPage';
import PoliceGrievancesPage from './pages/police/PoliceGrievancesPage';
import ReportsAnalyticsPage from './pages/police/ReportsAnalyticsPage';
import PoliceChallansPage from './pages/police/PoliceChallansPage';
import ChallanCompliancePage from './pages/police/ChallanCompliancePage';
import LiveTrackingPage from './pages/police/LiveTrackingPage';
import AdminPage from './pages/admin/AdminPage';

function QrAliasRoute() {
  const { user } = useAuth();
  if (user?.role === 'driver') {
    return <Navigate to="/driver/qr" replace />;
  }
  return <VerifyPage />;
}

export default function App() {
  return (
    <>
    <Routes>
      {/* Public */}
      <Route path="/" element={<LandingPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/driver-register" element={<DriverRegisterPage />} />
      <Route path="/verify" element={<VerifyPage />} />
      <Route path="/verify/:token" element={<VerifyPage />} />
      <Route path="/qr" element={<QrAliasRoute />} />

      {/* Publicly viewable utility pages */}
      <Route path="/stands" element={<AutoStandLocator />} />
      <Route path="/fare-calculator" element={<FareCalculator />} />
      <Route path="/grievances" element={<GrievancePortal />} />
      <Route path="/challans" element={<CitizenChallanPortal />} />

      {/* Passenger Portal */}
      <Route
        path="/passenger"
        element={
          <ProtectedRoute roles={['passenger', 'admin']}>
            <PassengerDashboard />
          </ProtectedRoute>
        }
      />
      <Route
        path="/book"
        element={
          <ProtectedRoute roles={['passenger', 'admin']}>
            <AutoBooking />
          </ProtectedRoute>
        }
      />
      <Route
        path="/trips"
        element={
          <ProtectedRoute roles={['passenger', 'police', 'admin']}>
            <MyTrips />
          </ProtectedRoute>
        }
      />

      {/* Driver Portal */}
      <Route
        path="/driver"
        element={
          <ProtectedRoute roles={['driver', 'admin']}>
            <DriverDashboard />
          </ProtectedRoute>
        }
      />
      <Route
        path="/driver/trips"
        element={
          <ProtectedRoute roles={['driver', 'admin']}>
            <DriverTrips />
          </ProtectedRoute>
        }
      />
      <Route
        path="/driver/qr"
        element={
          <ProtectedRoute roles={['driver', 'police', 'admin']}>
            <DriverQrPage />
          </ProtectedRoute>
        }
      />

      {/* Traffic Police Portal */}
      <Route
        path="/police"
        element={
          <ProtectedRoute roles={['police', 'admin']}>
            <PoliceDashboard />
          </ProtectedRoute>
        }
      />
      <Route
        path="/police/registrations"
        element={
          <ProtectedRoute roles={['police', 'admin']}>
            <RegistrationsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/police/permits"
        element={
          <ProtectedRoute roles={['police', 'admin']}>
            <PermitsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/police/fares"
        element={
          <ProtectedRoute roles={['police', 'admin']}>
            <FareManagementPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/police/inspections"
        element={
          <ProtectedRoute roles={['police', 'admin']}>
            <InspectionsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/police/violations"
        element={
          <ProtectedRoute roles={['police', 'admin']}>
            <ViolationsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/police/grievances"
        element={
          <ProtectedRoute roles={['police', 'admin']}>
            <PoliceGrievancesPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/police/reports"
        element={
          <ProtectedRoute roles={['police', 'admin']}>
            <ReportsAnalyticsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/police/challans"
        element={
          <ProtectedRoute roles={['police', 'admin']}>
            <PoliceChallansPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/police/challan-compliance"
        element={
          <ProtectedRoute roles={['police', 'admin']}>
            <ChallanCompliancePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/police/live-tracking"
        element={
          <ProtectedRoute roles={['police', 'admin']}>
            <LiveTrackingPage />
          </ProtectedRoute>
        }
      />

      {/* Admin Portal */}
      <Route
        path="/admin"
        element={
          <ProtectedRoute roles={['admin']}>
            <AdminPage />
          </ProtectedRoute>
        }
      />

      {/* Fallback */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    <NammaBot />
    </>
  );
}
