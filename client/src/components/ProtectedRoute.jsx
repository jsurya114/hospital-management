import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import Loader from './ui/Loader.jsx';

// For user experience only: it hides pages from people who are not logged in.
// The backend checks every request again, so this is never the real protection.
export default function ProtectedRoute({ children, role }) {
  const { user, status } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <main className="auth-page"><Loader text="Checking your session..." /></main>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (role && user.role !== role) return <Navigate to="/home" replace />;
  return children;
}
