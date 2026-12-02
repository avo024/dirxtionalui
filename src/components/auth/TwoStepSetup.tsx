import { useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Icon } from "@/components/ui/icon";
import { FormErrorSummary } from "@/components/ui/FormErrorSummary";
import { focusFirstError } from "@/lib/formErrors";
import { classifyCognitoError } from "@/lib/signInSteps";
import {
  fetchMFAPreference,
  getCurrentUser,
  setUpTOTP,
  updateMFAPreference,
  verifyTOTPSetup,
} from "@/lib/cognito";

type Method = "SMS" | "TOTP";

interface TwoStepSetupProps {
  onDone: (method: Method) => void;
  onSkip?: () => void;
  variant: "onboarding" | "settings";
}

const FIELD_ORDER = ["totpCode"];
const FIELD_LABELS: Record<string, string> = { totpCode: "6-digit code" };

const OPTIONS: { value: Method; title: string; body: string; recommended?: boolean }[] = [
  {
    value: "SMS",
    title: "Text message",
    body: "We text a 6-digit code to your phone each time you sign in.",
    recommended: true,
  },
  {
    value: "TOTP",
    title: "Authenticator app",
    body: "Use an app such as Google Authenticator, Microsoft Authenticator or Authy. Works without phone signal.",
  },
];

function groupSecret(secret: string) {
  return secret.replace(/\s+/g, "").replace(/(.{4})/g, "$1 ").trim();
}

