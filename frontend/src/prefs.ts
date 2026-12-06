import { useSyncExternalStore } from "react";
import { storage } from "@/src/utils/storage";
import { setColorScheme } from "@/src/theme";

export type Prefs = { lang: "en" | "hi" | "mr"; theme: "system" | "light" | "dark"; layer: "satellite" | "street" };

export function createStore<T>(initial: T) {
  let state = initial;
  const ls = new Set<() => void>();
  return {
    get: () => state,
    set: (p: Partial<T>) => { state = { ...state, ...p }; ls.forEach((l) => l()); },
    subscribe: (l: () => void) => { ls.add(l); return () => { ls.delete(l); }; },
  };
}

const prefsStore = createStore<Prefs>({ lang: "en", theme: "light", layer: "satellite" });

export function usePrefs() {
  return useSyncExternalStore(prefsStore.subscribe, prefsStore.get, prefsStore.get);
}

export function setPrefs(p: Partial<Prefs>) {
  prefsStore.set(p);
  if (p.theme) setColorScheme(p.theme === "system" ? null : p.theme);
  storage.setItem("vrd_prefs", JSON.stringify(prefsStore.get()));
}

export async function loadPrefs() {
  const raw = await storage.getItem<string | null>("vrd_prefs", null);
  const saved = raw ? (JSON.parse(raw) as Partial<Prefs>) : {};
  setPrefs({ ...prefsStore.get(), ...saved });
}
