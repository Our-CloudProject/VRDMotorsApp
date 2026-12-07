// Centralized translations. Add pa / ta / te by adding a dictionary with the same keys.
import { usePrefs } from "./prefs";

const en = {
  home: "Home", map: "Map", work: "Work", alerts: "Alerts", more: "More",
  tagline: "Smart Farming. Connected Tractors.", demoMode: "DEMO MODE", offline: "Offline", online: "Online",
  lastSync: "Last sync", totalTractors: "Total tractors", activeField: "Active in field", idle: "Idle",
  chargingParked: "Charging / parked", criticalAlerts: "Critical alerts", fleet: "Fleet", recentAlerts: "Recent alerts",
  todaySummary: "Today's work summary", workingHours: "Working hours", acres: "Acres (est.)", distance: "Distance",
  speed: "Speed", battery: "Battery SoC", auxVoltage: "Aux 12V", gps: "GPS accuracy", signal: "Signal", lastUpdate: "Last update",
  notAvailable: "Not Available", stale: "STALE", simulated: "SIMULATED", live: "LIVE", estimated: "ESTIMATED",
  plots: "Farm plots & geofences", rentals: "Rentals & invoices", devices: "Hardware devices", settings: "Settings",
  simulator: "Simulator controls", signOut: "Sign out", playback: "Route playback", hours: "Work hours",
  play: "Play", pause: "Pause", startShift: "Start shift", endShift: "End shift", sos: "SOS",
  markAllRead: "Mark all read", acknowledge: "Acknowledge", viewOnMap: "View on map", all: "All",
  language: "Language", theme: "Theme", save: "Save", cancel: "Cancel", delete: "Delete", create: "Create",
  status: "Status", ignition: "Ignition", motor: "Motor", implement: "Implement", currentPlot: "Current plot",
  locate: "Locate", walkTo: "Walk to tractor", history: "Work history", lock: "Lock (simulated)", unlock: "Unlock (simulated)",
  audio: "Audio monitoring", coverage: "Coverage", remaining: "Remaining", duration: "Shift duration", exportCsv: "Export CSV",
  daily: "Daily", weekly: "Weekly", monthly: "Monthly", shiftHistory: "Operator shift history", myRentals: "My rentals",
  co2Saved: "CO₂ saved", fuelSavings: "Fuel cost savings", offlineUnknown: "Offline / unknown",
  working: "Working", charging: "Charging", parked: "Parked", critical: "Critical", unknown: "Unknown",
};
type Dict = typeof en;

const hi: Dict = {
  home: "होम", map: "नक्शा", work: "काम", alerts: "अलर्ट", more: "अधिक",
  tagline: "स्मार्ट खेती. जुड़े ट्रैक्टर.", demoMode: "डेमो मोड", offline: "ऑफ़लाइन", online: "ऑनलाइन",
  lastSync: "अंतिम सिंक", totalTractors: "कुल ट्रैक्टर", activeField: "खेत में सक्रिय", idle: "निष्क्रिय",
  chargingParked: "चार्जिंग / पार्क", criticalAlerts: "गंभीर अलर्ट", fleet: "बेड़ा", recentAlerts: "हाल के अलर्ट",
  todaySummary: "आज के काम का सारांश", workingHours: "काम के घंटे", acres: "एकड़ (अनुमान)", distance: "दूरी",
  speed: "गति", battery: "बैटरी SoC", auxVoltage: "सहायक 12V", gps: "GPS सटीकता", signal: "सिग्नल", lastUpdate: "अंतिम अपडेट",
  notAvailable: "उपलब्ध नहीं", stale: "पुराना", simulated: "सिम्युलेटेड", live: "लाइव", estimated: "अनुमानित",
  plots: "खेत प्लॉट और जियोफेंस", rentals: "किराया और चालान", devices: "हार्डवेयर उपकरण", settings: "सेटिंग्स",
  simulator: "सिम्युलेटर नियंत्रण", signOut: "साइन आउट", playback: "रूट प्लेबैक", hours: "काम के घंटे",
  play: "चलाएँ", pause: "रोकें", startShift: "शिफ्ट शुरू करें", endShift: "शिफ्ट समाप्त करें", sos: "SOS",
  markAllRead: "सभी पढ़े गए", acknowledge: "स्वीकार करें", viewOnMap: "नक्शे पर देखें", all: "सभी",
  language: "भाषा", theme: "थीम", save: "सहेजें", cancel: "रद्द करें", delete: "हटाएँ", create: "बनाएँ",
  status: "स्थिति", ignition: "इग्निशन", motor: "मोटर", implement: "उपकरण", currentPlot: "वर्तमान प्लॉट",
  locate: "खोजें", walkTo: "ट्रैक्टर तक पैदल", history: "काम का इतिहास", lock: "लॉक (सिम्युलेटेड)", unlock: "अनलॉक (सिम्युलेटेड)",
  audio: "ऑडियो निगरानी", coverage: "कवरेज", remaining: "शेष", duration: "शिफ्ट अवधि", exportCsv: "CSV निर्यात",
  daily: "दैनिक", weekly: "साप्ताहिक", monthly: "मासिक", shiftHistory: "ऑपरेटर शिफ्ट इतिहास", myRentals: "मेरे किराये",
  co2Saved: "CO₂ बचत", fuelSavings: "ईंधन लागत बचत", offlineUnknown: "ऑफ़लाइन / अज्ञात",
  working: "काम पर", charging: "चार्जिंग", parked: "पार्क", critical: "गंभीर", unknown: "अज्ञात",
};

