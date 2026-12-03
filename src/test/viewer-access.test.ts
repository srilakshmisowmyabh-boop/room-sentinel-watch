import { describe, expect, it } from "vitest";
import {
  checkLockout,
  EMAIL_FAIL_LIMIT,
  hashViewerPassword,
  hashPasskey,
  IP_FAIL_LIMIT,
  LOCKOUT_WINDOW_MINUTES,
  ownerSignupFailureMessage,
  ownerSignupSchema,
  viewerAccessSchema,
  verifyViewerPassword,
} from "@/lib/viewer-schemas";

describe("Viewer guessing protection", () => {
  it("locks after 5 failed attempts for one email", () => expect(checkLockout(EMAIL_FAIL_LIMIT, 0)).toBe(true));
  it("allows up to 4 failed attempts for one email", () => expect(checkLockout(EMAIL_FAIL_LIMIT - 1, 0)).toBe(false));
  it("locks after 20 failed attempts from one IP", () => expect(checkLockout(0, IP_FAIL_LIMIT)).toBe(true));
  it("allows up to 19 failed attempts from one IP", () => expect(checkLockout(0, IP_FAIL_LIMIT - 1)).toBe(false));
  it("uses a 10-minute lockout window", () => expect(LOCKOUT_WINDOW_MINUTES).toBe(10));
});

describe("Account forms", () => {
  it("requires a viewer passkey of at least 8 characters for the Owner sign-up", () => {
    expect(ownerSignupSchema.safeParse({ name: "Owner", email: "owner@example.com", password: "valid-password", viewerPassword: "" }).success).toBe(false);
    expect(ownerSignupSchema.safeParse({ name: "Owner", email: "owner@example.com", password: "valid-password", viewerPassword: "short" }).success).toBe(false);
    expect(ownerSignupSchema.safeParse({ name: "Owner", email: "owner@example.com", password: "valid-password", viewerPassword: "long-enough" }).success).toBe(true);
  });
  it("requires the account ID, name, email and Viewer password", () => {
    expect(viewerAccessSchema.safeParse({ accountId: "SG-12345", name: "Ada", email: "ada@example.com", viewerPassword: "" }).success).toBe(false);
    expect(viewerAccessSchema.safeParse({ accountId: "SG-12345", name: "Ada", email: "ada@example.com", viewerPassword: "viewer-password" }).success).toBe(true);
    expect(viewerAccessSchema.safeParse({ accountId: "12345", name: "Ada", email: "ada@example.com", viewerPassword: "viewer-password" }).success).toBe(false);
  });
  it("hashes passkeys using SHA-256 rather than storing plaintext", async () =>
    expect(await hashPasskey("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"));
  it("stores Viewer passwords as salted PBKDF2 hashes and rejects mismatches", async () => {
    const stored = await hashViewerPassword("viewer-password");
    expect(stored).toMatch(/^pbkdf2-sha256\$600000\$/);
    expect(stored).not.toContain("viewer-password");
    expect(await verifyViewerPassword("viewer-password", stored, null)).toBe(true);
    expect(await verifyViewerPassword("wrong-password", stored, null)).toBe(false);
  });
  it("keeps migrated accounts able to verify their old Viewer credential until rotated", async () => {
    const legacy = await hashPasskey("legacy-passkey");
    expect(await verifyViewerPassword("legacy-passkey", null, legacy)).toBe(true);
    expect(await verifyViewerPassword("wrong-password", null, legacy)).toBe(false);
  });
});

describe("Owner signup errors", () => {
  it("identifies an email that is already registered", () => {
    expect(ownerSignupFailureMessage({ code: "email_exists", message: "User already registered" }))
      .toBe("This email is already in use. Please sign in or use a different email.");
  });
  it("explains weak password rejection", () => {
    expect(ownerSignupFailureMessage({ code: "weak_password", message: "Password should be stronger" }))
      .toBe("The password is too weak. Use at least 8 characters and choose a different password.");
  });
  it("explains signup rate limits", () => {
    expect(ownerSignupFailureMessage({ status: 429, message: "Too many requests" }))
      .toBe("Too many account creation attempts. Please wait a few minutes and try again.");
  });
});
