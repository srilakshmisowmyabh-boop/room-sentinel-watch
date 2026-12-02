import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { createClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import {
  attemptKeyHash,
  checkLockout,
  hashViewerPassword,
  hashPasskey,
  LOCKOUT_MESSAGE,
  LOCKOUT_WINDOW_MINUTES,
  ownerSignupSchema,
  ownerSignupFailureMessage,
  viewerAccessSchema,
  viewerPasswordSchema,
  verifyViewerPassword,
} from "./viewer-schemas";

function randomAccountId(): string {
  const sample = crypto.getRandomValues(new Uint32Array(1));
  return `SG-${String((sample[0] ?? 0) % 100_000).padStart(5, "0")}`;
}

function publishableFetch(key: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined);
    if (init?.headers) new Headers(init.headers).forEach((value, name) => headers.set(name, value));
    if (key.startsWith("sb_") && headers.get("Authorization") === `Bearer ${key}`) headers.delete("Authorization");
    headers.set("apikey", key);
    return fetch(input, { ...init, headers });
  };
}

async function currentAccountId(supabase: any): Promise<string> {
  const { data, error } = await supabase.rpc("current_account_id");
  if (error || typeof data !== "string" || !data) throw new Error("Unable to load this account.");
  return data;
}

// Public signup creates a new, isolated Owner account every time.
export const registerOwner = createServerFn({ method: "POST" })
  .validator((input: unknown) => ownerSignupSchema.parse(input))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let accountId: string | null = null;
    let createdUserId: string | null = null;
    let stage = "prepare_viewer_password";
    const logFailure = (error: unknown) => {
      const record = typeof error === "object" && error !== null ? error as Record<string, unknown> : {};
      const code = typeof record.code === "string" ? record.code : undefined;
      const status = typeof record.status === "number" ? record.status : undefined;
      const message = typeof record.message === "string" ? record.message : typeof error === "string" ? error : "";
      const safeMessage = message.split(data.email).join("[email]").slice(0, 200);
      console.error("[owner-signup]", { stage, code, status, message: safeMessage });
    };
    const cleanPartialRegistration = async () => {
      if (createdUserId) {
        const { error } = await supabaseAdmin.auth.admin.deleteUser(createdUserId);
        if (error) console.error("[owner-signup] cleanup_auth_user_failed", { code: error.code });
      }
      if (accountId) {
        const { error } = await supabaseAdmin.from("accounts").delete().eq("account_id", accountId);
        if (error) console.error("[owner-signup] cleanup_account_failed", { code: error.code });
      }
    };

    try {
      const passwordHash = await hashViewerPassword(data.viewerPassword);
      stage = "insert_account";
      for (let attempt = 0; attempt < 20; attempt += 1) {
        const candidate = randomAccountId();
        const { error } = await supabaseAdmin.from("accounts").insert({ account_id: candidate, viewer_password_hash_v2: passwordHash });
        if (!error) { accountId = candidate; break; }
        if (error.code !== "23505") {
          logFailure(error);
          return { ok: false as const, message: ownerSignupFailureMessage(error) };
        }
      }
      if (!accountId) {
        const error = new Error("Unable to assign an account ID after repeated collisions.");
        logFailure(error);
        return { ok: false as const, message: "Unable to assign an account ID. Please try again." };
      }

      stage = "create_owner_auth_user";
      const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
        email: data.email,
        password: data.password,
        email_confirm: true,
        user_metadata: { display_name: data.name },
        app_metadata: { account_id: accountId, account_role: "owner" },
      });
      if (error || !created.user) {
        const failure = error ?? new Error("The authentication service did not return a user.");
        logFailure(failure);
        await cleanPartialRegistration();
        return { ok: false as const, message: ownerSignupFailureMessage(failure) };
      }
      createdUserId = created.user.id;

      stage = "create_account_data";
      const devices = [1, 2, 3].map((node) => ({
        id: `${accountId}-ESP32-${node}`,
        name: `ESP32-${node}`,
        room: "Living Room",
        status: "offline",
        uptime_seconds: 0,
        account_id: accountId,
      }));
      const [{ error: settingsError }, { error: securityError }, { error: devicesError }] = await Promise.all([
        supabaseAdmin.from("settings").insert({ account_id: accountId }),
        supabaseAdmin.from("security_state").insert({ account_id: accountId }),
        supabaseAdmin.from("devices").insert(devices),
      ]);
      const setupError = settingsError ?? securityError ?? devicesError;
      if (setupError) {
        logFailure(setupError);
        await cleanPartialRegistration();
        return { ok: false as const, message: ownerSignupFailureMessage(setupError) };
      }

      stage = "record_owner_registration";
      await supabaseAdmin.rpc("write_activity", {
        _actor: created.user.id, _action: "owner_registered", _old: null,
        _new: { account_id: accountId, name: data.name, email: data.email }, _name: data.name, _email: data.email, _role: "owner",
      });
      return { ok: true as const, message: "Owner account created.", accountId };
    } catch (error) {
      logFailure(error);
      try {
        await cleanPartialRegistration();
      } catch (cleanupError) {
        logFailure(cleanupError);
      }
      return { ok: false as const, message: ownerSignupFailureMessage(error) };
    }
  });

