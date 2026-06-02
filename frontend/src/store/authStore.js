import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { authAPI } from '../utils/api';

const VALID_ROLES = ['admin', 'alumni', 'student'];
const authDebug = (...args) => {
  if (import.meta.env.DEV) {
    console.info('[auth-debug]', ...args);
  }
};

/**
 * Persist chosen Clerk role for this browser tab until logout.
 * Prevents Clerk re-renders / metadata defaults (often "student") from overwriting
 * Alumni/Admin chosen on the login screen after `pendingAuthRole` is cleared.
 */
export const CLERK_LOCKED_ROLE_KEY = 'clerkLockedAuthRole';

export function clearClerkRoleSessionLocks() {
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.removeItem(CLERK_LOCKED_ROLE_KEY);
    sessionStorage.removeItem('pendingAuthRole');
  } catch {
    /* ignore */
  }
}

function getLockedClerkRole() {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    return normalizeRole(sessionStorage.getItem(CLERK_LOCKED_ROLE_KEY));
  } catch {
    return null;
  }
}

function setLockedClerkRole(role) {
  const n = normalizeRole(role);
  if (!n) return;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(CLERK_LOCKED_ROLE_KEY, n);
    }
  } catch {
    /* ignore */
  }
}

/** Normalize API / metadata role strings (handles casing typos). */
export function normalizeRole(value) {
  if (value == null || value === '') return null;
  const s = String(value).trim().toLowerCase();
  return VALID_ROLES.includes(s) ? s : null;
}

/** Emails that should always resolve to `admin` for Clerk sessions (comma-separated in env). */
function getAdminEmailSet() {
  const raw = import.meta.env.VITE_ADMIN_EMAILS || '';
  return new Set(
    raw
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)
  );
}

/** Decode JWT payload (same shape as backend `generateToken`: { id, role }). */
function parseRoleFromJwt(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const json = atob(padded);
    const payload = JSON.parse(json);
    return normalizeRole(payload.role);
  } catch {
    return null;
  }
}

/** Prefer explicit `user.role` from API, then JWT `role` claim (must match DB). */
function resolveRoleFromApiUser(user, token) {
  return normalizeRole(user?.role) || parseRoleFromJwt(token) || null;
}

/** Top-level `role` and `user.role` stay in sync; persisted for refresh survival. */
const resolveRoleFromUser = (user) => normalizeRole(user?.role);

/**
 * Clerk role resolution order:
 * 1) Admin email allowlist (env)
 * 2) Locked role for this tab (set after a successful pending/metadata resolve — survives Clerk re-fetches)
 * 3) Login-screen `pendingAuthRole` then Clerk public / unsafe metadata
 * 4) Default `student` only when nothing else applies (does not set lock, so metadata can still appear later)
 */
const resolveClerkRole = (clerkUser) => {
  const email = clerkUser?.primaryEmailAddress?.emailAddress?.toLowerCase().trim();
  if (email && getAdminEmailSet().has(email)) {
    setLockedClerkRole('admin');
    return 'admin';
  }

  const locked = getLockedClerkRole();
  if (locked) {
    return locked;
  }

  let pending = null;
  try {
    pending =
      typeof sessionStorage !== 'undefined'
        ? sessionStorage.getItem('pendingAuthRole')
        : null;
  } catch {
    pending = null;
  }

  const fromPendingOrMeta =
    pending ||
    clerkUser?.publicMetadata?.role ||
    clerkUser?.unsafeMetadata?.role;

  const normalized = normalizeRole(fromPendingOrMeta);
  if (normalized) {
    setLockedClerkRole(normalized);
    if (pending && typeof sessionStorage !== 'undefined') {
      try {
        sessionStorage.removeItem('pendingAuthRole');
      } catch {
        /* ignore */
      }
    }
    return normalized;
  }

  if (pending && typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.removeItem('pendingAuthRole');
    } catch {
      /* ignore */
    }
  }

  return 'student';
};

