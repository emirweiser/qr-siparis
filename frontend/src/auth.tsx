import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

import { api, loadToken, setToken, setUnauthorizedHandler, TOKEN_KEY } from "@/src/api";
import { registerForPush } from "@/src/push";
import { storage } from "@/src/utils/storage";

type Admin = { id: string; email: string; username?: string };
type Ctx = {
  admin: Admin | null;
  loading: boolean;
  signIn: (login: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<Ctx>({} as Ctx);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [admin, setAdmin] = useState<Admin | null>(null);
  const [loading, setLoading] = useState(true);

  const signOut = useCallback(async () => {
    setToken(null);
    await storage.secureRemove(TOKEN_KEY);
    setAdmin(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      signOut();
    });
    (async () => {
      const t = await loadToken();
      if (t) {
        try {
          const me = await api<Admin>("/auth/me");
          setAdmin(me);
          registerForPush(me.id);
        } catch {
          await signOut();
        }
      }
      setLoading(false);
    })();
  }, [signOut]);

  const signIn = useCallback(async (login: string, password: string) => {
    const r = await api<{ access_token: string; admin: Admin }>("/auth/login", {
      method: "POST",
      body: { login, password },
    });
    setToken(r.access_token);
    await storage.secureSet(TOKEN_KEY, r.access_token);
    setAdmin(r.admin);
    registerForPush(r.admin.id);
  }, []);

  return <AuthContext.Provider value={{ admin, loading, signIn, signOut }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
