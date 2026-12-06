import { useSyncExternalStore } from "react";
import { storage } from "@/src/utils/storage";
import { createStore } from "@/src/prefs";

export const BASE = `${process.env.EXPO_PUBLIC_BACKEND_URL}/api`;

let tokenGetter: () => Promise<string | null> = async () => null;
export const setTokenGetter = (f: () => Promise<string | null>) => { tokenGetter = f; };
export const getToken = () => tokenGetter();

const netStore = createStore<{ online: boolean; lastSync: string | null; fromCache: boolean }>({ online: true, lastSync: null, fromCache: false });
export const useNet = () => useSyncExternalStore(netStore.subscribe, netStore.get, netStore.get);

export class ApiError extends Error {
  status: number;
  constructor(msg: string, status: number) { super(msg); this.status = status; }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = await tokenGetter();
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method: opts.method ?? "GET",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    netStore.set({ online: false });
    throw new ApiError("You are offline. Showing last synced data.", 0);
  }
  netStore.set({ online: true, lastSync: new Date().toISOString(), fromCache: false });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const j = await res.json();
      msg = typeof j.detail === "string" ? j.detail : Array.isArray(j.detail) ? j.detail.map((d: any) => d.msg).join(", ") : msg;
    } catch {}
    throw new ApiError(msg, res.status);
  }
  return res.json();
}

/** GET with offline cache (AsyncStorage → IndexedDB on web). Falls back to the last synced copy when offline. */
export async function cachedGet<T = any>(key: string, path: string): Promise<T> {
  try {
    const d = await api<T>(path);
    storage.setItem(`cache:${key}`, JSON.stringify({ at: new Date().toISOString(), d }));
    return d;
  } catch (e) {
    if (e instanceof ApiError && e.status === 0) {
      const raw = await storage.getItem<string | null>(`cache:${key}`, null);
      if (raw) {
        const c = JSON.parse(raw);
        netStore.set({ fromCache: true, lastSync: netStore.get().lastSync ?? c.at });
        return c.d as T;
      }
    }
    throw e;
  }
}

export async function fileUrl(path: string) {
  const t = await tokenGetter();
  return `${BASE}${path}${path.includes("?") ? "&" : "?"}token=${encodeURIComponent(t ?? "")}`;
}
