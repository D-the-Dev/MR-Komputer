import React, { createContext, useContext, useState, useEffect } from 'react';
import { adminLogin as apiLogin } from '../api/api';

const AuthContext = createContext(null);

const readStoredAdminUser = () => {
  try {
    const raw = localStorage.getItem('admin_user');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return parsed;
      }
    }
  } catch {
    // ignore invalid JSON in localStorage
  }
  return { username: 'admin', role: 'Administrator' };
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(() => localStorage.getItem('admin_token') || null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Pulihkan token dan metadata sesi admin (email, id, role) dari localStorage
    const savedToken = localStorage.getItem('admin_token');
    if (savedToken) {
      setToken(savedToken);
      setUser(readStoredAdminUser());
    } else {
      setUser(null);
      setToken(null);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    const handleUnauthorized = () => {
      localStorage.removeItem('admin_token');
      localStorage.removeItem('admin_user');
      setToken(null);
      setUser(null);
    };
    window.addEventListener('mr-admin-unauthorized', handleUnauthorized);
    return () => {
      window.removeEventListener('mr-admin-unauthorized', handleUnauthorized);
    };
  }, []);

  const login = async (emailOrUsername, password) => {
    try {
      const res = await apiLogin({
        username: emailOrUsername,
        email: emailOrUsername,
        password
      });
      const authToken = res.access_token || res.token || 'admin_session_token';
      const authUser = res.user || { username: emailOrUsername, role: 'Administrator' };

      localStorage.setItem('admin_token', authToken);
      localStorage.setItem('admin_user', JSON.stringify(authUser));
      setToken(authToken);
      setUser(authUser);
      return { success: true };
    } catch (err) {
      return {
        success: false,
        message: err.message || 'Login gagal. Periksa email/username dan password Anda.',
      };
    }
  };

  const logout = () => {
    localStorage.removeItem('admin_token');
    localStorage.removeItem('admin_user');
    setToken(null);
    setUser(null);
  };

  const value = {
    user,
    token,
    isAuthenticated: Boolean(token),
    loading,
    login,
    logout,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export default AuthContext;
