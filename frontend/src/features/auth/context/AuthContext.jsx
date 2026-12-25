import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchUserAccountData } from '../services/authService';
import {
  isPrototypeId,
  getPrototypeUserAccount,
  subscribeToPrototypeChanges,
  setPrototypeActiveWorkspace,
} from '../../profile-settings/services/prototypeStore';
import { readWorkspacePreference, writeWorkspacePreference } from '../../profile-settings/services/workspaceService';
import { supabase } from '../../../config/supabase';
import { disableDevicePush } from '../../notifications/services/pushDeviceService';
import { AuthContext } from './authContextInstance';

const INITIAL_ACCOUNT_STATE = {
  loadedUserId: null,
  profile: null,
  roles: [],
  workerProfile: null,
  recruiterProfile: null,
};

/**
 * Manages Supabase Auth session restoration, single onAuthStateChange subscription,
 * account profile/roles synchronization, and prototype adapter state merging.
 */
export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [authEvent, setAuthEvent] = useState(null);
  const [accountError, setAccountError] = useState('');
  const [accountData, setAccountData] = useState(INITIAL_ACCOUNT_STATE);
  const [protoVersion, setProtoVersion] = useState(0);

  useEffect(() => {
    const unsubProto = subscribeToPrototypeChanges(() => {
      setProtoVersion((v) => v + 1);
    });
    return () => unsubProto();
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function restoreSession() {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (!isMounted) return;
        if (error) {
          setAccountError(error.message);
        }
        const restoredSession = data?.session ?? null;
        setSession(restoredSession);
        setUser(restoredSession?.user ?? null);
        if (!restoredSession?.user) {
          setAccountData(INITIAL_ACCOUNT_STATE);
        }
      } catch (error) {
        if (isMounted) {
          setAccountError(error?.message || 'Unable to restore authentication session.');
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    restoreSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!isMounted) return;
      setAuthEvent(event);
      setSession(nextSession ?? null);
      setUser(nextSession?.user ?? null);
      if (!nextSession?.user) {
        setAccountData(INITIAL_ACCOUNT_STATE);
        setAccountError('');
      }
      setIsLoading(false);
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const userId = user?.id ?? null;

  useEffect(() => {
    if (!userId) return undefined;

    let isMounted = true;

    fetchUserAccountData(userId)
      .then((data) => {
        if (!isMounted) return;
        setAccountError('');
        setAccountData({ loadedUserId: userId, ...data });
      })
      .catch((error) => {
        if (!isMounted) return;
        setAccountError(error?.message || 'Unable to load account profile.');
        setAccountData({ ...INITIAL_ACCOUNT_STATE, loadedUserId: userId });
      });

    return () => {
      isMounted = false;
    };
  }, [userId, user?.email, user?.user_metadata?.full_name]);

  const signUp = useCallback(async ({ fullName, email, password }) => {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName.trim(),
        },
        emailRedirectTo: `${window.location.origin}/login`,
      },
    });
    if (error) throw error;
    return data;
  }, []);

  const signIn = useCallback(async ({ email, password }) => {
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (error) throw error;
    return data;
  }, []);

  const signOut = useCallback(async () => {
    // Never let optional device cleanup prevent logout.
    let cleanupTimer;
    try { await Promise.race([disableDevicePush().catch(() => {}), new Promise((resolve) => { cleanupTimer = setTimeout(resolve, 5000); })]); }
    finally { clearTimeout(cleanupTimer); }
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    setAccountData(INITIAL_ACCOUNT_STATE);
    setAccountError('');
  }, []);

  const requestPasswordReset = useCallback(async (email) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    if (error) throw error;
  }, []);

  const updatePassword = useCallback(async (password) => {
    const { data, error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    return data;
  }, []);

  const refreshAccountData = useCallback(async () => {
    if (!userId) return null;
    setAccountError('');
    setProtoVersion((v) => v + 1);
    const data = await fetchUserAccountData(userId);
    setAccountData({ loadedUserId: userId, ...data });
    return data;
  }, [userId]);

  const setActiveWorkspace = useCallback((role) => {
    if (!userId) return;
    if (isPrototypeId(userId)) setPrototypeActiveWorkspace(userId, role);
    else writeWorkspacePreference(userId, role);
    setProtoVersion((v) => v + 1);
  }, [userId]);

  const value = useMemo(() => {
    // protoVersion intentionally forces recompute when localStorage prototype state updates
    const protoAccount = isPrototypeId(userId) && protoVersion >= 0 ? getPrototypeUserAccount(userId) : null;

    const { loadedUserId, profile: dbProfile, roles: dbRoles, workerProfile: dbWorker, recruiterProfile: dbRecruiter } =
      accountData.loadedUserId === userId ? accountData : INITIAL_ACCOUNT_STATE;
    const isProfileLoading = Boolean(userId && loadedUserId !== userId && !accountError);

    // ADMIN role comes strictly from verified Supabase user_roles — never from localStorage
    const isAdmin = dbRoles.includes('ADMIN');

    const safeProtoRoles = (protoAccount?.roles || []).filter(
      (r) => r === 'JOB_SEEKER' || r === 'RECRUITER'
    );
    const mergedRoles = Array.from(new Set([...dbRoles, ...safeProtoRoles]));

    const mergedProfile =
      dbProfile || protoAccount?.profilePatch
        ? {
            ...(dbProfile || {}),
            ...(protoAccount?.profilePatch || {}),
          }
        : null;

    const mergedWorkerProfile =
      dbWorker || protoAccount?.workerProfilePatch
        ? {
            ...(dbWorker || {}),
            ...(protoAccount?.workerProfilePatch || {}),
          }
        : null;

    const mergedRecruiterProfile =
      dbRecruiter || protoAccount?.recruiterProfilePatch
        ? {
            ...(dbRecruiter || {}),
            ...(protoAccount?.recruiterProfilePatch || {}),
          }
        : null;

    const isOnboardingComplete = Boolean(
      dbProfile?.onboarding_completed_at || protoAccount?.onboardingCompleted || isAdmin
    );
    const hasSelectedWorkspace = Boolean(
      isAdmin ||
        protoAccount?.workspaceSelected ||
        dbRoles.includes('JOB_SEEKER') ||
        dbRoles.includes('RECRUITER')
    );

    return {
      session,
      user,
      profile: mergedProfile,
      roles: mergedRoles,
      workerProfile: mergedWorkerProfile,
      recruiterProfile: mergedRecruiterProfile,
      prototypeAccount: protoAccount,
      activeWorkspace: protoAccount?.activeWorkspace || readWorkspacePreference(userId),
      setActiveWorkspace,
      hasSelectedWorkspace,
      authEvent,
      isLoading,
      isProfileLoading,
      accountError,
      isAuthenticated: Boolean(session && user),
      isOnboardingComplete,
      hasWorkerRole: mergedRoles.includes('JOB_SEEKER'),
      hasRecruiterRole: mergedRoles.includes('RECRUITER'),
      isAdmin,
      signUp,
      signIn,
      signOut,
      requestPasswordReset,
      updatePassword,
      refreshAccountData,
    };
  }, [
    session,
    user,
    userId,
    accountData,
    protoVersion,
    authEvent,
    isLoading,
    accountError,
    signUp,
    signIn,
    signOut,
    requestPasswordReset,
    updatePassword,
    refreshAccountData,
    setActiveWorkspace,
  ]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
