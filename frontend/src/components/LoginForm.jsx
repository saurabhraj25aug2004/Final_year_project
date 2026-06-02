import React, { useState, useLayoutEffect, useMemo, useEffect } from 'react';
import { SignIn, useAuth, useUser } from '@clerk/clerk-react';
import { Navigate, useLocation } from 'react-router-dom';
import useAuthStore, { clearClerkRoleSessionLocks } from '../store/authStore';

const ROLE_OPTIONS = [
  { value: 'student', label: 'Student' },
  { value: 'alumni', label: 'Alumni' },
  { value: 'admin', label: 'Admin' },
];

const getPendingRoleFromSession = () => {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const value = sessionStorage.getItem('pendingAuthRole');
    return ROLE_OPTIONS.some((option) => option.value === value) ? value : null;
  } catch {
    return null;
  }
};

const LoginForm = () => {
  const { isSignedIn } = useAuth();
  const { user: clerkUser, isLoaded } = useUser();
  const location = useLocation();
  const setClerkSession = useAuthStore((s) => s.setClerkSession);
  const [sessionReady, setSessionReady] = useState(false);
  const hasPendingRole = useMemo(() => !!getPendingRoleFromSession(), []);
  const hasClerkReturnParams = useMemo(
    () => location.search.includes('__clerk') || location.hash.includes('__clerk'),
    [location.hash, location.search]
  );

  const [selectedRole, setSelectedRole] = useState(() => getPendingRoleFromSession());
  const [validationError, setValidationError] = useState(null);
  const [showSignIn, setShowSignIn] = useState(() => hasPendingRole || hasClerkReturnParams);

  // Keep the Clerk widget visible when Clerk updates return params in-place.
  useEffect(() => {
    if ((hasPendingRole || hasClerkReturnParams) && !showSignIn) {
      setShowSignIn(true);
    }
  }, [hasClerkReturnParams, hasPendingRole, showSignIn]);

  // Apply Clerk session to Zustand before navigating (avoids stale persisted role e.g. student)
  useLayoutEffect(() => {
    if (!isLoaded) {
      setSessionReady(false);
      return;
    }
    if (isSignedIn && clerkUser) {
      setClerkSession(clerkUser);
      setSessionReady(true);
    } else {
      setSessionReady(false);
    }
  }, [isLoaded, isSignedIn, clerkUser, setClerkSession]);

  if (!isLoaded) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 via-indigo-50 to-purple-50">
        <div className="animate-spin rounded-full h-12 w-12 border-4 border-indigo-200 border-t-indigo-600" />
      </div>
    );
  }

  if (isSignedIn && sessionReady) {
    return <Navigate to="/dashboard" replace />;
  }

  const handleContinue = () => {
    if (!selectedRole) {
      setValidationError('Please select your role before signing in.');
      return;
    }
    setValidationError(null);
    try {
      sessionStorage.setItem('pendingAuthRole', selectedRole);
    } catch {
      /* ignore */
    }
    setShowSignIn(true);
  };

  const handleChangeAccountType = () => {
    clearClerkRoleSessionLocks();
    setShowSignIn(false);
    setSelectedRole(null);
    setValidationError(null);
  };

  const handleRoleChange = (value) => {
    setSelectedRole(value);
    setValidationError(null);
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 via-indigo-50 to-purple-50 py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-md w-full fade-in space-y-6">
        <div className="rounded-2xl bg-white/90 backdrop-blur-sm shadow-xl border border-indigo-100/90 p-6 sm:p-8">
          <h1 className="text-2xl font-bold text-gray-900 tracking-tight">Sign in</h1>
          <p className="mt-1 text-sm text-gray-600">
            Choose your account type, then continue to the sign-in form.
          </p>

          <div className="mt-6">
            <span id="role-selector-label" className="block text-sm font-medium text-gray-700 mb-2">
              I am a
            </span>
            <div
              role="radiogroup"
              aria-labelledby="role-selector-label"
              className="flex rounded-xl border border-gray-200/90 bg-gray-50/90 p-1 gap-1 shadow-inner"
            >
              {ROLE_OPTIONS.map(({ value, label }) => {
                const isSelected = selectedRole === value;
                return (
                  <label
                    key={value}
                    className={[
                      'flex-1 cursor-pointer select-none text-center text-sm font-medium py-2.5 px-2 rounded-lg transition-all duration-150',
                      isSelected
                        ? 'bg-indigo-600 text-white shadow-md ring-1 ring-indigo-500/30'
                        : 'text-gray-600 hover:bg-white/90 hover:text-gray-900',
                    ].join(' ')}
                  >
                    <input
                      type="radio"
                      name="login-role"
                      value={value}
                      checked={isSelected}
                      onChange={() => handleRoleChange(value)}
                      className="sr-only"
                    />
                    {label}
                  </label>
                );
              })}
            </div>
            {validationError && (
              <p className="mt-2 text-sm text-red-600" role="alert">
                {validationError}
              </p>
            )}
          </div>

          {!showSignIn && (
            <button
              type="button"
              onClick={handleContinue}
              className="mt-6 w-full rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-md transition hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
            >
              Continue to sign in
            </button>
          )}

          {showSignIn && (
            <button
              type="button"
              onClick={handleChangeAccountType}
              className="mt-4 text-sm font-medium text-indigo-600 hover:text-indigo-800 focus:outline-none focus-visible:underline"
            >
              Change account type
            </button>
          )}
        </div>

        {showSignIn && (
          <div className="rounded-2xl overflow-hidden shadow-xl border border-indigo-100/90 bg-white/90 backdrop-blur-sm">
            <SignIn
              path="/login"
              routing="path"
              signUpUrl="/register"
              fallbackRedirectUrl="/dashboard"
              forceRedirectUrl="/dashboard"
            />
          </div>
        )}
      </div>
    </div>
  );
};

export default LoginForm;
