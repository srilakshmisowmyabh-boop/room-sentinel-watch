import { z } from "zod";

export const viewerNameSchema = z.string().trim().min(1, "Name is required.").max(60, "Name must be 60 characters or fewer.");
export const emailSchema = z.string().trim().email("Enter a valid email address.").max(255).toLowerCase();
export const passwordSchema = z.string().min(8, "Password must be at least 8 characters.").max(128);
export const viewerPasswordSchema = passwordSchema;

export const ownerSignupSchema = z.object({
  name: viewerNameSchema,
  email: emailSchema,
  password: passwordSchema,
  viewerPassword: viewerPasswordSchema,
});

export function ownerSignupFailureMessage(error: unknown): string {
  const record = typeof error === "object" && error !== null ? error as Record<string, unknown> : {};
  const message = typeof error === "string" ? error : typeof record.message === "string" ? record.message : "";
  const code = typeof record.code === "string" ? record.code : "";
  const status = typeof record.status === "number" ? record.status : undefined;
  const details = [message, code, typeof record.error_description === "string" ? record.error_description : ""]
    .join(" ")
    .toLowerCase();

  if (status === 429 || /rate.?limit|too many|over_email_send_rate_limit|request limit/.test(details)) {
    return "Too many account creation attempts. Please wait a few minutes and try again.";
  }
  if (/email_exists|already registered|already exists|user already|email.*already in use/.test(details)) {
    return "This email is already in use. Please sign in or use a different email.";
  }
  if (/weak_password|password.*weak|password.*short|password.*length|password should|password must/.test(details)) {
    return "The password is too weak. Use at least 8 characters and choose a different password.";
  }
  if (/invalid email|email address is invalid|email.*valid/.test(details)) {
    return "Enter a valid email address.";
  }
  if (/signup.*disabled|signups.*disabled|sign-up.*disabled/.test(details)) {
    return "Account creation is currently unavailable. Please try again later.";
  }
  return "Unable to complete account setup. Please try again shortly.";
}

export const viewerAccessSchema = z.object({
  accountId: z.string().trim().regex(/^SG-[0-9]{5}$/, "Enter a valid account ID."),
  name: viewerNameSchema,
  email: emailSchema,
  viewerPassword: viewerPasswordSchema,
});

// Guessing protection: lock after 5 failed attempts per email or 20 per IP
// within a 10-minute window; the lockout lasts for the remainder of the window.
export const EMAIL_FAIL_LIMIT = 5;
export const IP_FAIL_LIMIT = 20;
export const LOCKOUT_WINDOW_MINUTES = 10;
export const LOCKOUT_MESSAGE = "Too many failed attempts. Please try again in 10 minutes.";
const VIEWER_PASSWORD_ITERATIONS = 600_000;

export function checkLockout(emailFails: number, ipFails: number): boolean {
  return emailFails >= EMAIL_FAIL_LIMIT || ipFails >= IP_FAIL_LIMIT;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function fromHex(value: string): Uint8Array<ArrayBuffer> | null {
  if (!/^(?:[a-f0-9]{2})+$/i.test(value)) return null;
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    const byte = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
    if (!Number.isFinite(byte)) return null;
    bytes[index] = byte;
  }
  return bytes;
}

async function deriveViewerPassword(value: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(value), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations, hash: "SHA-256" }, key, 256);
  return toHex(new Uint8Array(bits));
}

export async function hashViewerPassword(value: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const digest = await deriveViewerPassword(value, salt, VIEWER_PASSWORD_ITERATIONS);
  return `pbkdf2-sha256$${VIEWER_PASSWORD_ITERATIONS}$${toHex(salt)}$${digest}`;
}

function equalHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return difference === 0;
}

export async function hashPasskey(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return toHex(new Uint8Array(digest));
}

export async function verifyViewerPassword(value: string, stored: string | null, legacyHash: string | null): Promise<boolean> {
  if (stored) {
    const parts = stored.split("$");
    const algorithm = parts[0];
    const iterationValue = Number(parts[1]);
    const saltText = parts[2];
    const expected = parts[3];
    if (algorithm !== "pbkdf2-sha256" || !Number.isInteger(iterationValue) || iterationValue < 100_000 || iterationValue > 1_000_000 || !saltText || !expected) return false;
    const salt = fromHex(saltText);
    if (!salt || salt.length !== 16 || !/^[a-f0-9]{64}$/i.test(expected)) return false;
    return equalHex(await deriveViewerPassword(value, salt, iterationValue), expected.toLowerCase());
  }
  if (!legacyHash || !/^[a-f0-9]{64}$/i.test(legacyHash)) return false;
  return equalHex(await hashPasskey(value), legacyHash.toLowerCase());
}

// Keys for attempt counters are salted hashes so raw emails/IPs are never stored.
export async function attemptKeyHash(value: string): Promise<string> {
  const secret = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.["VIEWER_CREDENTIAL_SECRET"] ?? "sense-guard";
  return hashPasskey(`${secret}:${value}`);
}
