import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const m = vi.hoisted(() => ({
  fetchMFAPreference: vi.fn(),
  setUpTOTP: vi.fn(),
  verifyTOTPSetup: vi.fn(),
  updateMFAPreference: vi.fn(),
  getCurrentUser: vi.fn(),
}));
vi.mock("@/lib/cognito", () => m);

import { TwoStepSetup } from "./TwoStepSetup";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const onDone = vi.fn();

const flush = () => act(async () => { await Promise.resolve(); });
const q = (s: string) => host.querySelector(s) as HTMLElement | null;
const byText = (t: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(t)) as HTMLButtonElement;

async function render() {
  await act(async () => {
    root.render(<TwoStepSetup variant="onboarding" onDone={onDone} />);
  });
  await flush();
}

async function chooseAuthenticator() {
  await act(async () => {
    (host.querySelectorAll('[role="radio"]')[1] as HTMLElement).click();
  });
  await act(async () => {
    byText("Set up authenticator app").click();
  });
  await flush();
}

async function typeCode(value: string) {
  const input = q('[data-field="totpCode"]') as HTMLInputElement;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    (q("form") as HTMLFormElement).dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  await flush();
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Object.values(m).forEach((f) => f.mockReset());
  onDone.mockReset();
  m.fetchMFAPreference.mockResolvedValue({ enabled: ["SMS"], preferred: "SMS" });
  m.getCurrentUser.mockResolvedValue({ username: "a@b.com" });
  m.setUpTOTP.mockResolvedValue({
    sharedSecret: "ABCDEFGHIJKLMNOP",
    getSetupUri: () => new URL("otpauth://totp/Dirxctional:a?secret=ABCDEFGHIJKLMNOP&issuer=Dirxctional"),
  });
  m.verifyTOTPSetup.mockResolvedValue(undefined);
  m.updateMFAPreference.mockResolvedValue(undefined);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe("TwoStepSetup", () => {
  it("defaults to Text message and makes no API call on confirm", async () => {
    await render();
    const radios = host.querySelectorAll('[role="radio"]');
    expect(radios[0].getAttribute("aria-checked")).toBe("true");
    expect(radios[1].getAttribute("aria-checked")).toBe("false");
    await act(async () => { byText("Continue with text messages").click(); });
    await flush();
    expect(m.updateMFAPreference).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalledWith("SMS");
  });

  it("choosing authenticator calls setUpTOTP and shows the secret", async () => {
    await render();
    await chooseAuthenticator();
    expect(m.setUpTOTP).toHaveBeenCalled();
    expect(q('[data-testid="totp-secret"]')?.textContent).toBe("ABCD EFGH IJKL MNOP");
    expect(q('[data-testid="totp-qr"] svg')).not.toBeNull();
  });

  it("5-digit code shows error summary and does not verify", async () => {
    await render();
    await chooseAuthenticator();
    await typeCode("12345");
    expect(m.verifyTOTPSetup).not.toHaveBeenCalled();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Fix these to continue");
    expect(q('[data-field="totpCode"]')?.getAttribute("aria-invalid")).toBe("true");
  });

  it("valid code verifies, sets preference, fires onDone(TOTP)", async () => {
    await render();
    await chooseAuthenticator();
    await typeCode("123456");
    expect(m.verifyTOTPSetup).toHaveBeenCalledWith({ code: "123456" });
    expect(m.updateMFAPreference).toHaveBeenCalledWith({ totp: "PREFERRED", sms: "ENABLED" });
    expect(onDone).toHaveBeenCalledWith("TOTP");
  });

  it("CodeMismatchException shows the mismatch message", async () => {
    m.verifyTOTPSetup.mockRejectedValue({ name: "CodeMismatchException" });
    await render();
    await chooseAuthenticator();
    await typeCode("123456");
    expect(host.textContent).toContain("That code didn't match. Check the app shows Dirxctional");
    expect(onDone).not.toHaveBeenCalled();
  });
});
