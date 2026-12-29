import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, clearStoredToken, setStoredToken } from './api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [driver, setDriver] = useState(null);
  const [vehicle, setVehicle] = useState(null);
  const [loading, setLoading] = useState(true);

  const applySession = useCallback((data) => {
    if (data?.access_token) {
      setStoredToken(data.access_token);
    }
    setUser(data?.user || null);
    setDriver(data?.driver || null);
    setVehicle(data?.vehicle || null);
  }, []);

  const refreshMe = useCallback(async () => {
    try {
      const data = await api.get('/api/auth/me');
      applySession(data);
      return data;
    } catch {
      clearStoredToken();
      setUser(null);
      setDriver(null);
      setVehicle(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, [applySession]);

  useEffect(() => {
    refreshMe();
  }, [refreshMe]);

  const login = useCallback(
    async (email, password) => {
      const data = await api.post('/api/auth/login', { email, password });
      applySession(data);
      return data;
    },
    [applySession]
  );

  const register = useCallback(
    async (payload) => {
      const data = await api.post('/api/auth/register', payload);
      applySession(data);
      return data;
    },
    [applySession]
  );

  const registerDriver = useCallback(
    async (payload) => {
      const isForm = payload instanceof FormData;
      const data = isForm
        ? await api.upload('/api/auth/register-driver', payload)
        : await api.post('/api/auth/register-driver', payload);
      applySession(data);
      return data;
    },
    [applySession]
  );

  const logout = useCallback(async () => {
    try {
      await api.post('/api/auth/logout');
    } catch {
      // ignore network errors on logout
    } finally {
      clearStoredToken();
      setUser(null);
      setDriver(null);
      setVehicle(null);
    }
  }, []);

  const value = useMemo(
    () => ({
      user,
      driver,
      vehicle,
      loading,
      isAuthenticated: Boolean(user),
      role: user?.role || null,
      login,
      register,
      registerDriver,
      logout,
      refreshMe,
      setDriver,
      setVehicle,
    }),
    [user, driver, vehicle, loading, login, register, registerDriver, logout, refreshMe]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
