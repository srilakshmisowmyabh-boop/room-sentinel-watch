import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { claimViewerSession } from "@/lib/viewers.functions";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/viewer-confirmation")({
  head: () => ({
    meta: [
      { title: "Confirm Viewer email — SENSE GUARD" },
      { name: "description", content: "Confirm your email address to finish signing in to SENSE GUARD." },
      { property: "og:title", content: "Confirm Viewer email — SENSE GUARD" },
      { property: "og:description", content: "Finish your secure SENSE GUARD Viewer sign-in." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ViewerConfirmation,
});

function ViewerConfirmation() {
  const [message, setMessage] = useState("Confirming your email…");
  const [failed, setFailed] = useState(false);
  const claim = useServerFn(claimViewerSession);
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    let running = false;
    const finish = async () => {
      if (running) return;
      running = true;
      const { data: { session }, error } = await supabase.auth.getSession();
      if (error || !session) {
        running = false;
        if (active) { setFailed(true); setMessage("This email link is invalid or has expired. Request a new sign-in link."); }
        return;
      }
      try {
        const result = await claim();
        if (!result.ok) {
          if (active) { setFailed(true); setMessage(result.message); }
          return;
        }
        if (active) {
          window.dispatchEvent(new Event("senseguard-membership-updated"));
          setMessage("Email confirmed. Opening your dashboard…");
          await navigate({ to: "/dashboard" });
        }
      } catch {
        if (active) { setFailed(true); setMessage("Unable to finish sign-in. Please request a new email link."); }
      }
    };
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" && session) void finish();
    });
    void finish();
    return () => { active = false; data.subscription.unsubscribe(); };
  }, [claim, navigate]);

  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <div className="glass space-y-4 p-6 md:p-8">
        <h1 className="text-2xl font-semibold">Viewer email confirmation</h1>
        <p className={failed ? "text-sm text-danger" : "text-sm text-muted-foreground"} aria-live="polite">{message}</p>
        {failed && <Button asChild variant="outline"><Link to="/login">Return to sign in</Link></Button>}
      </div>
    </div>
  );
}