/** Maps an Amplify signIn/confirmSignIn result to the next in-page step on invite sign-up. */
export type InviteSignInStep = "done" | "sms" | "totp" | "fallback";

export function nextInviteStep(
  result: { isSignedIn?: boolean; nextStep?: { signInStep?: string } } | null | undefined,
): InviteSignInStep {
  if (!result) return "fallback";
  if (result.isSignedIn === true) return "done";
  switch (result.nextStep?.signInStep) {
    case "CONFIRM_SIGN_IN_WITH_SMS_CODE":
      return "sms";
    case "CONFIRM_SIGN_IN_WITH_TOTP_CODE":
      return "totp";
    default:
      return "fallback";
  }
}

export type CodeErrorKind = "mismatch" | "expired" | "rate" | "scope" | "other";

/** Classifies a Cognito error for plain-language messaging. Never inspects or logs codes. */
export function classifyCognitoError(err: unknown): CodeErrorKind {
  const e = err as { name?: string; message?: string } | null;
  const name = e?.name ?? "";
  if (name === "CodeMismatchException" || name === "EnableSoftwareTokenMFAException") return "mismatch";
  if (name === "LimitExceededException" || name === "TooManyRequestsException") return "rate";
  if (name === "NotAuthorizedException" && /scope/i.test(e?.message ?? "")) return "scope";
  if (name === "ExpiredCodeException" || name === "NotAuthorizedException") return "expired";
  return "other";
}
