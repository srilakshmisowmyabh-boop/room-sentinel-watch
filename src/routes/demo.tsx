import { createFileRoute, Link } from "@tanstack/react-router";
import { Activity, BellRing, Cpu, LockKeyhole, Radio, Shield, Signal, Wifi } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export const Route = createFileRoute("/demo")({
  head: () => ({
    meta: [
      { title: "Public Demo — SENSE GUARD" },
      { name: "description", content: "Explore sample SENSE GUARD sensor readings, devices, alerts and events without an account." },
      { property: "og:type", content: "website" },
      { property: "og:title", content: "Public Demo — SENSE GUARD" },
      { property: "og:description", content: "Explore sample presence readings and alerts in the SENSE GUARD demo." },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: DemoPage,
});

type DemoTab = "Dashboard" | "Live Monitor" | "Events" | "Settings";

const demoDevices = [
  { name: "ESP32-1", position: "Corner A", signal: "−48 dBm", state: "Connected" },
  { name: "ESP32-2", position: "Corner B", signal: "−55 dBm", state: "Connected" },
  { name: "ESP32-3", position: "Corner C", signal: "−61 dBm", state: "Waiting for data" },
];

const demoEvents = [
  { time: "14:05:32", device: "ESP32-1", type: "Presence", message: "Person confirmed in Living Room", confidence: "94%" },
  { time: "13:58:10", device: "ESP32-2", type: "Alert", message: "Intrusion alert — sample only", confidence: "91%" },
  { time: "13:52:41", device: "ESP32-3", type: "System", message: "Node is waiting for data", confidence: "—" },
];

function DemoPage() {
  const [tab, setTab] = useState<DemoTab>("Dashboard");
  const [lockedOpen, setLockedOpen] = useState(false);
  const openLocked = () => setLockedOpen(true);

  return (
    <div className="min-h-screen bg-background">
      <div role="status" className="border-b border-warning/40 bg-warning/10">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-6">
          <div className="flex items-center gap-2 text-sm"><span className="h-2 w-2 rounded-full bg-warning" /><strong className="font-mono uppercase text-warning">Demo mode</strong><span className="text-muted-foreground">Sample data only</span></div>
          <div className="flex items-center gap-2">
            <Button asChild variant="outline" size="sm"><Link to="/">Exit demo</Link></Button>
            <Button asChild size="sm"><Link to="/login" hash="login">Log in</Link></Button>
          </div>
        </div>
      </div>

      <main className="mx-auto max-w-7xl px-4 py-8 md:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono text-xs uppercase text-cyan">SENSE GUARD · SAMPLE ACCOUNT</p>
            <h1 className="mt-2 text-3xl font-bold">{tab === "Dashboard" ? "Security overview" : tab}</h1>
            <p className="mt-2 text-sm text-muted-foreground">Living Room · 3 ESP32 nodes · simulated readings</p>
          </div>
          <div role="tablist" aria-label="Demo views" className="flex flex-wrap gap-2">
            {(["Dashboard", "Live Monitor", "Events", "Settings"] as const).map((value) => (
              <Button key={value} type="button" role="tab" aria-selected={tab === value} variant={tab === value ? "default" : "outline"} onClick={() => setTab(value)}>{value}</Button>
            ))}
          </div>
        </div>

        {tab === "Dashboard" && <DashboardDemo onLocked={openLocked} />}
        {tab === "Live Monitor" && <MonitorDemo />}
        {tab === "Events" && <EventsDemo onLocked={openLocked} />}
        {tab === "Settings" && <SettingsDemo onLocked={openLocked} />}
      </main>

      <Dialog open={lockedOpen} onOpenChange={setLockedOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Login required</DialogTitle>
            <DialogDescription>This is a demo. To turn the alarm on/off, arm or disarm the system, connect your ESP, or change settings, please create an account or log in.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap justify-end gap-2">
            <Button asChild><Link to="/login" hash="signup">Create account</Link></Button>
            <Button asChild variant="outline"><Link to="/login" hash="login">Log in</Link></Button>
            <Button type="button" variant="ghost" onClick={() => setLockedOpen(false)}>Continue demo</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DashboardDemo({ onLocked }: { onLocked: () => void }) {
  return (
    <div className="mt-7 space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Summary icon={Shield} label="Security mode" value="ARMED" tone="text-success" />
        <Summary icon={Activity} label="Presence" value="PERSON PRESENT" tone="text-warning" />
        <Summary icon={Wifi} label="Wi-Fi" value="CONNECTED" tone="text-success" />
        <Summary icon={Signal} label="Signal strength" value="−54 dBm" tone="text-primary" />
      </div>
      <div className="grid gap-6 lg:grid-cols-[1.25fr_1fr]">
        <section className="glass p-5">
          <h2 className="font-semibold">Living Room · Sensor readings</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {demoDevices.map((device) => <div key={device.name} className="rounded-lg border border-border p-4">
              <div className="flex items-center justify-between gap-2"><span className="font-mono font-semibold">{device.name}</span><Cpu className="h-4 w-4 text-cyan" /></div>
              <p className="mt-2 text-xs text-muted-foreground">{device.position}</p>
              <p className="mt-4 font-mono text-sm">{device.signal}</p>
              <p className="mt-1 text-xs text-success">{device.state}</p>
            </div>)}
          </div>
        </section>
        <section className="glass p-5">
          <h2 className="flex items-center gap-2 font-semibold"><BellRing className="h-4 w-4 text-warning" />Sample alerts</h2>
          <ul className="mt-4 space-y-3 text-sm">
            <li className="border-l-2 border-danger pl-3"><strong>Intrusion alert</strong><p className="mt-1 text-xs text-muted-foreground">Living Room · ESP32-2 · 91% confidence</p></li>
            <li className="border-l-2 border-warning pl-3"><strong>Presence confirmed</strong><p className="mt-1 text-xs text-muted-foreground">Living Room · ESP32-1 · 94% confidence</p></li>
          </ul>
        </section>
      </div>
      <section className="glass p-5">
        <h2 className="font-semibold">Security controls</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <LockedControl label="Alarm ON" onClick={onLocked} />
          <LockedControl label="Alarm OFF" onClick={onLocked} />
          <LockedControl label="Arm" onClick={onLocked} />
          <LockedControl label="Disarm" onClick={onLocked} />
          <LockedControl label="Connect ESP" onClick={onLocked} />
        </div>
      </section>
    </div>
  );
}

function MonitorDemo() {
  return (
    <div className="mt-7 grid gap-6 lg:grid-cols-[1.4fr_1fr]">
      <section className="glass p-5">
        <h2 className="font-semibold">Living Room · Floor Plan</h2>
        <div className="mt-4 grid min-h-72 place-items-center rounded-lg border border-border bg-muted/30 p-6">
          <div className="grid w-full max-w-xl grid-cols-3 gap-4">
            {demoDevices.map((device) => <div key={device.name} className="rounded-lg border border-primary/40 bg-primary/10 p-3 text-center">
              <Radio className="mx-auto h-5 w-5 text-primary" /><p className="mt-2 font-mono text-sm font-semibold">{device.name}</p><p className="mt-1 text-xs text-muted-foreground">{device.position}</p><p className="mt-2 text-xs">{device.signal}</p>
            </div>)}
          </div>
        </div>
      </section>
      <section className="glass p-5">
        <h2 className="font-semibold">Presence readings</h2>
        <div className="mt-4 space-y-3">
          <Reading label="Presence confidence" value="94%" percent="94%" />
          <Reading label="Detection threshold" value="60%" percent="60%" />
          <Reading label="Persistence window" value="3 seconds" percent="35%" />
        </div>
        <div className="mt-5 flex items-center gap-2 text-sm text-success"><Wifi className="h-4 w-4" />Live sample · 50 Hz</div>
      </section>
    </div>
  );
}

function EventsDemo({ onLocked }: { onLocked: () => void }) {
  return (
    <section className="glass mt-7 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-5">
        <div><h2 className="font-semibold">Sample event history</h2><p className="mt-1 text-sm text-muted-foreground">Living Room · example records</p></div>
        <LockedControl label="Export CSV" onClick={onLocked} />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/40 text-xs uppercase text-muted-foreground"><tr><th className="px-4 py-3">Time</th><th className="px-4 py-3">Device</th><th className="px-4 py-3">Event</th><th className="px-4 py-3">Confidence</th></tr></thead>
          <tbody>{demoEvents.map((event) => <tr key={`${event.time}-${event.device}`} className="border-t border-border"><td className="whitespace-nowrap px-4 py-3 font-mono text-xs">{event.time}</td><td className="px-4 py-3">{event.device}</td><td className="px-4 py-3">{event.message}</td><td className="px-4 py-3">{event.confidence}</td></tr>)}</tbody>
        </table>
      </div>
    </section>
  );
}

function SettingsDemo({ onLocked }: { onLocked: () => void }) {
  return (
    <div className="mt-7 grid gap-6 lg:grid-cols-2">
      <section className="glass p-5">
        <h2 className="font-semibold">Security settings</h2>
        <div className="mt-4 space-y-3">
          <LockedControl label="Detection settings" onClick={onLocked} />
          <LockedControl label="Save settings" onClick={onLocked} />
        </div>
      </section>
      <section className="glass p-5">
        <h2 className="font-semibold">Account management</h2>
        <div className="mt-4 space-y-3">
          <LockedControl label="User management" onClick={onLocked} />
          <LockedControl label="Change Viewer password" onClick={onLocked} />
        </div>
      </section>
    </div>
  );
}

function Summary({ icon: Icon, label, value, tone }: { icon: typeof Shield; label: string; value: string; tone: string }) {
  return <div className="glass p-4"><div className="flex items-center justify-between text-sm text-muted-foreground">{label}<Icon className="h-4 w-4 text-cyan" /></div><p className={`mt-3 font-mono text-lg font-semibold ${tone}`}>{value}</p></div>;
}

function Reading({ label, value, percent }: { label: string; value: string; percent: string }) {
  return <div><div className="flex items-center justify-between gap-3 text-sm"><span className="text-muted-foreground">{label}</span><strong className="font-mono">{value}</strong></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: percent }} /></div></div>;
}

function LockedControl({ label, onClick }: { label: string; onClick: () => void }) {
  return <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3">
    <Button type="button" variant="outline" onClick={onClick}><LockKeyhole className="h-4 w-4" />{label}</Button>
    <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground"><LockKeyhole className="h-3 w-3" />Login required</span>
  </div>;
}