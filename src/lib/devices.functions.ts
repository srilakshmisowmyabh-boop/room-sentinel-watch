import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

export const removeDevice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ deviceId: z.string().trim().min(1).max(64) }).parse(input))
  .handler(async ({ data, context }) => {
    const [{ data: isOwner, error: roleError }, { data: accountId, error: accountError }] = await Promise.all([
      context.supabase.rpc("has_role", { _user_id: context.userId, _role: "owner" }),
      context.supabase.rpc("current_account_id"),
    ]);
    if (roleError || accountError || !isOwner || typeof accountId !== "string" || !accountId) {
      return { ok: false as const, message: "Only the account Owner can remove devices." };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: device, error: lookupError } = await supabaseAdmin
      .from("devices")
      .select("status")
      .eq("id", data.deviceId)
      .eq("account_id", accountId)
      .maybeSingle();
    if (lookupError || !device || device.status === "removed") {
      return { ok: false as const, message: "This device is unavailable in your account." };
    }

    const { error: updateError } = await supabaseAdmin
      .from("devices")
      .update({ status: "removed" })
      .eq("id", data.deviceId)
      .eq("account_id", accountId);
    if (updateError) return { ok: false as const, message: "Unable to remove the device. Please try again." };

    const { error: keyError } = await supabaseAdmin.from("device_keys").delete().eq("device_id", data.deviceId);
    if (keyError) {
      await supabaseAdmin.from("devices").update({ status: device.status }).eq("id", data.deviceId).eq("account_id", accountId);
      return { ok: false as const, message: "Unable to revoke this device's pairing key. Please try again." };
    }

    return { ok: true as const };
  });