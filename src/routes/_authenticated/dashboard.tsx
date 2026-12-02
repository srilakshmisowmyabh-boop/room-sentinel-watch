import { createFileRoute, Link } from "@tanstack/react-router";
import { AlertTriangle, BellOff, Check, Clock, Copy, Cpu, Home, Lock, PlugZap, Radar, Shield, ShieldOff, Signal, Timer, Volume2, Wifi, WifiOff, X, Zap } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader, Pill, modeTone, presenceTone, SignalRings, DemoBadge } from "@/components/site/primitives";
import { RoomView } from "@/components/site/RoomView";
import { formatDuration, useGuard, type NodeInfo, type SecurityMode } from "@/lib/demo-store";
import { canControlSecurity } from "@/lib/device-access";
import type { DeviceRow } from "@/lib/live-store";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: "Security Dashboard — SENSE GUARD" },
      { name: "description", content: "Control security modes, view presence state, Wi-Fi and sensor health." },
      { property: "og:title", content: "Security Dashboard — SENSE GUARD" },
      { property: "og:description", content: "Arm, disarm and monitor your camera-free home security system." },
    ],
  }),
  component: Dashboard,
});

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  return now;
}

function Dashboard() {
  const g = useGuard();
  const now = useNow();
  const intrusion = g.presence === "INTRUSION" || g.mode === "ALARM";
  const hasConnectedDevice = g.nodes.some((node) => node.online);
  const canControl = canControlSecurity(g.isOwner, hasConnectedDevice);

  const setMode = (m: SecurityMode) => { g.setMode(m); toast.success(`Mode set to ${m}`); };

  if (!g.demo && !hasConnectedDevice) {
    return <ConnectScreen owner={g.isOwner} devices={g.devices ?? []} nodes={g.nodes} />;
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-12 md:px-6">
      {intrusion && (
        <div role="alert" className="mb-6 flex flex-col gap-3 rounded-2xl border border-danger/60 bg-danger/15 p-4 glow-danger sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="relative grid h-10 w-10 shrink-0 place-items-center"><SignalRings tone="danger" /><AlertTriangle className="h-5 w-5 text-danger" /></span>
            <div><div className="font-display font-bold text-danger">INTRUSION DETECTED</div><div className="text-sm text-muted-foreground">Presence confirmed in Living Room while system was armed.{g.demo ? " (simulated)" : ""}</div></div>
          </div>
          {g.isOwner && <button onClick={g.silence} className="inline-flex items-center justify-center gap-2 rounded-xl bg-danger px-4 py-2.5 font-semibold text-destructive-foreground hover:opacity-90"><BellOff className="h-4 w-4" />Silence / Reset</button>}
        </div>
      )}

      <PageHeader eyebrow="Dashboard" title="Security overview" desc={`Signed in as ${g.displayName ?? g.email ?? ""} · ${g.isOwner ? "Owner" : "Viewer"}${g.demo ? " · Demo mode (simulated data)" : ""}`} />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={Shield} label="Security mode" value={<Pill tone={modeTone[g.mode]}>{g.mode}</Pill>} accent={g.mode === "ALARM"} />
        <StatCard icon={Radar} label="Presence" value={<Pill tone={presenceTone[g.presence]}>{g.presence}</Pill>} accent={g.presence === "INTRUSION"} />
        <StatCard icon={g.wifi ? Wifi : WifiOff} label="Wi-Fi" value={<Pill tone={g.wifi ? "text-success bg-success/10 border-success/40" : "text-danger bg-danger/10 border-danger/40"}>{g.wifi ? "CONNECTED" : "OFFLINE"}</Pill>} />
        <StatCard icon={Cpu} label="Sensor status" value={<Pill tone={g.sensorOk ? "text-success bg-success/10 border-success/40" : "text-danger bg-danger/10 border-danger/40"}>{g.sensorOk ? "OK" : "FAULT"}</Pill>} />
        <StatCard icon={Clock} label="Last seen" value={<span className="font-mono text-lg font-semibold">{Math.max(0, Math.round((now - g.lastSeen) / 1000))}s ago</span>} />
        <StatCard icon={Timer} label="Uptime" value={<span className="font-mono text-lg font-semibold">{formatDuration(now - g.bootedAt)}</span>} />
        <StatCard icon={Signal} label="Signal strength" value={<span className="font-mono text-lg font-semibold">{g.signal.toFixed(0)} dBm</span>} />
        <StatCard icon={Zap} label="Nodes online" value={<span className="font-mono text-lg font-semibold">{g.nodes.filter((n) => n.online).length} / {g.nodes.length}</span>} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        <div className="glass p-5">
          <div className="mb-4 flex items-center justify-between"><h2 className="font-semibold">Room presence</h2><Link to="/monitor" className="text-sm text-cyan hover:underline">Open monitor →</Link></div>
          <RoomView compact />
        </div>
        <div className="space-y-6">
          {canControl && <div className="glass p-5">
            <div className="flex items-center justify-between"><h2 className="font-semibold">Security controls</h2>{!g.isOwner && <span className="flex items-center gap-1 text-xs text-muted-foreground"><Lock className="h-3 w-3" />Owner only</span>}</div>
            <div className="mt-4 grid grid-cols-3 gap-2">
              <ModeBtn icon={Lock} label="Arm" active={g.mode === "ARMED"} disabled={!canControl} onClick={() => setMode("ARMED")} tone="success" />
              <ModeBtn icon={Home} label="Home" active={g.mode === "HOME"} disabled={!canControl} onClick={() => setMode("HOME")} tone="primary" />
              <ModeBtn icon={ShieldOff} label="Disarm" active={g.mode === "DISARMED"} disabled={!canControl} onClick={() => setMode("DISARMED")} tone="muted" />
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button disabled={!g.isOwner || g.mode !== "ALARM"} onClick={() => { g.silence(); toast("Alarm silenced"); }} className="inline-flex items-center justify-center gap-2 rounded-xl border border-border px-3 py-2.5 text-sm font-semibold transition hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40"><BellOff className="h-4 w-4" />Silence / Reset</button>
              <button onClick={() => { g.testAlarm(); toast("Buzzer test running (simulated)"); }} className={cn("relative inline-flex items-center justify-center gap-2 overflow-hidden rounded-xl border px-3 py-2.5 text-sm font-semibold transition hover:bg-accent", g.buzzing ? "border-warning text-warning" : "border-border")}>
                <Volume2 className={cn("h-4 w-4", g.buzzing && "animate-pulse")} />{g.buzzing ? "Buzzing…" : "Test Alarm"}
              </button>
            </div>
          </div>}
          {g.demo && <div className="glass p-5">
            <div className="flex items-center justify-between"><h2 className="font-semibold">Demo scenarios</h2><DemoBadge className="!text-[9px]" /></div>
            <div className="mt-3 flex flex-wrap gap-2">
              <DemoBtn onClick={g.simulateIntrusion}>Simulate intrusion</DemoBtn>
              <DemoBtn onClick={g.toggleWifi}>{g.wifi ? "Drop Wi-Fi" : "Restore Wi-Fi"}</DemoBtn>
              <DemoBtn onClick={g.toggleFault}>{g.sensorOk ? "Sensor fault" : "Clear fault"}</DemoBtn>
              <DemoBtn onClick={() => g.setPresence("NO_PERSON")}>Clear room</DemoBtn>
            </div>
          </div>}
          <AlertPanel />
        </div>
      </div>
    </div>
  );
}

