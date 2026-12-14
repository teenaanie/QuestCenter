"use client";
import { useEffect, useState, useTransition } from "react";
import { removePushSubscription, savePushSubscription, sendTestPush } from "./actions";

type State = "loading" | "unset" | "unsupported" | "ios-install" | "denied" | "off" | "on";

function keyBytes(base64: string) {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/**
 * Turns phone notifications on or off for this browser. On iPhone they only
 * work once QuestConnect is added to the Home Screen (iOS 16.4 or later).
 */
export function PhoneAlerts({ publicKey }: { publicKey: string }) {
  const [state, setState] = useState<State>("loading");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    (async () => {
      if (!publicKey) return setState("unset");
      const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
      const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        return setState(ios && !standalone ? "ios-install" : "unsupported");
      }
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.register("/sw.js");
      const existing = await reg.pushManager.getSubscription();
      setState(existing ? "on" : "off");
    })().catch(() => setState("unsupported"));
  }, [publicKey]);

  const turnOn = () => start(async () => {
    setMsg(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") { setState(permission === "denied" ? "denied" : "off"); return; }
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
      const r = await savePushSubscription(s.toJSON(), navigator.userAgent);
      setMsg(r.message ?? null);
      setState(r.ok ? "on" : "off");
    } catch {
      setMsg("This browser couldn't turn on notifications. Try again, or use Chrome.");
    }
  });

  const turnOff = () => start(async () => {
    setMsg(null);
    const reg = await navigator.serviceWorker.getRegistration("/sw.js");
    const s = await reg?.pushManager.getSubscription();
    if (s) { await removePushSubscription(s.endpoint); await s.unsubscribe(); }
    setState("off");
    setMsg("Notifications are off for this phone.");
  });

  const test = () => start(async () => { const r = await sendTestPush(); setMsg(r.message ?? null); });

  return (
    <div className="stack" style={{ gap: 8 }} data-testid="phone-alerts">
      {state === "loading" && <p className="small muted" style={{ margin: 0 }}>Checking this phone…</p>}
      {state === "unset" && <p className="small muted" style={{ margin: 0 }}>Phone notifications aren&apos;t set up yet. Alerts still show here.</p>}
      {state === "unsupported" && <p className="small muted" style={{ margin: 0 }}>This browser can&apos;t show notifications. On Android, use Chrome.</p>}
      {state === "ios-install" && (
        <p className="small" style={{ margin: 0 }}>
          On iPhone, first add QuestConnect to your Home Screen: tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.
          Open QuestConnect from the new icon and come back here. Needs iOS 16.4 or later.
        </p>
      )}
      {state === "denied" && <p className="small" style={{ margin: 0 }}>Notifications are blocked for QuestConnect. Allow them in your browser or phone settings, then reload this page.</p>}
      {state === "off" && (
        <div className="form-actions">
          <button type="button" className="btn primary" onClick={turnOn} disabled={pending}>{pending ? "Turning on…" : "Turn on phone notifications"}</button>
        </div>
      )}
      {state === "on" && (
        <div className="form-actions">
          <span className="chip ok">On for this phone</span>
          <button type="button" className="btn secondary" onClick={test} disabled={pending}>Send a test</button>
          <button type="button" className="btn secondary" onClick={turnOff} disabled={pending}>Turn off</button>
        </div>
      )}
      {msg && <p className="small" role="status" style={{ margin: 0 }}>{msg}</p>}
    </div>
  );
}
