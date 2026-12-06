import { useEffect } from "react";
import { BASE, getToken } from "@/src/api";
import { queryClient } from "@/src/query-client";

/** Real-time updates over WebSocket; screens also poll (fallback) via react-query refetchInterval. */
export function useLiveUpdates(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let ws: WebSocket | null = null;
    let closed = false;
    let retry: any;
    let last = 0;
    const connect = async () => {
      const tok = await getToken();
      if (!tok || closed) return;
      ws = new WebSocket(`${BASE.replace(/^http/, "ws")}/ws?token=${encodeURIComponent(tok)}`);
      ws.onmessage = (e) => {
        try {
          const m = JSON.parse(String(e.data));
          const n = Date.now();
          if (m.type === "alert") {
            queryClient.invalidateQueries({ queryKey: ["alerts"] });
            queryClient.invalidateQueries({ queryKey: ["unread"] });
          }
          if (n - last > 2000) { last = n; queryClient.invalidateQueries({ queryKey: ["dashboard"] }); }
        } catch {}
      };
      ws.onclose = () => { if (!closed) retry = setTimeout(connect, 5000); };
    };
    connect();
    return () => { closed = true; clearTimeout(retry); ws?.close(); };
  }, [enabled]);
}
