import { useEffect, useMemo, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Icon } from "@/components/ui/icon";
import { signUp, signIn, confirmSignIn } from "@/lib/cognito";
import { TwoStepSetup } from "@/components/auth/TwoStepSetup";
import { classifyCognitoError, nextInviteStep } from "@/lib/signInSteps";
import { toast } from "@/hooks/use-toast";
import { AsYouType, parsePhoneNumberFromString } from "libphonenumber-js";
import { Checkbox } from "@/components/ui/checkbox";
import { AuthShell } from "@/components/AuthShell";
import { FormErrorSummary } from "@/components/ui/FormErrorSummary";
import { focusFirstError, passwordHints } from "@/lib/formErrors";

const API_BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";

type PageState = "loading" | "valid" | "not_found" | "expired" | "error";

interface InviteResponse {
  clinic_name?: string;
  clinic_id?: string;
}

interface PolicyVersions {
  tos_version: string;
  privacy_version: string;
}


const NPI = /^\d{10}$/;

type InviteStep = "form" | "code" | "setup";
const RESEND_SECONDS = 30;

const FIELD_ORDER = [
  "email",
  "firstName",
  "lastName",
  "phone",
  "npi",
  "password",
  "confirmPassword",
  "consent",
  "form",
];

const FIELD_LABELS: Record<string, string> = {
  email: "Email",
  firstName: "First name",
  lastName: "Last name",
  phone: "Phone number",
  npi: "NPI",
  password: "Password",
  confirmPassword: "Confirm password",
  consent: "Terms and privacy",
  form: "Account",
};

function formatPhoneInput(value: string) {
  // Strip non-digits, drop leading 1 country code if present, cap at 10 digits
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("1") && digits.length > 10) digits = digits.slice(1);
  digits = digits.slice(0, 10);
  return new AsYouType("US").input(digits);
}

function toE164US(value: string): string | null {
  const parsed = parsePhoneNumberFromString(value, "US");
  if (parsed && parsed.isValid() && parsed.country === "US") {
    return parsed.number; // E.164, e.g. +12141234567
  }
  return null;
}

function checkPasswordPolicy(pw: string) {
  return {
    length: pw.length >= 12,
    upper: /[A-Z]/.test(pw),
    lower: /[a-z]/.test(pw),
    number: /\d/.test(pw),
    symbol: /[^A-Za-z0-9]/.test(pw),
  };
}

