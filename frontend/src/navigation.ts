import { Platform, useWindowDimensions } from "react-native";

export const usesNativeTabs = Platform.OS === "ios" && parseInt(String(Platform.Version), 10) >= 26;
export const useIsWide = () => useWindowDimensions().width >= 900;
