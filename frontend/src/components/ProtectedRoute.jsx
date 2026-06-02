import React, { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@clerk/clerk-react';
import useAuthStore from '../store/authStore';

const HydrationLoader = () => (
  <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-100">
    <div className="animate-spin rounded-full h-10 w-10 border-4 border-indigo-200 border-t-indigo-600" />
  </div>
);

// Protected Route Component
const ProtectedRoute = ({
  children,
  allowedRoles = [],
  requireApproval = true,
  redirectTo = '/login',
}) => {
  const { isSignedIn, isLoaded: clerkLoaded } = useAuth();
  const { isAuthenticated, isApproved, hasAnyRole } = useAuthStore();
  const location = useLocation();

  const [persistHydrated, setPersistHydrated] = useState(() =>
    typeof useAuthStore.persist?.hasHydrated === 'function'
      ? useAuthStore.persist.hasHydrated()
      : true
  );

  useEffect(() => {
    if (useAuthStore.persist?.hasHydrated?.()) {
      setPersistHydrated(true);
      return;
    }
    const unsub = useAuthStore.persist.onFinishHydration(() => {
      setPersistHydrated(true);
    });
    return unsub;
  }, []);

  if (!clerkLoaded || !persistHydrated) {
    return <HydrationLoader />;
  }

  // Clerk session exists but Zustand not updated yet (e.g. first paint after redirect)
  if (isSignedIn && !isAuthenticated) {
    return <HydrationLoader />;
  }

  if (!isAuthenticated) {
    return <Navigate to={redirectTo} state={{ from: location }} replace />;
  }

  if (requireApproval && !isApproved()) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="max-w-md w-full space-y-8">
          <div className="text-center">
            <h2 className="text-3xl font-bold text-gray-900 mb-4">
              Account Pending Approval
            </h2>
            <p className="text-gray-600 mb-6">
              Your account is currently pending approval from an administrator.
              You will be able to access the platform once your account is approved.
            </p>
            <button
              type="button"
              onClick={() => useAuthStore.getState().logout()}
              className="bg-red-600 text-white px-4 py-2 rounded-md hover:bg-red-700"
            >
              Logout
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (allowedRoles.length > 0 && !hasAnyRole(allowedRoles)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="max-w-md w-full space-y-8">
          <div className="text-center">
            <h2 className="text-3xl font-bold text-gray-900 mb-4">
              Access Denied
            </h2>
            <p className="text-gray-600 mb-6">
              You don&apos;t have permission to access this page.
              Please contact an administrator if you believe this is an error.
            </p>
            <button
              type="button"
              onClick={() => window.history.back()}
              className="bg-blue-600 text-white px-4 py-2 rounded-md hover:bg-blue-700 mr-2"
            >
              Go Back
            </button>
            <button
              type="button"
              onClick={() => useAuthStore.getState().logout()}
              className="bg-red-600 text-white px-4 py-2 rounded-md hover:bg-red-700"
            >
              Logout
            </button>
          </div>
        </div>
      </div>
    );
  }

  return children;
};

export const AdminRoute = ({ children }) => (
  <ProtectedRoute allowedRoles={['admin']}>{children}</ProtectedRoute>
);

export const AlumniRoute = ({ children }) => (
  <ProtectedRoute allowedRoles={['alumni']}>{children}</ProtectedRoute>
);

export const StudentRoute = ({ children }) => (
  <ProtectedRoute allowedRoles={['student']}>{children}</ProtectedRoute>
);

export const AlumniAndAdminRoute = ({ children }) => (
  <ProtectedRoute allowedRoles={['alumni', 'admin']}>{children}</ProtectedRoute>
);

export const StudentAndAdminRoute = ({ children }) => (
  <ProtectedRoute allowedRoles={['student', 'admin']}>{children}</ProtectedRoute>
);

export const AuthenticatedRoute = ({ children }) => (
  <ProtectedRoute allowedRoles={[]}>{children}</ProtectedRoute>
);

export default ProtectedRoute;