// The account password is checked before a mailbox link is sent. No sign-in
// token is returned to the browser; the Viewer must open the email link.
export const viewerAccess = createServerFn({ method: "POST" })
  .validator((input: unknown) => viewerAccessSchema.parse(input))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const email = data.email;
    const req = getRequest();
    const ip = (req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0] ?? "unknown").trim();
    const [emailKey, ipKey] = await Promise.all([
      attemptKeyHash(`email:${data.accountId}:${email}`),
      attemptKeyHash(`ip:${ip}`),
    ]);
    const since = new Date(Date.now() - LOCKOUT_WINDOW_MINUTES * 60_000).toISOString();
    const attempts = (scope: string, key: string) =>
      supabaseAdmin.from("auth_attempts").select("id", { count: "exact", head: true }).eq("scope", scope).eq("key_hash", key).gte("created_at", since);
    const [{ count: emailFails }, { count: ipFails }] = await Promise.all([attempts("email", emailKey), attempts("ip", ipKey)]);
    if (checkLockout(emailFails ?? 0, ipFails ?? 0)) return { ok: false as const, message: LOCKOUT_MESSAGE };

    let validAccountId: string | null = null;
    const fail = async (message: string, logAttempt: boolean) => {
      if (logAttempt) {
        await supabaseAdmin.from("auth_attempts").insert([{ scope: "email", key_hash: emailKey }, { scope: "ip", key_hash: ipKey }]);
        await supabaseAdmin.rpc("write_activity", {
          _actor: null as unknown as string, _action: "viewer_signin_failed", _old: null,
          _new: { ...(validAccountId ? { account_id: validAccountId } : {}), reason: message },
          _name: data.name, _email: email, _role: "viewer",
        });
      }
      return { ok: false as const, message };
    };

    const { data: account } = await supabaseAdmin.from("accounts")
      .select("account_id,viewer_password_hash,viewer_password_hash_v2")
      .eq("account_id", data.accountId).maybeSingle();
    if (!account || !await verifyViewerPassword(data.viewerPassword, account.viewer_password_hash_v2, account.viewer_password_hash)) {
      return fail("Invalid account ID or Viewer password.", true);
    }
    validAccountId = account.account_id;

    const { data: found, error: lookupError } = await supabaseAdmin.rpc("auth_user_by_email", { _email: email });
    if (lookupError) return { ok: false as const, message: "Unable to start Viewer verification. Please try again." };
    const existing = found?.[0];
    let userId: string;
    let createdForVerification = false;
    if (existing?.id) {
      const { data: roles, error: roleError } = await supabaseAdmin.from("user_roles")
        .select("account_id,role,revoked_at").eq("user_id", existing.id);
      const role = roles?.[0];
      if (roleError || !role || role.role !== "viewer" || role.account_id !== account.account_id || role.revoked_at) {
        return fail("This email cannot access that account.", true);
      }
      const { data: viewer, error: viewerError } = await supabaseAdmin.from("viewer_accounts")
        .select("blocked_at").eq("user_id", existing.id).eq("account_id", account.account_id).maybeSingle();
      if (viewerError) return { ok: false as const, message: "Unable to start Viewer verification. Please try again." };
      if (viewer?.blocked_at) return fail("This Viewer account is blocked by the Owner.", false);
      userId = existing.id;
    } else {
      const passwordBytes = crypto.getRandomValues(new Uint8Array(32));
      const internalPassword = Array.from(passwordBytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
      const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
        email, password: internalPassword, email_confirm: false,
        user_metadata: { display_name: data.name },
        app_metadata: { account_id: account.account_id, account_role: "viewer" },
      });
      if (error || !created.user) return fail("This email cannot access that account.", true);
      userId = created.user.id;
      createdForVerification = true;
    }

    const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
    const pendingData = { account_id: account.account_id, user_id: userId, display_name: data.name, expires_at: expiresAt, created_at: new Date().toISOString() };
    const { data: pending, error: updatePendingError } = await supabaseAdmin.from("pending_viewer_logins")
      .update({ display_name: data.name, expires_at: expiresAt, created_at: pendingData.created_at })
      .eq("user_id", userId).is("consumed_at", null).select("id").maybeSingle();
    if (updatePendingError) return { ok: false as const, message: "Unable to start Viewer verification. Please try again." };
    if (!pending) {
      const { error: insertPendingError } = await supabaseAdmin.from("pending_viewer_logins").insert(pendingData);
      if (insertPendingError) return { ok: false as const, message: "Unable to start Viewer verification. Please try again." };
    }

    let emailRedirectTo: string;
    try { emailRedirectTo = new URL("/viewer-confirmation", req.url).toString(); }
    catch { return { ok: false as const, message: "Unable to start Viewer verification. Please try again." }; }
    const supabaseUrl = process.env["SUPABASE_URL"];
    const publishableKey = process.env["SUPABASE_PUBLISHABLE_KEY"];
    if (!supabaseUrl || !publishableKey) {
      await supabaseAdmin.from("pending_viewer_logins").update({ consumed_at: new Date().toISOString() })
        .eq("user_id", userId).is("consumed_at", null);
      if (createdForVerification) await supabaseAdmin.auth.admin.deleteUser(userId);
      return { ok: false as const, message: "Unable to send the verification email. Please try again." };
    }
    const emailAuth = createClient(supabaseUrl, publishableKey, {
      global: { fetch: publishableFetch(publishableKey) },
      auth: { storage: undefined, persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { error: emailError } = await emailAuth.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false, emailRedirectTo },
    });
    if (emailError) {
      await supabaseAdmin.from("pending_viewer_logins").update({ consumed_at: new Date().toISOString() })
        .eq("user_id", userId).is("consumed_at", null);
      if (createdForVerification) await supabaseAdmin.auth.admin.deleteUser(userId);
      return { ok: false as const, message: "Unable to send the verification email. Please try again." };
    }

    return { ok: true as const, message: "Check your email for a one-time sign-in link." };
  });

