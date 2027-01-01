import { Navigate, Route, Routes } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import RegisterPage from './pages/RegisterPage.jsx';
import RegisterCompletePage from './pages/RegisterCompletePage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import HomePage from './pages/HomePage.jsx';
import AdminRegistrationsPage from './pages/AdminRegistrationsPage.jsx';
import AdminStaffPage from './pages/AdminStaffPage.jsx';
import AdminPatientsPage from './pages/AdminPatientsPage.jsx';
import AdminPatientPage from './pages/AdminPatientPage.jsx';
import AdminAuditPage from './pages/AdminAuditPage.jsx';
import PatientsPage from './pages/PatientsPage.jsx';
import PatientRecordPage from './pages/PatientRecordPage.jsx';

export default function App() {
  return (
    <Routes>
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/register/complete" element={<RegisterCompletePage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/home" element={<ProtectedRoute><HomePage /></ProtectedRoute>} />
      <Route
        path="/admin/registrations"
        element={<ProtectedRoute role="ADMIN"><AdminRegistrationsPage /></ProtectedRoute>}
      />
      <Route path="/admin/staff" element={<ProtectedRoute role="ADMIN"><AdminStaffPage /></ProtectedRoute>} />
      <Route path="/admin/patients" element={<ProtectedRoute role="ADMIN"><AdminPatientsPage /></ProtectedRoute>} />
      <Route path="/admin/patients/:id" element={<ProtectedRoute role="ADMIN"><AdminPatientPage /></ProtectedRoute>} />
      <Route path="/admin/audit" element={<ProtectedRoute role="ADMIN"><AdminAuditPage /></ProtectedRoute>} />
      <Route path="/patients" element={<ProtectedRoute><PatientsPage /></ProtectedRoute>} />
      <Route path="/patients/:id" element={<ProtectedRoute><PatientRecordPage /></ProtectedRoute>} />
      <Route path="*" element={<Navigate to="/home" replace />} />
    </Routes>
  );
}
