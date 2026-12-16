import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

import { api, AuthResponse, setAuthToken, setUnauthorizedHandler, User } from "@/src/api";
import { queryClient } from "@/src/query-client";
import { storage } from "@/src/utils/storage";

const TOKEN_KEY = "auth_token";

type AuthState = {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (companyName: string, email: string, password: string, name: string) => Promise<void>;
  join: (v: { name: string; email: string; password: string; code: string }) => Promise<void>;
  setUser: (u: User) => void;
  logout: () => Promise<void>;
  applyAuth: (res: AuthResponse) => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const logout = useCallback(async () => {
    setAuthToken(null);
    await storage.secureRemove(TOKEN_KEY);
    queryClient.clear();
    setUser(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      logout();
    });
    (async () => {
      const token = await storage.secureGet<string | null>(TOKEN_KEY, null);
      if (token) {
        setAuthToken(token);
        try {
          setUser(await api<User>("/auth/me"));
        } catch (e: any) {
          if (e?.status === 401) await logout();
        }
      }
      setLoading(false);
    })();
    return () => setUnauthorizedHandler(null);
  }, [logout]);

  const finish = async (res: AuthResponse) => {
    setAuthToken(res.token);
    await storage.secureSet(TOKEN_KEY, res.token);
    queryClient.clear();
    setUser(res.user);
  };

  const login = async (email: string, password: string) => {
    await finish(await api<AuthResponse>("/auth/login", { method: "POST", body: { email, password } }));
  };

  const register = async (companyName: string, email: string, password: string, name: string) => {
    await finish(
      await api<AuthResponse>("/auth/register", {
        method: "POST",
        body: { company_name: companyName, email, password, name },
      }),
    );
  };

  const join = async (body: { name: string; email: string; password: string; code: string }) => {
    await finish(await api<AuthResponse>("/auth/join", { method: "POST", body }));
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, register, join, setUser, logout, applyAuth: finish }}>{children}</AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