// Called only after Supabase has verified the Viewer email link.
export const claimViewerSession = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const sessionId = context.claims["session_id"];
  if (typeof sessionId !== "string" || !sessionId) throw new Error("No session found.");
  const { data: claimed, error } = await context.supabase.rpc("claim_viewer_session", { _session_id: sessionId });
  if (error || !claimed) return { ok: false as const, message: "This verification link is invalid or expired." };
  return { ok: true as const };
});

export const recordOwnerSignIn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const { data: isOwner } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "owner" });
  if (!isOwner) return { ok: true };
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  await supabaseAdmin.rpc("write_activity", { _actor: context.userId, _action: "owner_signin", _old: null, _new: null });
  return { ok: true };
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function requireOwner(supabase: any, userId: string) {
  const { data: owner, error } = await supabase.rpc("has_role", { _user_id: userId, _role: "owner" });
  if (error || !owner) throw new Error("Only the Owner can do this.");
}

export const viewerPasswordStatus = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  await requireOwner(context.supabase, context.userId);
  const accountId = await currentAccountId(context.supabase);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.from("accounts")
    .select("viewer_password_hash,viewer_password_hash_v2").eq("account_id", accountId).single();
  if (error) throw new Error("Unable to load Viewer access settings.");
  return { accountId, set: !!(data.viewer_password_hash_v2 || data.viewer_password_hash) };
});

