import React, { useCallback, useEffect, useRef } from "react";
import { View } from "react-native";
import { mapHtml, MapProps } from "./mapHtml";

// Web preview: same Leaflet document hosted in an iframe (react-native-webview has no web support).
export default function FleetMap({ data, onEvent, style, testID }: MapProps) {
  const ref = useRef<any>(null);
  const ready = useRef(false);
  const dataRef = useRef(data);
  const evRef = useRef(onEvent);
  dataRef.current = data;
  evRef.current = onEvent;
  const id = useRef(Math.random().toString(36).slice(2));

  const push = useCallback(() => {
    const w = ref.current?.contentWindow;
    if (ready.current && w?.__update) w.__update(JSON.parse(JSON.stringify({ ...dataRef.current, mapId: id.current })));
  }, []);
  useEffect(push, [data, push]);

  useEffect(() => {
    const h = (e: MessageEvent) => {
      try {
        const m = typeof e.data === "string" ? JSON.parse(e.data) : null;
        if (m?.__vrd && m.mapId === id.current && m.type !== "ready") evRef.current?.(m);
      } catch {}
    };
    window.addEventListener("message", h);
    return () => window.removeEventListener("message", h);
  }, []);

  return (
    <View style={[{ overflow: "hidden" }, style]} testID={testID}>
      {React.createElement("iframe", {
        ref, srcDoc: mapHtml, title: "map", style: { border: 0, width: "100%", height: "100%" },
        onLoad: () => { ready.current = true; push(); },
      })}
    </View>
  );
}