function AlertPanel() {
  const g = useGuard();
  const recent = g.events.filter((e) => e.type === "intrusion" || e.type === "fault").slice(0, 3);
  if (g.alertDismissed) return null;
  return (
    <div className="glass p-5">
      <div className="flex items-center justify-between"><h2 className="font-semibold">Alerts</h2>{g.isOwner && <button onClick={g.dismissAlert} aria-label="Dismiss alerts" className="rounded-md p-1 text-muted-foreground hover:bg-accent"><X className="h-4 w-4" /></button>}</div>
      {recent.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No alerts. All quiet.</p> : (
        <ul className="mt-3 space-y-2">
          {recent.map((e) => (
            <li key={e.id} className="flex items-start gap-2 rounded-lg bg-muted/50 p-2.5 text-sm">
              <AlertTriangle className={cn("mt-0.5 h-4 w-4 shrink-0", e.type === "intrusion" ? "text-danger" : "text-warning")} />
              <div className="min-w-0"><div className="truncate">{e.message}</div><div className="font-mono text-[11px] text-muted-foreground">{new Date(e.ts).toLocaleTimeString()}</div></div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type ConnectionStatus = "Connected" | "Not connected" | "Waiting for data";

function ConnectScreen({ owner, devices, nodes }: { owner: boolean; devices: DeviceRow[]; nodes: NodeInfo[] }) {
  const [deviceId, setDeviceId] = useState("");
  const [status, setStatus] = useState<ConnectionStatus>("Not connected");
  const [pairingKey, setPairingKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [keyVersion, setKeyVersion] = useState(0);
  const selectedOnline = nodes.some((node) => node.id === deviceId && node.online);

  useEffect(() => {
    if (!deviceId && devices[0]) setDeviceId(devices[0].id);
  }, [deviceId, devices]);

  useEffect(() => {
    let active = true;
    if (!deviceId) {
      setStatus("Not connected");
      return () => { active = false; };
    }
    if (selectedOnline) {
      setStatus("Connected");
      return () => { active = false; };
    }
    void supabase.rpc("device_has_key", { _device_id: deviceId }).then(({ data, error }) => {
      if (active) setStatus(!error && data ? "Waiting for data" : "Not connected");
    });
    return () => { active = false; };
  }, [deviceId, selectedOnline, keyVersion]);

  const connect = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!owner || !devices.some((device) => device.id === deviceId)) {
      toast.error("Choose a device in your account.");
      return;
    }
    if (status !== "Not connected" && !window.confirm("Replace the current pairing key? The old key will stop working immediately.")) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc("rotate_device_key", { _device_id: deviceId });
      if (error || !data) {
        toast.error("Only the account Owner can generate a pairing key for this device.");
        return;
      }
      setPairingKey(data);
      setKeyVersion((value) => value + 1);
      setStatus("Waiting for data");
      toast.success("Pairing key created");
    } catch {
      toast.error("Unable to create the pairing key. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const statusTone = status === "Connected" ? "text-success" : status === "Waiting for data" ? "text-warning" : "text-muted-foreground";

  return (
    <div className="mx-auto max-w-3xl px-4 py-12 md:px-6">
      <div className="glass p-6 md:p-8">
        <div className="flex items-start gap-4">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-lg bg-primary/15 text-primary"><PlugZap className="h-6 w-6" /></span>
          <div>
            <p className="font-mono text-xs uppercase text-cyan">Device connection</p>
            <h1 className="mt-1 text-2xl font-bold">Connect your ESP</h1>
            <p className="mt-2 text-sm text-muted-foreground">No device connected yet. Connect your ESP to start monitoring.</p>
          </div>
        </div>

        {owner && (
          <div className="mt-7 space-y-5">
            <div className="space-y-2">
              <h2 className="font-semibold">Device status</h2>
              {devices.length ? devices.map((device) => {
                const connected = nodes.some((node) => node.id === device.id && node.online);
                return <div key={device.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-2 text-sm">
                  <span>{device.name} <span className="text-muted-foreground">· {device.room}</span></span>
                  <span className={cn("font-semibold", connected ? "text-success" : "text-muted-foreground")}>{connected ? "Connected" : "Not connected"}</span>
                </div>;
              }) : <p className="text-sm text-muted-foreground">No configured devices are available.</p>}
            </div>
            <form onSubmit={connect} className="space-y-3">
              <label htmlFor="esp-device-id" className="block text-sm font-medium">Device ID</label>
              <Input id="esp-device-id" value={deviceId} onChange={(event) => setDeviceId(event.target.value.trim())} list="available-esp-devices" autoComplete="off" placeholder="Enter a device ID" />
              <datalist id="available-esp-devices">{devices.map((device) => <option key={device.id} value={device.id} />)}</datalist>
              <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                <span className="text-muted-foreground">Connection status</span>
                <span className={cn("font-semibold", statusTone)} aria-live="polite">{status}</span>
              </div>
              <Button type="submit" disabled={busy || !deviceId}>
                <PlugZap className="h-4 w-4" />{busy ? "Creating…" : status === "Not connected" ? "Generate pairing key" : "Replace pairing key"}
              </Button>
            </form>
            {pairingKey && (
              <div className="rounded-lg border border-border bg-muted/40 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-sm font-semibold">Pairing key</span>
                  <Button type="button" variant="outline" size="sm" onClick={() => { void navigator.clipboard.writeText(pairingKey); toast.success("Pairing key copied"); }}><Copy className="h-4 w-4" />Copy</Button>
                </div>
                <code className="mt-3 block break-all font-mono text-xs">{pairingKey}</code>
                <p className="mt-2 text-xs text-muted-foreground">Shown once. Add this key to the ESP before it sends its first reading.</p>
              </div>
            )}
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center gap-4">
          {owner && <Link to="/settings" className="text-sm font-semibold text-primary hover:underline">Manage devices</Link>}
          <Link to="/demo" className="text-sm font-semibold text-cyan hover:underline">View Demo</Link>
        </div>
      </div>
    </div>
  );
}

function StatCard({ icon: Icon, label, value, accent }: { icon: typeof Shield; label: string; value: ReactNode; accent?: boolean }) {
  return (
    <div className={cn("glass p-5 transition hover:-translate-y-0.5", accent ? "glow-danger" : "hover:glow")}>
      <div className="flex items-center justify-between text-sm text-muted-foreground">{label}<Icon className="h-4 w-4 text-cyan" /></div>
      <div className="mt-3">{value}</div>
    </div>
  );
}

function ModeBtn({ icon: Icon, label, active, disabled, onClick, tone }: { icon: typeof Shield; label: string; active: boolean; disabled: boolean; onClick: () => void; tone: "success" | "primary" | "muted" }) {
  const activeCls = { success: "border-success bg-success/15 text-success", primary: "border-primary bg-primary/15 text-primary", muted: "border-foreground/40 bg-muted text-foreground" }[tone];
  return (
    <button onClick={onClick} disabled={disabled} aria-pressed={active}
      className={cn("flex flex-col items-center gap-1.5 rounded-xl border py-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40", active ? activeCls : "border-border hover:bg-accent")}>
      <Icon className="h-5 w-5" />{label}
    </button>
  );
}

function DemoBtn({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return <button onClick={onClick} className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold transition hover:border-cyan/50 hover:bg-accent">{children}</button>;
}
