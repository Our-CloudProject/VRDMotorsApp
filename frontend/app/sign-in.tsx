import React, { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useSignIn, useSignUp } from "@clerk/expo";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSession } from "@/src/auth";
import { useAuthConfig } from "@/src/components/AppHeader";
import { Badge, Btn, Card, Emblem, Field, toast } from "@/src/components/ui";
import { makeStyles } from "@/src/theme";
import { useT } from "@/src/i18n";

const RESEND_SECONDS = 30;
const DEMOS = [
  { key: "owner", label: "Farm Owner / Fleet Admin", who: "Rahul Patil", icon: "shield-account" },
  { key: "operator", label: "Tractor Operator", who: "Suresh Jadhav · VRD-EV-001", icon: "account-hard-hat" },
  { key: "customer", label: "Rental Customer", who: "Anil Shinde (read-only)", icon: "account-cash" },
  { key: "owner_b", label: "Tenant B Owner (isolation test)", who: "Meera Kulkarni · Greenfield", icon: "domain" },
] as const;

const toE164 = (p: string) => (p.trim().startsWith("+") ? "+" + p.replace(/\D/g, "") : "+91" + p.replace(/\D/g, "").slice(-10));

export default function SignInScreen() {
  const s = useStyles();
  const t = useT();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { loginDemo } = useSession();
  const cfg = useAuthConfig();
  const { signIn, errors: signInErrors, fetchStatus } = useSignIn();
  const { signUp, errors: signUpErrors } = useSignUp();
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [mode, setMode] = useState<"enter-phone" | "sign-in-code" | "sign-up-code">("enter-phone");
  const [message, setMessage] = useState("");
  const [resendIn, setResendIn] = useState(0);
  const [demoBusy, setDemoBusy] = useState<string | null>(null);
  const busy = fetchStatus === "fetching";
  const phoneNumber = toE164(phone);
  const goHome = () => router.replace("/");

  useEffect(() => {
    if (resendIn <= 0) return;
    const tm = setTimeout(() => setResendIn((x) => x - 1), 1000);
    return () => clearTimeout(tm);
  }, [resendIn]);

  const sendCode = async () => {
    setMessage("");
    const { error } = await signIn.create({ identifier: phoneNumber });
    if (!error) {
      await signIn.phoneCode.sendCode({ phoneNumber });
      setResendIn(RESEND_SECONDS);
      return setMode("sign-in-code");
    }
    if (error.errors?.[0]?.code === "form_identifier_not_found") {
      const up = await signUp.create({ phoneNumber });
      if (up.error) return setMessage(up.error.errors?.[0]?.longMessage ?? "Could not start sign-up.");
      await signUp.verifications.sendPhoneCode();
      setResendIn(RESEND_SECONDS);
      return setMode("sign-up-code");
    }
    setMessage(error.errors?.[0]?.longMessage ?? "Could not send a code to that number.");
  };

  const resendCode = async () => {
    if (resendIn > 0 || busy) return;
    setMessage("");
    const { error } = mode === "sign-in-code" ? await signIn.phoneCode.sendCode({ phoneNumber }) : await signUp.verifications.sendPhoneCode();
    if (error) return setMessage(error.errors?.[0]?.longMessage ?? "Could not send a new code yet. Try again shortly.");
    setResendIn(RESEND_SECONDS);
  };

  const verifyCode = async () => {
    setMessage("");
    if (mode === "sign-in-code") {
      const { error } = await signIn.phoneCode.verifyCode({ code });
      if (error) return setMessage("That code is not right. Try again.");
      if (signIn.status === "complete") await signIn.finalize({ navigate: goHome });
      return;
    }
    const { error } = await signUp.verifications.verifyPhoneCode({ code });
    if (error) return setMessage("That code is not right. Try again.");
    if (signUp.status === "complete") await signUp.finalize({ navigate: goHome });
  };

  const startOver = async () => {
    await signIn.reset();
    setCode("");
    setResendIn(0);
    setMode("enter-phone");
  };

  const demo = async (k: string) => {
    setDemoBusy(k);
    try { await loginDemo(k); } catch (e: any) { toast(e.message, "error"); } finally { setDemoBusy(null); }
  };

  const err = signInErrors?.fields?.identifier?.message ?? signInErrors?.fields?.code?.message ?? signUpErrors?.fields?.code?.message ?? message;

  return (
    <KeyboardAwareScrollView style={s.root} contentContainerStyle={[s.content, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]} keyboardShouldPersistTaps="handled" bottomOffset={24}>
      <View style={s.hero}>
        <Emblem size={64} />
        <Text style={s.brand} testID="sign-in-title">VRDMotors</Text>
        <Text style={s.tag}>{t("tagline")}</Text>
      </View>

      <Card>
        <Text style={s.h}>Sign in with your phone</Text>
        {mode === "enter-phone" ? (
          <>
            <Field label="Mobile number (+91 added automatically)" testID="phone-input" value={phone} onChangeText={setPhone}
              placeholder="98765 43210" keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" />
            <Btn testID="send-code-button" label={busy ? "Sending…" : "Send OTP"} icon="message-processing-outline" disabled={phone.replace(/\D/g, "").length < 10 || busy} onPress={sendCode} />
          </>
        ) : (
          <>
            <Text style={s.muted}>Enter the 6-digit code sent to {phoneNumber}</Text>
            <Field label="OTP code" testID="code-input" value={code} onChangeText={setCode} placeholder="123456" keyboardType="number-pad" autoComplete="sms-otp" textContentType="oneTimeCode" maxLength={6} />
            <Btn testID="verify-code-button" label={busy ? "Checking…" : "Verify"} disabled={code.length < 6 || busy} onPress={verifyCode} />
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Btn testID="resend-code-button" variant="outline" small style={{ flex: 1 }} label={resendIn > 0 ? `Resend in ${resendIn}s` : "Send a new code"} disabled={busy || resendIn > 0} onPress={resendCode} />
              <Btn testID="start-over-button" variant="ghost" small style={{ flex: 1 }} label="Use another number" onPress={startOver} />
            </View>
          </>
        )}
        {!!err && <Text testID="sign-in-error" style={s.err}>{err}</Text>}
        <Text style={s.muted}>New numbers get access once your fleet admin adds them under Settings → Users.</Text>
      </Card>

      {cfg.data?.demo_mode && (
        <Card testID="demo-accounts-card">
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={[s.h, { flex: 1 }]}>Demo accounts</Text>
            <Badge label="DEMO ONLY" tone="warning" />
          </View>
          <Text style={s.muted}>One-tap login for testing. Disabled automatically in production mode.</Text>
          {DEMOS.map((d) => (
            <View key={d.key} style={{ gap: 4 }}>
              <Btn testID={`demo-login-${d.key}`} variant={d.key === "owner" ? "primary" : "outline"} icon={d.icon as any} label={d.label} loading={demoBusy === d.key} onPress={() => demo(d.key)} />
              <Text style={[s.muted, { textAlign: "center" }]}>{d.who}</Text>
            </View>
          ))}
        </Card>
      )}
    </KeyboardAwareScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { paddingHorizontal: 20, gap: 16, width: "100%", maxWidth: 520, alignSelf: "center" },
  hero: { alignItems: "center", gap: 6, paddingVertical: 12 },
  brand: { fontSize: 32, fontWeight: "900", color: c.brandPrimary },
  tag: { fontSize: 15, color: c.muted, fontWeight: "600" },
  h: { fontSize: 18, fontWeight: "800", color: c.onSurface },
  muted: { fontSize: 13, color: c.muted },
  err: { color: c.error, fontWeight: "600" },
}));