export default function AcceptInvite() {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();

  const [state, setState] = useState<PageState>("loading");
  const [clinicName, setClinicName] = useState("");
  const [clinicId, setClinicId] = useState("");

  const [email, setEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [npi, setNpi] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);

  const [policyVersions, setPolicyVersions] = useState<PolicyVersions | null>(null);
  const [tosAccepted, setTosAccepted] = useState(false);
  const [privacyAcknowledged, setPrivacyAcknowledged] = useState(false);

  const [step, setStep] = useState<InviteStep>("form");
  const [codeKind, setCodeKind] = useState<"sms" | "totp">("sms");
  const [smsCode, setSmsCode] = useState("");
  const [codeErrors, setCodeErrors] = useState<Record<string, string>>({});
  const [verifying, setVerifying] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const policy = useMemo(() => checkPasswordPolicy(password), [password]);

  useEffect(() => {
    if (!token) {
      setState("not_found");
      return;
    }
    fetch(`${API_BASE_URL}/invites/${token}`)
      .then(async (res) => {
        if (res.ok) {
          const data: InviteResponse = await res.json();
          setClinicName(data.clinic_name || "");
          setClinicId(data.clinic_id || "");
          setState("valid");
        } else if (res.status === 404) {
          setState("not_found");
        } else if (res.status === 410) {
          setState("expired");
        } else {
          setState("error");
        }
      })
      .catch(() => setState("error"));
  }, [token]);

  useEffect(() => {
    fetch(`${API_BASE_URL}/policies/current`)
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then((data: PolicyVersions) => setPolicyVersions(data))
      .catch(() => {
        // Non-fatal; button stays disabled until policies load.
      });
  }, []);

  const validate = () => {
    const e: Record<string, string> = {};
    const trimmedEmail = email.trim();
    if (!trimmedEmail) e.email = "Email is required.";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail))
      e.email = "Enter a valid email address.";

    if (!firstName.trim()) e.firstName = "First name is required.";
    if (!lastName.trim()) e.lastName = "Last name is required.";

    if (!phone.trim()) e.phone = "Phone number is required.";
    else if (!toE164US(phone))
      e.phone = "Enter a valid US phone number, e.g. (214) 123-4567.";

    if (npi.trim() && !NPI.test(npi.trim()))
      e.npi = "NPI must be exactly 10 digits.";

    if (!password) e.password = "Password is required.";
    else if (
      !policy.length ||
      !policy.upper ||
      !policy.lower ||
      !policy.number ||
      !policy.symbol
    )
      e.password = passwordHints(password).join(". ") + ".";

    if (confirmPassword !== password)
      e.confirmPassword = "Passwords do not match.";

    if (!clinicId) e.form = "Missing clinic information. Refresh and try again.";

    setErrors(e);
    if (Object.keys(e).length > 0) focusFirstError(e, FIELD_ORDER);
    return Object.keys(e).length === 0;
  };

  const handleSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setSubmitAttempted(true);
    if (!validate() || !token) return;
    if (!policyVersions) {
      const next = { form: "Loading policy versions, please wait a moment." };
      setErrors(next);
      focusFirstError(next, FIELD_ORDER);
      return;
    }
    if (!tosAccepted || !privacyAcknowledged) {
      const next = {
        consent: "Tick both boxes to accept the Terms of Service and acknowledge the Privacy Policy.",
      };
      setErrors(next);
      focusFirstError(next, FIELD_ORDER);
      return;
    }

    setSubmitting(true);
    try {
      await signUp({
        username: email.trim(),
        password,
        options: {
          userAttributes: {
            email: email.trim(),
            given_name: firstName.trim(),
            family_name: lastName.trim(),
            phone_number: toE164US(phone) || "",
            "custom:role": "clinic_user",
            "custom:clinic_id": clinicId,
            "custom:npi": npi.trim(),
          },
          // Pre-SignUp Lambda reads validationData to verify the invite token.
          validationData: {
            invite_token: token,
          },
        },
      });

      // Pre-SignUp Lambda auto-confirms; sign in immediately.
      try {
        const result = await signIn({
          username: email.trim(),
          password,
        });
        sessionStorage.setItem("pendingInviteToken", token);
        sessionStorage.setItem(
          "pendingInviteConsent",
          JSON.stringify({
            tos_accepted: true,
            tos_version: policyVersions.tos_version,
            privacy_acknowledged: true,
            privacy_version: policyVersions.privacy_version,
          })
        );
        const next = nextInviteStep(result);
        if (next === "done") {
          setPassword("");
          setConfirmPassword("");
          navigate("/", { replace: true });
        } else if (next === "sms" || next === "totp") {
          setCodeKind(next);
          setCooldown(next === "sms" ? RESEND_SECONDS : 0);
          setStep("code");
        } else {
          throw new Error("Unexpected sign-in step");
        }
      } catch (signInErr) {
        console.error("Auto sign-in failed after signup", (signInErr as { name?: string })?.name);
        toast({
          title: "Account created — please log in to continue",
        });
        navigate("/login", { replace: true });
      }
    } catch (err: unknown) {
      const error = err as { name?: string; message?: string };
      let message = error.message || "Sign-up failed. Please try again.";
      if (error.name === "UsernameExistsException") {
        message = "An account with this email already exists. Try logging in.";
      } else if (error.name === "InvalidPasswordException") {
        message = "Password does not meet the policy. See requirements below.";
      } else if (error.name === "InvalidParameterException") {
        message = error.message || "One of the fields is invalid.";
      } else if (error.name === "UserLambdaValidationException") {
        message =
          "This invite could not be verified. It may have expired or already been used.";
      }
      const next = { form: message };
      setErrors(next);
      focusFirstError(next, FIELD_ORDER);
    } finally {
      setSubmitting(false);
    }
  };

  const phoneLast4 = (toE164US(phone) ?? "").slice(-4);

  const handleVerify = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!/^\d{6}$/.test(smsCode)) {
      const next = { smsCode: "Enter the 6-digit code." };
      setCodeErrors(next);
      focusFirstError(next, ["smsCode"]);
      return;
    }
    setCodeErrors({});
    setVerifying(true);
    try {
      const result = await confirmSignIn({ challengeResponse: smsCode });
      if (result?.isSignedIn === true) {
        setPassword("");
        setConfirmPassword("");
        setSmsCode("");
        if (codeKind === "totp") navigate("/", { replace: true });
        else setStep("setup");
      } else {
        throw new Error("Unexpected sign-in step");
      }
    } catch (err) {
      const kind = classifyCognitoError(err);
      const message =
        kind === "mismatch"
          ? codeKind === "totp"
            ? "That code didn't match. Type the newest code from your authenticator app."
            : "That code didn't match. Type the newest code we texted you."
          : kind === "rate"
            ? "Too many attempts. Wait a minute and try again."
            : kind === "expired"
              ? "That code expired. Tap 'Send a new code'."
              : "Something went wrong. Try again.";
      const next = { smsCode: message };
      setCodeErrors(next);
      focusFirstError(next, ["smsCode"]);
    } finally {
      setVerifying(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0) return;
    setCooldown(RESEND_SECONDS);
    setCodeErrors({});
    try {
      await signIn({ username: email.trim(), password });
    } catch (err) {
      const kind = classifyCognitoError(err);
      const next = {
        smsCode:
          kind === "rate"
            ? "Too many attempts. Wait a minute and try again."
            : "We couldn't send a new code. Try again in a moment.",
      };
      setCodeErrors(next);
      focusFirstError(next, ["smsCode"]);
    }
  };

  return (
    <AuthShell top>
            {state === "loading" && (
              <div className="flex flex-col items-center gap-3 py-8">
                <Icon name="spinner" size={24} className="animate-spin text-primary" />
                <p className="text-sm text-muted-foreground">Validating invite…</p>
              </div>
            )}

            {state === "valid" && step === "code" && (
              <form onSubmit={handleVerify} className="space-y-5" noValidate>
                <div>
                  <h1 className="au-h" data-sm="">
                    {codeKind === "totp"
                      ? "Enter the 6-digit code from your authenticator app"
                      : "Enter the code we texted you"}
                  </h1>
                  {codeKind === "sms" && (
                    <p className="au-lede">
                      We sent a 6-digit code to the number ending in {phoneLast4}.
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="invite-sms-code">6-digit code</Label>
                  <Input
                    id="invite-sms-code"
                    data-field="smsCode"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={smsCode}
                    onChange={(e) => setSmsCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    aria-invalid={!!codeErrors.smsCode}
                  />
                  {codeErrors.smsCode && (
                    <p className="text-xs text-destructive">{codeErrors.smsCode}</p>
                  )}
                </div>
                <FormErrorSummary errors={codeErrors} labels={{ smsCode: "Code" }} order={["smsCode"]} />
                <Button type="submit" className="au-cta" size="lg" disabled={verifying}>
                  {verifying ? (
                    <>
                      <Icon name="spinner" className="mr-2 animate-spin" />
                      Verifying…
                    </>
                  ) : (
                    "Verify and continue"
                  )}
                </Button>
                {codeKind === "sms" && (
                  <p className="text-sm text-muted-foreground text-center">
                    <button
                      type="button"
                      onClick={handleResend}
                      disabled={cooldown > 0}
                      className="au-link disabled:opacity-60"
                    >
                      {cooldown > 0 ? `Send a new code (${cooldown}s)` : "Send a new code"}
                    </button>
                  </p>
                )}
              </form>
            )}

            {state === "valid" && step === "setup" && (
              <TwoStepSetup
                variant="onboarding"
                onDone={() => navigate("/", { replace: true })}
                onSkip={() => navigate("/", { replace: true })}
              />
            )}

            {state === "valid" && step === "form" && (
              <form onSubmit={handleSubmit} className="space-y-5" noValidate>
                <div>
                  <h1 className="au-h" data-sm="">
                    You've been invited to join {clinicName || "your clinic"}
                  </h1>
                  <p className="au-lede">
                    Create your account to manage specialty referrals.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="invite-email">
                    Email <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="invite-email"
                    data-field="email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    aria-invalid={!!errors.email}
                  />
                  {errors.email && (
                    <p className="text-xs text-destructive">{errors.email}</p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="invite-first">
                      First name <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="invite-first"
                    data-field="firstName"
                      required
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      aria-invalid={!!errors.firstName}
                    />
                    {errors.firstName && (
                      <p className="text-xs text-destructive">{errors.firstName}</p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="invite-last">
                      Last name <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="invite-last"
                    data-field="lastName"
                      required
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      aria-invalid={!!errors.lastName}
                    />
                    {errors.lastName && (
                      <p className="text-xs text-destructive">{errors.lastName}</p>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="invite-phone">
                    Phone number <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="invite-phone"
                    data-field="phone"
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(formatPhoneInput(e.target.value))}
                    placeholder="(214) 123-4567"
                    aria-invalid={!!errors.phone}
                  />
                  <p
                    className={`text-xs ${errors.phone ? "text-destructive" : "text-muted-foreground"}`}
                  >
                    {errors.phone || "US phone number"}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="invite-npi">
                    NPI (optional — physicians and NPs only)
                  </Label>
                  <Input
                    id="invite-npi"
                    data-field="npi"
                    inputMode="numeric"
                    value={npi}
                    onChange={(e) => setNpi(e.target.value.replace(/\D/g, "").slice(0, 10))}
                    placeholder="10-digit NPI"
                    aria-invalid={!!errors.npi}
                  />
                  {errors.npi && (
                    <p className="text-xs text-destructive">{errors.npi}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="invite-password">
                    Password <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="invite-password"
                    data-field="password"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    aria-invalid={!!errors.password}
                  />
                  {errors.password && (
                    <p className="text-xs font-medium text-destructive">{errors.password}</p>
                  )}
                  <ul className="text-xs space-y-0.5 mt-1">
                    <PolicyItem ok={policy.length} flag={submitAttempted} label="At least 12 characters" />
                    <PolicyItem ok={policy.upper} flag={submitAttempted} label="One uppercase letter" />
                    <PolicyItem ok={policy.lower} flag={submitAttempted} label="One lowercase letter" />
                    <PolicyItem ok={policy.number} flag={submitAttempted} label="One number" />
                    <PolicyItem ok={policy.symbol} flag={submitAttempted} label="One symbol" />
                  </ul>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="invite-confirm">
                    Confirm password <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="invite-confirm"
                    data-field="confirmPassword"
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    aria-invalid={!!errors.confirmPassword}
                  />
                  {errors.confirmPassword && (
                    <p className="text-xs text-destructive">{errors.confirmPassword}</p>
                  )}
                </div>

                <div
                  className={`au-consent${errors.consent ? " rounded-md border border-destructive bg-destructive/10 p-3" : ""}`}
                  data-field="consent"
                  tabIndex={-1}
                >
                  <label htmlFor="invite-tos">
                    <Checkbox
                      id="invite-tos"
                      checked={tosAccepted}
                      onCheckedChange={(v) => setTosAccepted(v === true)}
                    />
                    <span>
                      I have read and agree to the{" "}
                      <a href="/terms" target="_blank" rel="noopener noreferrer">
                        Terms of Service
                      </a>
                      {policyVersions && ` (version ${policyVersions.tos_version})`}
                      , including the limitations of liability, mass arbitration procedures, and
                      the disclaimer regarding AI-extracted data.
                    </span>
                  </label>
                  <label htmlFor="invite-privacy">
                    <Checkbox
                      id="invite-privacy"
                      checked={privacyAcknowledged}
                      onCheckedChange={(v) => setPrivacyAcknowledged(v === true)}
                    />
                    <span>
                      I have read and acknowledge the{" "}
                      <a href="/privacy" target="_blank" rel="noopener noreferrer">
                        Privacy Policy
                      </a>
                      {policyVersions && ` (version ${policyVersions.privacy_version})`}{" "}
                      and understand how Dirxctional handles personal information and PHI.
                    </span>
                  </label>
                </div>

                <FormErrorSummary errors={errors} labels={FIELD_LABELS} order={FIELD_ORDER} />

                <Button
                  type="submit"
                  className="au-cta"
                  size="lg"
                  disabled={submitting || !policyVersions}
                >
                  {submitting ? (
                    <>
                      <Icon name="spinner" className="mr-2 animate-spin" />
                      Creating account…
                    </>
                  ) : (
                    "Create Account"
                  )}
                </Button>

                {!policyVersions && (
                  <p className="text-xs text-muted-foreground text-center">
                    Loading policy versions…
                  </p>
                )}
                {policyVersions && (!tosAccepted || !privacyAcknowledged) && (
                  <p className="text-xs text-muted-foreground text-center">
                    Please review and accept the Terms of Service and Privacy Policy to continue.
                  </p>
                )}

                <p className="text-sm text-muted-foreground text-center">
                  Already have an account?{" "}
                  <button
                    type="button"
                    onClick={() => navigate("/login")}
                    className="au-link"
                  >
                    Log in
                  </button>
                </p>
              </form>
            )}

            {state === "not_found" && (
              <div className="space-y-5">
                <h1 className="au-h" data-sm="">Invite not found</h1>
                <p className="au-lede">
                  We couldn't find this invite. Please check the link and try again.
                </p>
                <Button variant="outline" onClick={() => navigate("/login")}>
                  Go to Login
                </Button>
              </div>
            )}

            {state === "expired" && (
              <div className="space-y-5">
                <h1 className="au-h" data-sm="">
                  This invite has expired or been used. Please ask your admin for a new one.
                </h1>
                <Button variant="outline" onClick={() => navigate("/login")}>
                  Go to Login
                </Button>
              </div>
            )}

            {state === "error" && (
              <div className="space-y-5">
                <h1 className="au-h" data-sm="">Something went wrong</h1>
                <p className="au-lede">Please try again later.</p>
                <Button variant="outline" onClick={() => navigate("/login")}>
                  Go to Login
                </Button>
              </div>
            )}
    </AuthShell>
  );
}

function PolicyItem({ ok, flag, label }: { ok: boolean; flag: boolean; label: string }) {
  const tone = ok
    ? "text-foreground"
    : flag
      ? "text-destructive font-semibold"
      : "text-muted-foreground";
  return (
    <li className={`flex items-center gap-1.5 ${tone}`}>
      {ok ? (
        <Icon name="check" size={14} className="text-primary" />
      ) : (
        <Icon name="close" size={14} />
      )}
      <span>{label}</span>
    </li>
  );
}
