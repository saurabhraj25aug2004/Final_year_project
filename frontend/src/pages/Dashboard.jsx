import React, { useLayoutEffect, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useUser } from '@clerk/clerk-react';
import useAuthStore from '../store/authStore';

const authDebug = (...args) => {
  if (import.meta.env.DEV) {
    console.info('[auth-debug]', ...args);
  }
};

const Dashboard = () => {
  const { user: clerkUser, isSignedIn } = useUser();
  const { setClerkSession, isAuthenticated, isAdmin, isAlumni, isStudent, role } = useAuthStore();
  const navigate = useNavigate();

  // Sync Clerk → Zustand before redirect logic (fixes race with persisted student role)
  useLayoutEffect(() => {
    if (isSignedIn && clerkUser) {
      setClerkSession(clerkUser);
    }
  }, [isSignedIn, clerkUser, setClerkSession]);

  useEffect(() => {
    if (!isAuthenticated) {
      authDebug('Dashboard redirect -> /login (not authenticated)', {
        isSignedIn,
        role,
      });
      navigate('/login');
      return;
    }

    if (isAdmin()) {
      authDebug('Dashboard redirect -> /admin/dashboard', { role });
      navigate('/admin/dashboard');
      return;
    }
    if (isAlumni()) {
      authDebug('Dashboard redirect -> /alumni/dashboard', { role });
      navigate('/alumni/dashboard');
      return;
    }
    if (isStudent()) {
      authDebug('Dashboard redirect -> /student/dashboard', { role });
      navigate('/student/dashboard');
      return;
    }
    // No recognized role — avoid defaulting to student; send back to login to re-sync auth
    authDebug('Dashboard redirect -> /login (unrecognized role)', { role });
    navigate('/login', { replace: true });
  }, [isAuthenticated, role, isAdmin, isAlumni, isStudent, navigate]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-100">
      <div className="text-center fade-in">
        <div className="animate-spin rounded-full h-16 w-16 border-4 border-blue-200 border-t-blue-600 mx-auto mb-4"></div>
        <h2 className="text-2xl font-bold text-gray-800 mb-2">Welcome to Alumni Platform</h2>
        <p className="text-gray-600">Loading your personalized dashboard...</p>
        <div className="mt-4 flex justify-center space-x-2">
          <div className="w-2 h-2 bg-blue-600 rounded-full animate-bounce"></div>
          <div className="w-2 h-2 bg-blue-600 rounded-full animate-bounce" style={{ animationDelay: '0.1s' }}></div>
          <div className="w-2 h-2 bg-blue-600 rounded-full animate-bounce" style={{ animationDelay: '0.2s' }}></div>
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