export function TwoStepSetup({ onDone, onSkip, variant }: TwoStepSetupProps) {
  const [current, setCurrent] = useState<Method | null>(null);
  const [choice, setChoice] = useState<Method>("SMS");
  const [phase, setPhase] = useState<"choose" | "totp">("choose");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    fetchMFAPreference()
      .then((p) => {
        if (!alive.current) return;
        const m: Method = p?.preferred === "TOTP" ? "TOTP" : "SMS";
        setCurrent(m);
        setChoice(m);
      })
      .catch(() => {
        if (alive.current) setCurrent("SMS");
      });
    return () => {
      alive.current = false;
    };
  }, []);

  const fail = (err: unknown, field?: string) => {
    const kind = classifyCognitoError(err);
    console.error("Two-step sign-in change failed:", (err as { name?: string })?.name ?? "unknown");
    if (kind === "scope") {
      setNotice(
        "To change this setting, sign out and sign back in, then try again. If it still doesn't work, contact support.",
      );
      return;
    }
    const message =
      kind === "mismatch"
        ? "That code didn't match. Check the app shows Dirxctional and type the newest 6-digit code."
        : kind === "rate"
          ? "Too many attempts. Wait a minute and try again."
          : "Something went wrong. Try again.";
    if (field) {
      const next = { [field]: message };
      setErrors(next);
      focusFirstError(next, FIELD_ORDER);
    } else {
      setNotice(message);
    }
  };

  const confirmChoice = async () => {
    setNotice("");
    setErrors({});
    setBusy(true);
    try {
      if (choice === "SMS") {
        if (current === "TOTP") {
          await updateMFAPreference({ sms: "PREFERRED", totp: "NOT_PREFERRED" });
        }
        onDone("SMS");
        return;
      }
      const details = await setUpTOTP();
      let label = "account";
      try {
        const u = await getCurrentUser();
        label = u.signInDetails?.loginId || u.username || label;
      } catch {
        /* label stays generic */
      }
      setSetup({
        secret: details.sharedSecret,
        uri: details.getSetupUri("Dirxctional", label).toString(),
      });
      setPhase("totp");
    } catch (err) {
      fail(err);
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const submitCode = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setNotice("");
    if (!/^\d{6}$/.test(code)) {
      const next = { totpCode: "Enter the 6 digits shown in your authenticator app." };
      setErrors(next);
      focusFirstError(next, FIELD_ORDER);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      await verifyTOTPSetup({ code });
      await updateMFAPreference({ totp: "PREFERRED", sms: "ENABLED" });
      onDone("TOTP");
    } catch (err) {
      fail(err, "totpCode");
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const copySecret = async () => {
    if (!setup) return;
    try {
      await navigator.clipboard.writeText(setup.secret);
      setCopied(true);
      setTimeout(() => alive.current && setCopied(false), 2000);
    } catch {
      /* user can still select the text */
    }
  };

  const heading = variant === "onboarding" ? "How do you want to get your sign-in code?" : "Two-step sign-in";

  return (
    <div className="space-y-5">
      <div>
        <h2 className="au-h" data-sm="">{heading}</h2>
        {variant === "settings" && current && (
          <p className="au-lede">
            Current method: {current === "TOTP" ? "Authenticator app" : "Text message"}
          </p>
        )}
      </div>

      {notice && (
        <div role="alert" className="rounded-md border border-destructive border-l-4 bg-destructive/10 p-4 text-sm text-destructive">
          {notice}
        </div>
      )}

      {phase === "choose" && (
        <>
          <div role="radiogroup" aria-label="Sign-in code method" className="space-y-3">
            {OPTIONS.map((o) => {
              const selected = choice === o.value;
              return (
                <button
                  key={o.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setChoice(o.value)}
                  onKeyDown={(e) => {
                    if (["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft"].includes(e.key)) {
                      e.preventDefault();
                      setChoice(o.value === "SMS" ? "TOTP" : "SMS");
                    }
                  }}
                  className={`w-full rounded-lg border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    selected ? "border-primary bg-primary/5" : "border-border hover:bg-muted"
                  }`}
                >
                  <span className="flex items-center gap-2 font-semibold text-foreground">
                    {selected && <Icon name="check-circle" size={16} className="text-primary" />}
                    {o.title}
                    {o.recommended && (
                      <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                        Recommended
                      </span>
                    )}
                  </span>
                  <span className="mt-1 block text-sm text-muted-foreground">{o.body}</span>
                </button>
              );
            })}
          </div>
          <div className="flex flex-col gap-2">
            <Button type="button" size="lg" className="au-cta" onClick={confirmChoice} disabled={busy || !current}>
              {busy ? <Icon name="spinner" className="mr-2 animate-spin" /> : null}
              {choice === "SMS" ? (variant === "onboarding" ? "Use text messages" : "Use text message") : "Set up authenticator app"}
            </Button>
            {variant === "onboarding" && (
              <Button type="button" variant="ghost" onClick={() => (onSkip ? onSkip() : onDone("SMS"))} disabled={busy}>
                Keep text messages
              </Button>
            )}
          </div>
        </>
      )}

      {phase === "totp" && setup && (
        <form onSubmit={submitCode} className="space-y-5" noValidate>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-foreground">
            <li>Open your authenticator app.</li>
            <li>Scan this code.</li>
            <li>Type the 6-digit code the app shows.</li>
          </ol>
          <div className="flex justify-center">
            <div className="rounded-md bg-white p-3" data-testid="totp-qr">
              <QRCodeSVG value={setup.uri} size={176} bgColor="#ffffff" fgColor="#000000" />
            </div>
          </div>
          <div className="space-y-1.5">
            <p className="text-sm text-muted-foreground">Can't scan? Enter this key instead</p>
            <div className="flex items-center gap-2">
              <code className="select-all rounded bg-muted px-2 py-1 font-mono text-sm break-all" data-testid="totp-secret">
                {groupSecret(setup.secret)}
              </code>
              <Button type="button" variant="outline" size="sm" onClick={copySecret}>
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="totp-code">6-digit code</Label>
            <Input
              id="totp-code"
              data-field="totpCode"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              aria-invalid={!!errors.totpCode}
            />
            {errors.totpCode && <p className="text-xs text-destructive">{errors.totpCode}</p>}
          </div>
          <FormErrorSummary errors={errors} labels={FIELD_LABELS} order={FIELD_ORDER} />
          <div className="flex flex-col gap-2">
            <Button type="submit" size="lg" className="au-cta" disabled={busy}>
              {busy ? <Icon name="spinner" className="mr-2 animate-spin" /> : null}
              Verify and turn on
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setPhase("choose");
                setCode("");
                setErrors({});
                setNotice("");
              }}
              disabled={busy}
            >
              Back
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
