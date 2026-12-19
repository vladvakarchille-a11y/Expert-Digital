import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { auth, authFetch, logOut, signInWithGoogle } from '../lib/firebase.ts';
import type { AppRoute, CompanySettings, UserProfile } from '../types/models.ts';
import { toast } from 'sonner';

interface AppContextValue {
  firebaseUser: FirebaseUser | null;
  profile: UserProfile | null;
  settings: CompanySettings | null;
  authLoading: boolean;
  authError: string | null;
  activeRoute: AppRoute;
  setActiveRoute: (route: AppRoute) => void;
  selectedClientId: number | null;
  setSelectedClientId: (id: number | null) => void;
  quickCreateMode: 'client' | 'employee' | 'project' | null;
  setQuickCreateMode: (mode: 'client' | 'employee' | 'project' | null) => void;
  refreshToken: number;
  triggerRefresh: () => void;
  loginWithGoogle: () => Promise<void>;
  handleLogout: () => Promise<void>;
  reloadSettings: () => Promise<void>;
  updateLocalSettings: (next: CompanySettings) => void;
  updateLocalProfile: (next: UserProfile) => void;
  currency: string;
  dateFormat: string;
  language: 'fr' | 'en';
  theme: 'light' | 'dark';
  toggleTheme: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [settings, setSettings] = useState<CompanySettings | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [activeRoute, setActiveRoute] = useState<AppRoute>('dashboard');
  const [selectedClientId, setSelectedClientId] = useState<number | null>(null);
  const [quickCreateMode, setQuickCreateMode] = useState<'client' | 'employee' | 'project' | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');

  const applyTheme = useCallback((next: 'light' | 'dark') => {
    setTheme(next);
    const root = document.documentElement;
    if (next === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, []);

  const loadBootstrap = useCallback(async () => {
    const [meRes, settingsRes] = await Promise.all([
      authFetch('/api/auth/me'),
      authFetch('/api/settings'),
    ]);

    if (!meRes.ok) {
      const data = await meRes.json().catch(() => ({}));
      throw new Error(data.error || 'Accès refusé.');
    }

    const meData = await meRes.json();
    setProfile(meData.user);

    if (settingsRes.ok) {
      const sData = await settingsRes.json();
      setSettings(sData.settings);
      if (sData.settings?.theme === 'dark' || sData.settings?.theme === 'light') {
        applyTheme(sData.settings.theme);
      }
    }
  }, [applyTheme]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthError(null);
      if (!user) {
        setProfile(null);
        setAuthLoading(false);
        return;
      }
      try {
        await loadBootstrap();
      } catch (err) {
        console.error('Bootstrap failed:', err);
        setAuthError(err instanceof Error ? err.message : 'Erreur d’authentification.');
        setProfile(null);
      } finally {
        setAuthLoading(false);
      }
    });
    return () => unsub();
  }, [loadBootstrap]);

  const loginWithGoogle = useCallback(async () => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      await signInWithGoogle();
      // onAuthStateChanged will run loadBootstrap
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/popup-closed-by-user') {
        setAuthError(null);
      } else {
        setAuthError('La connexion Google a échoué. Veuillez réessayer.');
      }
      setAuthLoading(false);
    }
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      await logOut();
      setProfile(null);
      setSettings(null);
      setActiveRoute('dashboard');
      setSelectedClientId(null);
      toast.success('Vous êtes déconnecté.');
    } catch {
      toast.error('Impossible de se déconnecter.');
    }
  }, []);

  const reloadSettings = useCallback(async () => {
    try {
      const res = await authFetch('/api/settings');
      if (res.ok) {
        const data = await res.json();
        setSettings(data.settings);
        if (data.settings?.theme) applyTheme(data.settings.theme);
      }
    } catch (err) {
      console.error('Failed to reload settings:', err);
    }
  }, [applyTheme]);

  const updateLocalSettings = useCallback(
    (next: CompanySettings) => {
      setSettings(next);
      if (next.theme) applyTheme(next.theme);
    },
    [applyTheme],
  );

  const updateLocalProfile = useCallback((next: UserProfile) => {
    setProfile(next);
  }, []);

  const triggerRefresh = useCallback(() => {
    setRefreshToken((n) => n + 1);
  }, []);

  const toggleTheme = useCallback(async () => {
    const next = theme === 'light' ? 'dark' : 'light';
    applyTheme(next);
    if (settings && profile?.role === 'admin') {
      try {
        const res = await authFetch('/api/settings', {
          method: 'PUT',
          body: JSON.stringify({ ...settings, theme: next }),
        });
        if (res.ok) {
          const data = await res.json();
          setSettings(data.settings);
        }
      } catch {
        // Keep UI responsive even if persist fails silently
      }
    }
  }, [applyTheme, profile?.role, settings, theme]);

  return (
    <AppContext.Provider
      value={{
        firebaseUser,
        profile,
        settings,
        authLoading,
        authError,
        activeRoute,
        setActiveRoute,
        selectedClientId,
        setSelectedClientId,
        quickCreateMode,
        setQuickCreateMode,
        refreshToken,
        triggerRefresh,
        loginWithGoogle,
        handleLogout,
        reloadSettings,
        updateLocalSettings,
        updateLocalProfile,
        currency: settings?.currency || 'MAD',
        dateFormat: settings?.dateFormat || 'DD/MM/YYYY',
        language: (settings?.language as 'fr' | 'en') || 'fr',
        theme,
        toggleTheme,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