export const listViewers = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  await requireOwner(context.supabase, context.userId);
  const accountId = await currentAccountId(context.supabase);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("viewer_accounts")
    .select("user_id,name,email,first_sign_in_at,last_sign_in_at,blocked_at")
    .eq("account_id", accountId)
    .order("first_sign_in_at", { ascending: true });
  if (error) throw new Error("Unable to load viewers.");
  return data;
});

export const setViewerBlocked = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ userId: z.string().uuid(), blocked: z.boolean() }).parse(input))
  .handler(async ({ data, context }) => {
    await requireOwner(context.supabase, context.userId);
    const accountId = await currentAccountId(context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: viewer, error } = await supabaseAdmin.from("viewer_accounts")
      .select("name,email").eq("user_id", data.userId).eq("account_id", accountId).single();
    if (error) throw new Error("Unable to update the viewer.");
    if (data.blocked) {
      const { error: membershipError } = await supabaseAdmin.rpc("set_viewer_blocked", {
        _account_id: accountId, _user_id: data.userId, _blocked: true,
      });
      if (membershipError) throw new Error("Unable to update the viewer.");
      const { error: authError } = await supabaseAdmin.auth.admin.updateUserById(data.userId, { ban_duration: "876000h" });
      if (authError) throw new Error("Unable to update the viewer.");
    } else {
      const { error: authError } = await supabaseAdmin.auth.admin.updateUserById(data.userId, { ban_duration: "none" });
      if (authError) throw new Error("Unable to update the viewer.");
      const { error: membershipError } = await supabaseAdmin.rpc("set_viewer_blocked", {
        _account_id: accountId, _user_id: data.userId, _blocked: false,
      });
      if (membershipError) throw new Error("Unable to update the viewer.");
    }
    await supabaseAdmin.rpc("write_activity", {
      _actor: context.userId, _action: data.blocked ? "viewer_blocked" : "viewer_unblocked",
      _old: { blocked: !data.blocked }, _new: { account_id: accountId, blocked: data.blocked, viewer: viewer.name, email: viewer.email },
    });
    return { ok: true };
  });

export const setViewerPassword = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ password: viewerPasswordSchema }).parse(input))
  .handler(async ({ data, context }) => {
    await requireOwner(context.supabase, context.userId);
    const accountId = await currentAccountId(context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.rpc("rotate_viewer_password", {
      _account_id: accountId, _password_hash: await hashViewerPassword(data.password),
    });
    if (error) throw new Error("Unable to save the Viewer password.");
    await supabaseAdmin.rpc("write_activity", {
      _actor: context.userId, _action: "viewer_password_changed", _old: null,
      _new: { account_id: accountId, viewers_signed_out: true },
    });
    return { ok: true };
  });

export const listActivity = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  await requireOwner(context.supabase, context.userId);
  const { data, error } = await context.supabase.from("activity_log").select("*").order("created_at", { ascending: false }).limit(500);
  if (error) throw new Error("Only the Owner can read the activity log.");
  return data;
});
