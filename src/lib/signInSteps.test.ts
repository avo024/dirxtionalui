import { describe, expect, it } from "vitest";
import { classifyCognitoError, nextInviteStep } from "./signInSteps";

describe("nextInviteStep", () => {
  it("signed in -> done", () => expect(nextInviteStep({ isSignedIn: true })).toBe("done"));
  it("sms", () =>
    expect(
      nextInviteStep({ isSignedIn: false, nextStep: { signInStep: "CONFIRM_SIGN_IN_WITH_SMS_CODE" } }),
    ).toBe("sms"));
  it("totp", () =>
    expect(
      nextInviteStep({ isSignedIn: false, nextStep: { signInStep: "CONFIRM_SIGN_IN_WITH_TOTP_CODE" } }),
    ).toBe("totp"));
  it("other -> fallback", () =>
    expect(nextInviteStep({ isSignedIn: false, nextStep: { signInStep: "RESET_PASSWORD" } })).toBe("fallback"));
  it("nullish -> fallback", () => expect(nextInviteStep(undefined)).toBe("fallback"));
});

describe("classifyCognitoError", () => {
  it("maps names", () => {
    expect(classifyCognitoError({ name: "CodeMismatchException" })).toBe("mismatch");
    expect(classifyCognitoError({ name: "ExpiredCodeException" })).toBe("expired");
    expect(classifyCognitoError({ name: "NotAuthorizedException", message: "Session expired" })).toBe("expired");
    expect(classifyCognitoError({ name: "NotAuthorizedException", message: "Access Token does not have required scopes" })).toBe("scope");
    expect(classifyCognitoError({ name: "LimitExceededException" })).toBe("rate");
    expect(classifyCognitoError(new Error("x"))).toBe("other");
  });
});
