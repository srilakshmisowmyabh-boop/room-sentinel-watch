import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Check, KeyRound, ShieldCheck, UserPlus, Users, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { SignalRings } from "@/components/site/primitives";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useGuard } from "@/lib/demo-store";
import { cn } from "@/lib/utils";
import { useServerFn } from "@tanstack/react-start";
import { recordOwnerSignIn, registerOwner, viewerAccess } from "@/lib/viewers.functions";
import { ownerSignupFailureMessage, ownerSignupSchema, viewerAccessSchema } from "@/lib/viewer-schemas";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: "Login — SENSE GUARD" },
      { name: "description", content: "Create an isolated SENSE GUARD account or sign in as an Owner or Viewer." },
      { property: "og:title", content: "Login — SENSE GUARD" },
      { property: "og:description", content: "Access your private SENSE GUARD account." },
    ],
  }),
  component: Login,
});

const input = "w-full rounded-xl border border-input bg-background/60 px-4 py-3 outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30";

function MatchMark({ value, match }: { value: string; match: string }) {
  if (!value) return null;
  return value === match
    ? <Check className="h-4 w-4 text-success" aria-label="Matches" />
    : <X className="h-4 w-4 text-danger" aria-label="Does not match" />;
}

function Login() {
  const [tab, setTab] = useState<"login" | "viewer" | "signup">("login");
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const g = useGuard();
  const nav = useNavigate();
  const register = useServerFn(registerOwner);
  const access = useServerFn(viewerAccess);
  const recordSignIn = useServerFn(recordOwnerSignIn);
  const [forgot, setForgot] = useState(false);
  const [chooser, setChooser] = useState(true);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [pass2, setPass2] = useState("");
  const [viewerPassword, setViewerPassword] = useState("");
  const [viewerPassword2, setViewerPassword2] = useState("");

  useEffect(() => { if (g.authReady && g.signedIn) nav({ to: "/dashboard" }); }, [g.authReady, g.signedIn, nav]);
  useEffect(() => {
    if (window.location.hash === "#signup") {
      setTab("signup");
      setChooser(false);
    } else if (window.location.hash === "#login") {
      setTab("login");
      setChooser(false);
    }
  }, []);

  const signupHints: [boolean, string][] = [
    [name.trim().length > 0, "Name entered"],
    [/^\S+@\S+\.\S+$/.test(email.trim()), "Valid email"],
    [pass.length >= 8, "Password has 8+ characters"],
    [pass2.length > 0 && pass2 === pass, "Passwords match"],
    [viewerPassword.length >= 8, "Viewer password has 8+ characters"],
    [viewerPassword2.length > 0 && viewerPassword2 === viewerPassword, "Viewer passwords match"],
  ];
  const signupReady = signupHints.every(([ok]) => ok);

  const onLogin = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email") ?? "").trim();
    const password = String(f.get("pass") ?? "");
    if (!email || !password) { setErr("Please enter your email and password."); return; }
    setErr(""); setNotice(""); setBusy(true);
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.user) { setBusy(false); setErr("Invalid email or password"); return; }
    const { data: roles, error: roleError } = await supabase.from("user_roles")
      .select("role").eq("user_id", data.user.id).eq("role", "owner").is("revoked_at", null);
    if (roleError || !roles?.length) {
      await supabase.auth.signOut({ scope: "local" });
      setBusy(false); setErr("Invalid email or password"); return;
    }
    setBusy(false);
    recordSignIn().catch(() => undefined);
    toast.success("Signed in");
    nav({ to: "/dashboard" });
  };

  const onForgot = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email") ?? "").trim();
    if (!email) { setErr("Enter your email."); return; }
    setErr(""); setBusy(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` });
    setBusy(false);
    if (error) { setErr("Unable to send a password reset link. Please try again."); return; }
    toast.success("If that email belongs to the Owner, a reset link is on its way.");
    setForgot(false);
  };

  const onViewer = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const parsed = viewerAccessSchema.safeParse({
      accountId: String(f.get("accountId") ?? ""),
      name: String(f.get("name") ?? ""),
      email: String(f.get("email") ?? ""),
      viewerPassword: String(f.get("viewerPassword") ?? ""),
    });
    if (!parsed.success) { setErr(parsed.error.issues[0]?.message ?? "Please check your details."); return; }
    setErr(""); setNotice(""); setBusy(true);
    try {
      const result = await access({ data: parsed.data });
      if (!result.ok) { setErr(result.message); return; }
      setNotice(result.message);
      toast.success("Check your email for the sign-in link");
    } catch { setErr("Unable to start Viewer verification. Please try again."); }
    finally { setBusy(false); }
  };

  const onSignup = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const parsed = ownerSignupSchema.safeParse({ name, email, password: pass, viewerPassword });
    if (!parsed.success) { setErr(parsed.error.issues[0]?.message ?? "Please check your details."); return; }
    if (pass !== pass2) { setErr("Passwords do not match."); return; }
    if (viewerPassword !== viewerPassword2) { setErr("Viewer passwords do not match."); return; }
    setErr(""); setNotice(""); setBusy(true);
    try {
      const result = await register({ data: parsed.data });
      if (!result.ok) { setErr(result.message); return; }
      const { error: signInError } = await supabase.auth.signInWithPassword({ email: parsed.data.email, password: pass });
      if (signInError) {
        setNotice(`Account created. Your account ID is ${result.accountId}. Sign in to continue.`);
        setTab("login");
        return;
      }
      recordSignIn().catch(() => undefined);
      toast.success(`Account created · ID ${result.accountId}`);
      nav({ to: "/dashboard" });
    } catch (error) { setErr(ownerSignupFailureMessage(error)); }
    finally { setBusy(false); }
  };

  const tabs = [
    ["login", "Owner", KeyRound],
    ["viewer", "Viewer", Users],
  ] as const;

  return (
    <div className="relative mx-auto grid min-h-[calc(100vh-4rem)] max-w-6xl items-center gap-10 px-4 py-12 md:px-6 lg:grid-cols-2">
      <Dialog open={chooser} onOpenChange={setChooser}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Welcome to SENSE GUARD</DialogTitle>
            <DialogDescription>Choose how you want to continue.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <button type="button" onClick={() => { setTab("signup"); setErr(""); setNotice(""); setForgot(false); setChooser(false); }} className="flex items-center justify-center gap-2 rounded-xl bg-brand py-3 font-semibold text-primary-foreground glow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><UserPlus className="h-4 w-4" />First-time user? Create account</button>
            <button type="button" onClick={() => { setTab("login"); setErr(""); setNotice(""); setChooser(false); }} className="flex items-center justify-center gap-2 rounded-xl border border-border py-3 font-semibold transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><KeyRound className="h-4 w-4" />Already have an account? Sign in</button>
          </div>
        </DialogContent>
      </Dialog>
      <div className="hidden lg:block">
        <div className="relative mx-auto grid h-72 w-72 place-items-center">
          <SignalRings />
          <span className="grid h-24 w-24 place-items-center rounded-3xl bg-brand glow"><ShieldCheck className="h-12 w-12 text-primary-foreground" /></span>
        </div>
        <h2 className="mt-10 text-center text-3xl font-semibold">Welcome to <span className="text-gradient">SENSE GUARD</span></h2>
        <p className="mt-3 text-center text-muted-foreground">Each Owner has a private account. Viewers use that account ID, its Viewer password and an email confirmation link.</p>
      </div>
      <div className="glass p-6 md:p-8">
        {tab === "signup" ? (
          <div className="mb-6 flex items-center justify-between">
            <h3 className="text-lg font-semibold">Create Owner account</h3>
            <button type="button" onClick={() => { setTab("login"); setErr(""); setNotice(""); }} className="text-sm text-primary hover:underline">Sign in instead</button>
          </div>
        ) : (
          <div className="mb-6 flex rounded-xl border border-border bg-muted/50 p-1">
            {tabs.map(([v, label, Icon]) => (
              <button key={v} type="button" onClick={() => { setTab(v); setErr(""); setNotice(""); }} className={cn("flex flex-1 items-center justify-center gap-2 rounded-lg py-2 text-sm font-semibold transition", tab === v ? "bg-primary text-primary-foreground" : "text-muted-foreground")}><Icon className="h-4 w-4" />{label}</button>
            ))}
          </div>
        )}
        {tab === "login" && forgot && (
          <form onSubmit={onForgot} className="space-y-4">
            <label className="block space-y-1.5 text-sm"><span>Owner email</span><input name="email" type="email" className={input} autoComplete="email" /></label>
            {err && <p className="text-sm text-danger">{err}</p>}
            <button disabled={busy} className="w-full rounded-xl bg-brand py-3 font-semibold text-primary-foreground glow disabled:opacity-60">{busy ? "Sending…" : "Send reset link"}</button>
            <button type="button" onClick={() => { setForgot(false); setErr(""); }} className="w-full text-sm text-muted-foreground hover:text-foreground">Back to sign in</button>
          </form>
        )}
        {tab === "login" && !forgot && (
          <form onSubmit={onLogin} className="space-y-4">
            <label className="block space-y-1.5 text-sm"><span>Email</span><input name="email" type="email" className={input} autoComplete="email" /></label>
            <label className="block space-y-1.5 text-sm"><span>Password</span><input name="pass" type="password" className={input} autoComplete="current-password" /></label>
            {err && <p className="text-sm text-danger">{err}</p>}
            {notice && <p className="text-sm text-success">{notice}</p>}
            <button disabled={busy} className="w-full rounded-xl bg-brand py-3 font-semibold text-primary-foreground glow disabled:opacity-60">{busy ? "Signing in…" : "Sign in"}</button>
            <button type="button" onClick={() => { setForgot(true); setErr(""); setNotice(""); }} className="w-full text-sm text-primary hover:underline">Forgot password?</button>
            <button type="button" onClick={() => { setTab("signup"); setErr(""); setNotice(""); }} className="flex w-full items-center justify-center gap-2 rounded-xl border border-border py-2.5 text-sm font-semibold transition hover:bg-muted"><UserPlus className="h-4 w-4" />Create an account</button>
          </form>
        )}
        {tab === "viewer" && (
          <form onSubmit={onViewer} className="space-y-4">
            <label className="block space-y-1.5 text-sm"><span>Account ID</span><input name="accountId" className={input} autoComplete="off" maxLength={8} placeholder="SG-12345" /></label>
            <label className="block space-y-1.5 text-sm"><span>Name</span><input name="name" className={input} autoComplete="name" maxLength={60} /></label>
            <label className="block space-y-1.5 text-sm"><span>Email</span><input name="email" type="email" className={input} autoComplete="email" /></label>
            <label className="block space-y-1.5 text-sm"><span>Viewer password</span><input name="viewerPassword" type="password" className={input} autoComplete="current-password" maxLength={128} /></label>
            {err && <p className="text-sm text-danger">{err}</p>}
            {notice && <p className="text-sm text-success">{notice}</p>}
            <button disabled={busy} className="w-full rounded-xl bg-brand py-3 font-semibold text-primary-foreground glow disabled:opacity-60">{busy ? "Sending link…" : "Email me a sign-in link"}</button>
            <p className="text-xs text-muted-foreground">The Owner shares the account ID and Viewer password. A one-time email link confirms your address.</p>
          </form>
        )}
        {tab === "signup" && (
          <form onSubmit={onSignup} className="space-y-4">
            <label className="block space-y-1.5 text-sm"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} className={input} autoComplete="name" maxLength={60} required /></label>
            <label className="block space-y-1.5 text-sm"><span>Email</span><input value={email} onChange={(e) => setEmail(e.target.value)} type="email" className={input} autoComplete="email" /></label>
            <label className="block space-y-1.5 text-sm"><span>Password (8+ characters)</span><input value={pass} onChange={(e) => setPass(e.target.value)} type="password" className={input} autoComplete="new-password" /></label>
            <label className="block space-y-1.5 text-sm">
              <span className="flex items-center justify-between gap-2">Confirm password <MatchMark value={pass2} match={pass} /></span>
              <input value={pass2} onChange={(e) => setPass2(e.target.value)} type="password" className={input} autoComplete="new-password" />
            </label>
            <label className="block space-y-1.5 text-sm"><span>Viewer password (8+ characters)</span><input value={viewerPassword} onChange={(e) => setViewerPassword(e.target.value)} type="password" className={input} autoComplete="new-password" maxLength={128} /></label>
            <label className="block space-y-1.5 text-sm">
              <span className="flex items-center justify-between gap-2">Confirm Viewer password <MatchMark value={viewerPassword2} match={viewerPassword} /></span>
              <input value={viewerPassword2} onChange={(e) => setViewerPassword2(e.target.value)} type="password" className={input} autoComplete="new-password" maxLength={128} />
            </label>
            {err && <p className="text-sm text-danger">{err}</p>}
            {!signupReady && (
              <ul className="space-y-1 text-xs text-muted-foreground" aria-live="polite">
                {signupHints.map(([ok, text]) => (
                  <li key={text} className={cn("flex items-center gap-1.5", ok && "text-success")}>
                    {ok ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5 text-danger" />}{text}
                  </li>
                ))}
              </ul>
            )}
            <button disabled={busy || !signupReady} className="w-full rounded-xl bg-brand py-3 font-semibold text-primary-foreground glow disabled:opacity-60">{busy ? "Creating…" : "Create Owner account"}</button>
            <p className="text-xs text-muted-foreground">This creates a separate account with its own Owner, Viewer password, devices and settings. Save the account ID to share Viewer access.</p>
          </form>
        )}
      </div>
    </div>
  );
}
