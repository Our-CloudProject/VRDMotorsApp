import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useAuth as useClerkAuth } from "@clerk/expo";
import { useQuery } from "@tanstack/react-query";
import { storage } from "@/src/utils/storage";
import { api, setTokenGetter } from "@/src/api";
import { queryClient } from "@/src/query-client";
import { unregisterPush } from "@/src/push";

export type Role = "owner" | "operator" | "customer";
export type Me = { user: { id: string; name: string; role: Role; phone?: string; org_id: string | null; assigned_tractor_ids: string[]; auth_provider: string }; org: { id: string; name: string } | null; settings: Record<string, number> };

type Ctx = {
  ready: boolean; signedIn: boolean; me?: Me; meError?: string; isDemo: boolean;
  loginDemo: (a: string) => Promise<void>; logout: () => Promise<void>; refreshMe: () => void;
};
const AuthCtx = createContext<Ctx>(null as unknown as Ctx);
export const useSession = () => useContext(AuthCtx);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const clerk = useClerkAuth();
  const [demoToken, setDemoToken] = useState<string | null | undefined>(undefined);

  useEffect(() => { storage.secureGet<string | null>("vrd_token", null).then((t) => setDemoToken(t ?? null)); }, []);

  setTokenGetter(async () => demoToken ?? (clerk.isSignedIn ? await clerk.getToken() : null));

  const ready = demoToken !== undefined && clerk.isLoaded;
  const signedIn = !!demoToken || !!clerk.isSignedIn;
  const meQ = useQuery({ queryKey: ["me", demoToken, clerk.isSignedIn], queryFn: () => api<Me>("/me"), enabled: ready && signedIn, retry: 1 });

  const loginDemo = useCallback(async (account: string) => {
    const r = await api<{ token: string }>("/auth/demo-login", { method: "POST", body: { account } });
    queryClient.clear();
    await storage.secureSet("vrd_token", r.token);
    setDemoToken(r.token);
  }, []);

  const logout = useCallback(async () => {
    await unregisterPush();
    await storage.secureRemove("vrd_token");
    setDemoToken(null);
    if (clerk.isSignedIn) await clerk.signOut();
    queryClient.clear();
  }, [clerk]);

  useEffect(() => {
    // Expired demo token -> sign out cleanly
    if ((meQ.error as any)?.status === 401 && demoToken) logout();
  }, [meQ.error, demoToken, logout]);

  return (
    <AuthCtx.Provider value={{ ready, signedIn, me: meQ.data, meError: meQ.error ? String((meQ.error as Error).message) : undefined,
      isDemo: !!demoToken, loginDemo, logout, refreshMe: () => meQ.refetch() }}>
      {children}
    </AuthCtx.Provider>
  );
}
