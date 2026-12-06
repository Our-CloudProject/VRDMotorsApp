import React, { useCallback, useEffect, useRef } from "react";
import { View } from "react-native";
import { WebView } from "react-native-webview";
import { mapHtml, MapProps } from "./mapHtml";

export default function FleetMap({ data, onEvent, style, testID }: MapProps) {
  const ref = useRef<WebView>(null);
  const ready = useRef(false);
  const dataRef = useRef(data);
  const evRef = useRef(onEvent);
  dataRef.current = data;
  evRef.current = onEvent;
  const id = useRef(Math.random().toString(36).slice(2));

  const push = useCallback(() => {
    if (!ready.current) return;
    ref.current?.injectJavaScript(`window.__update && window.__update(${JSON.stringify({ ...dataRef.current, mapId: id.current })});true;`);
  }, []);
  useEffect(push, [data, push]);

  return (
    <View style={[{ overflow: "hidden" }, style]} testID={testID}>
      <WebView
        ref={ref}
        originWhitelist={["*"]}
        source={{ html: mapHtml, baseUrl: "https://vrdmotors.local" }}
        javaScriptEnabled
        domStorageEnabled
        style={{ flex: 1 }}
        onMessage={(e) => {
          try {
            const m = JSON.parse(e.nativeEvent.data);
            if (m.type === "ready") { ready.current = true; push(); } else evRef.current?.(m);
          } catch {}
        }}
      />
    </View>
  );
}