const useAuthStore = create(
  persist(
    (set, get) => ({
      user: null,
      role: null,
      token: null,
      isAuthenticated: false,
      isLoading: false,
      error: null,

      setClerkSession: async (clerkUser) => {
        if (!clerkUser) {
          clearClerkRoleSessionLocks();
          set({
            user: null,
            role: null,
            token: null,
            isAuthenticated: false,
            isLoading: false,
            error: null,
          });
          return;
        }

        const resolvedRole = resolveClerkRole(clerkUser);
        const existing = get();
        const existingEmail = existing.user?.email?.toLowerCase?.() || null;

        const normalizedUser = {
          id: clerkUser.id,
          name: clerkUser.fullName || clerkUser.firstName || 'User',
          email: clerkUser.primaryEmailAddress?.emailAddress || '',
          role: resolvedRole,
          isApproved: false,
          profileImage: {
            url: clerkUser.imageUrl || null,
            public_id: null,
          },
        };
        const normalizedEmail = normalizedUser.email.toLowerCase();
        const hasTokenForSameUser =
          !!existing.token && existingEmail != null && existingEmail === normalizedEmail;
        authDebug('setClerkSession start', {
          email: normalizedEmail,
          resolvedRole,
          hadExistingToken: !!existing.token,
          hasTokenForSameUser,
        });

        // Prevent stale JWT (from another prior account/session) from triggering 401 -> /login
        // while Clerk session exchange is still in progress.
        if (!hasTokenForSameUser) {
          authDebug('Clearing stale backend token before Clerk exchange', {
            previousEmail: existingEmail,
            nextEmail: normalizedEmail,
          });
          localStorage.removeItem('token');
          localStorage.removeItem('user');
          localStorage.removeItem('role');
        }

        set({
          user: normalizedUser,
          role: resolvedRole,
          token: hasTokenForSameUser ? existing.token : null,
          isAuthenticated: true,
          isLoading: false,
          error: null,
        });

        // Always refresh backend JWT for Clerk sessions to avoid using expired tokens.
        authDebug('Refreshing backend JWT from Clerk session', {
          hadTokenForSameUser: hasTokenForSameUser,
        });

        try {
          const response = await authAPI.clerkSession({
            email: normalizedUser.email,
            name: normalizedUser.name,
            role: resolvedRole,
          });
          const { token, user } = response.data;
          const nextRole = resolveRoleFromApiUser(user, token) || resolvedRole;
          const userWithRole = { ...user, role: nextRole };
          authDebug('Clerk exchange success', {
            email: normalizedEmail,
            nextRole,
            tokenReceived: !!token,
          });

          localStorage.setItem('token', token);
          localStorage.setItem('user', JSON.stringify(userWithRole));
          localStorage.setItem('role', nextRole);

          set({
            user: userWithRole,
            role: nextRole,
            token,
            isAuthenticated: true,
            isLoading: false,
            error: null,
          });
        } catch (error) {
          // Keep UI session alive, but surface why protected API calls may fail.
          const errorMessage =
            error.response?.data?.message ||
            'Failed to establish backend session for this account';
          authDebug('Clerk exchange failed', {
            email: normalizedEmail,
            status: error.response?.status,
            message: errorMessage,
          });
          set({
            token: null,
            error: errorMessage,
          });
        }
      },

      login: async (credentials) => {
        set({ isLoading: true, error: null });
        try {
          const response = await authAPI.login(credentials);
          const { token, user } = response.data;
          const nextRole = resolveRoleFromApiUser(user, token);

          if (!nextRole) {
            set({
              isLoading: false,
              error: 'Login response missing a valid role',
              isAuthenticated: false,
            });
            return { success: false, error: 'Login response missing a valid role' };
          }

          const userWithRole = { ...user, role: nextRole };

          localStorage.setItem('token', token);
          localStorage.setItem('user', JSON.stringify(userWithRole));
          localStorage.setItem('role', nextRole);

          set({
            user: userWithRole,
            role: nextRole,
            token,
            isAuthenticated: true,
            isLoading: false,
            error: null,
          });

          return { success: true, user: userWithRole };
        } catch (error) {
          const errorMessage = error.response?.data?.message || 'Login failed';
          set({
            isLoading: false,
            error: errorMessage,
            isAuthenticated: false,
          });
          return { success: false, error: errorMessage };
        }
      },

      register: async (userData) => {
        set({ isLoading: true, error: null });
        try {
          const response = await authAPI.register(userData);
          const { token, user } = response.data;
          const nextRole = resolveRoleFromApiUser(user, token);

          if (!nextRole) {
            set({
              isLoading: false,
              error: 'Registration response missing a valid role',
              isAuthenticated: false,
            });
            return { success: false, error: 'Registration response missing a valid role' };
          }

          const userWithRole = { ...user, role: nextRole };

          localStorage.setItem('token', token);
          localStorage.setItem('user', JSON.stringify(userWithRole));
          localStorage.setItem('role', nextRole);

          set({
            user: userWithRole,
            role: nextRole,
            token,
            isAuthenticated: true,
            isLoading: false,
            error: null,
          });

          return { success: true, user: userWithRole };
        } catch (error) {
          const errorMessage = error.response?.data?.message || 'Registration failed';
          set({
            isLoading: false,
            error: errorMessage,
            isAuthenticated: false,
          });
          return { success: false, error: errorMessage };
        }
      },

      logout: () => {
        clearClerkRoleSessionLocks();
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        localStorage.removeItem('role');

        set({
          user: null,
          role: null,
          token: null,
          isAuthenticated: false,
          isLoading: false,
          error: null,
        });
      },

      getMe: async () => {
        set({ isLoading: true });
        try {
          const response = await authAPI.getMe();
          const user = response.data;
          const token = get().token;
          const nextRole = resolveRoleFromApiUser(user, token) || resolveRoleFromUser(user);

          if (!nextRole) {
            set({
              isLoading: false,
              error: 'User profile missing a valid role',
              isAuthenticated: false,
            });
            return { success: false, error: 'User profile missing a valid role' };
          }

          const userWithRole = { ...user, role: nextRole };

          set({
            user: userWithRole,
            role: nextRole,
            isAuthenticated: true,
            isLoading: false,
            error: null,
          });

          return { success: true, user: userWithRole };
        } catch {
          set({
            isLoading: false,
            error: 'Failed to get user data',
            isAuthenticated: false,
          });
          return { success: false, error: 'Failed to get user data' };
        }
      },

      updateProfile: async (formData) => {
        set({ isLoading: true, error: null });
        try {
          const response = await authAPI.updateProfile(formData);
          const updatedUser = response.data.user;
          const nextRole =
            resolveRoleFromApiUser(updatedUser, get().token) || resolveRoleFromUser(updatedUser);

          if (!nextRole) {
            set({ isLoading: false, error: 'Invalid role in profile response' });
            return { success: false, error: 'Invalid role in profile response' };
          }

          const userWithRole = { ...updatedUser, role: nextRole };

          localStorage.setItem('user', JSON.stringify(userWithRole));
          localStorage.setItem('role', nextRole);

          set({
            user: userWithRole,
            role: nextRole,
            isLoading: false,
            error: null,
          });

          return { success: true, user: userWithRole };
        } catch (error) {
          const errorMessage = error.response?.data?.message || 'Profile update failed';
          set({
            isLoading: false,
            error: errorMessage,
          });
          return { success: false, error: errorMessage };
        }
      },

      deleteProfileImage: async () => {
        set({ isLoading: true, error: null });
        try {
          const response = await authAPI.deleteProfileImage();
          const updatedUser = response.data.user;
          const nextRole =
            resolveRoleFromApiUser(updatedUser, get().token) || resolveRoleFromUser(updatedUser);

          if (!nextRole) {
            set({ isLoading: false, error: 'Invalid role in profile response' });
            return { success: false, error: 'Invalid role in profile response' };
          }

          const userWithRole = { ...updatedUser, role: nextRole };

          localStorage.setItem('user', JSON.stringify(userWithRole));
          localStorage.setItem('role', nextRole);

          set({
            user: userWithRole,
            role: nextRole,
            isLoading: false,
            error: null,
          });

          return { success: true, user: userWithRole };
        } catch (error) {
          const errorMessage = error.response?.data?.message || 'Failed to delete profile image';
          set({
            isLoading: false,
            error: errorMessage,
          });
          return { success: false, error: errorMessage };
        }
      },

      clearError: () => {
        set({ error: null });
      },

      initializeAuth: () => {
        const token = localStorage.getItem('token');
        const userStr = localStorage.getItem('user');
        const storedRole = localStorage.getItem('role');

        if (token && userStr) {
          try {
            const user = JSON.parse(userStr);
            const nextRole =
              resolveRoleFromApiUser(user, token) ||
              normalizeRole(storedRole) ||
              resolveRoleFromUser(user);

            if (!nextRole) {
              localStorage.removeItem('token');
              localStorage.removeItem('user');
              localStorage.removeItem('role');
              set({
                user: null,
                role: null,
                token: null,
                isAuthenticated: false,
                isLoading: false,
                error: null,
              });
              return;
            }

            const userWithRole = { ...user, role: nextRole };

            set({
              user: userWithRole,
              role: nextRole,
              token,
              isAuthenticated: true,
              isLoading: false,
              error: null,
            });
          } catch {
            localStorage.removeItem('token');
            localStorage.removeItem('user');
            localStorage.removeItem('role');
            set({
              user: null,
              role: null,
              token: null,
              isAuthenticated: false,
              isLoading: false,
              error: null,
            });
          }
        }
      },

      getEffectiveRole: () => {
        const { role, user } = get();
        return normalizeRole(role) ?? resolveRoleFromUser(user);
      },

      isAdmin: () => {
        return get().getEffectiveRole() === 'admin';
      },

      isAlumni: () => {
        return get().getEffectiveRole() === 'alumni';
      },

      isStudent: () => {
        return get().getEffectiveRole() === 'student';
      },

      hasRole: (r) => {
        return get().getEffectiveRole() === r;
      },

      hasAnyRole: (roles) => {
        const er = get().getEffectiveRole();
        return er != null && roles.includes(er);
      },

      isApproved: () => {
        const { user } = get();
        return user?.isApproved === true;
      },
    }),
    {
      name: 'auth-storage',
      partialize: (state) => ({
        user: state.user,
        role: state.role,
        token: state.token,
        isAuthenticated: state.isAuthenticated,
      }),
    }
  )
);

export default useAuthStore;