const mr: Dict = {
  home: "मुख्य", map: "नकाशा", work: "काम", alerts: "सूचना", more: "अधिक",
  tagline: "स्मार्ट शेती. जोडलेले ट्रॅक्टर.", demoMode: "डेमो मोड", offline: "ऑफलाइन", online: "ऑनलाइन",
  lastSync: "शेवटचे सिंक", totalTractors: "एकूण ट्रॅक्टर", activeField: "शेतात सक्रिय", idle: "निष्क्रिय",
  chargingParked: "चार्जिंग / पार्क", criticalAlerts: "गंभीर सूचना", fleet: "ताफा", recentAlerts: "अलीकडील सूचना",
  todaySummary: "आजच्या कामाचा सारांश", workingHours: "कामाचे तास", acres: "एकर (अंदाज)", distance: "अंतर",
  speed: "वेग", battery: "बॅटरी SoC", auxVoltage: "सहायक 12V", gps: "GPS अचूकता", signal: "सिग्नल", lastUpdate: "शेवटचे अपडेट",
  notAvailable: "उपलब्ध नाही", stale: "जुने", simulated: "सिम्युलेटेड", live: "लाइव्ह", estimated: "अंदाजित",
  plots: "शेत प्लॉट व जिओफेन्स", rentals: "भाडे व बीजक", devices: "हार्डवेअर उपकरणे", settings: "सेटिंग्ज",
  simulator: "सिम्युलेटर नियंत्रण", signOut: "साइन आउट", playback: "मार्ग प्लेबॅक", hours: "कामाचे तास",
  play: "सुरू", pause: "थांबवा", startShift: "शिफ्ट सुरू करा", endShift: "शिफ्ट संपवा", sos: "SOS",
  markAllRead: "सर्व वाचले", acknowledge: "मान्य करा", viewOnMap: "नकाशावर पहा", all: "सर्व",
  language: "भाषा", theme: "थीम", save: "जतन करा", cancel: "रद्द करा", delete: "हटवा", create: "तयार करा",
  status: "स्थिती", ignition: "इग्निशन", motor: "मोटर", implement: "अवजार", currentPlot: "सध्याचा प्लॉट",
  locate: "शोधा", walkTo: "ट्रॅक्टरकडे चाला", history: "कामाचा इतिहास", lock: "लॉक (सिम्युलेटेड)", unlock: "अनलॉक (सिम्युलेटेड)",
  audio: "ऑडिओ देखरेख", coverage: "कव्हरेज", remaining: "उर्वरित", duration: "शिफ्ट कालावधी", exportCsv: "CSV निर्यात",
  daily: "दैनिक", weekly: "साप्ताहिक", monthly: "मासिक", shiftHistory: "ऑपरेटर शिफ्ट इतिहास", myRentals: "माझी भाडी",
  co2Saved: "CO₂ बचत", fuelSavings: "इंधन खर्च बचत", offlineUnknown: "ऑफलाइन / अज्ञात",
  working: "काम सुरू", charging: "चार्जिंग", parked: "पार्क", critical: "गंभीर", unknown: "अज्ञात",
};

export const LANGS = [
  { code: "en", label: "English" }, { code: "hi", label: "हिन्दी" }, { code: "mr", label: "मराठी" },
] as const;
export const FUTURE_LANGS = ["ਪੰਜਾਬੀ", "தமிழ்", "తెలుగు"];
const dicts: Record<string, Dict> = { en, hi, mr };
export type TKey = keyof Dict;

export function useT() {
  const { lang } = usePrefs();
  const d = dicts[lang] ?? en;
  return (k: TKey) => d[k] ?? en[k];
}
