"use client";

import { useEffect, useState } from "react";

/**
 * The user's personal iCal feed: shows the URL (GET /api/calendar), creates/
 * rotates it (POST) or turns it off (DELETE). The URL is built from the
 * browser's origin, so it matches the address the user reaches SprintSync
 * under (e.g. behind a reverse proxy). Used in the calendar's "Subscribe"
 * popover and on the account page.
 */
export function CalendarSubscribePanel() {
  const [token, setToken]   = useState<string | null | undefined>(undefined);
  const [mine, setMine]     = useState(false);
  const [busy, setBusy]     = useState(false);
  const [error, setError]   = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch("/api/calendar")
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then(d => setToken(d.token ?? null))
      .catch(() => { setToken(null); setError("Could not load the subscription."); });
  }, []);

  const url = token ? `${window.location.origin}/api/calendar/${token}.ics${mine ? "?mine=1" : ""}` : "";

  const call = async (method: "POST" | "DELETE") => {
    if (method === "POST" && token && !confirm("Create a new link? Calendars using the old link stop updating.")) return;
    if (method === "DELETE" && !confirm("Turn off the subscription? Calendars using this link stop updating.")) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/calendar", { method });
      if (!res.ok) throw new Error();
      setToken(method === "POST" ? (await res.json()).token : null);
      setCopied(false);
    } catch {
      setError("That did not work, please try again.");
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setError("Copy failed – select the link and copy it by hand.");
    }
  };

  return (
    <div className="flex flex-col gap-3 text-2xs text-muted">
      <p className="leading-relaxed">
        Shows due dates and sprints in Google Calendar, Apple Calendar, Thunderbird or Outlook.
        Calendar apps refresh the feed on their own schedule (often every few hours).
        The link works without login – treat it like a password.
      </p>

      {token === undefined && <p>Loading…</p>}

      {token === null && (
        <button className="btn-primary self-start" disabled={busy} onClick={() => call("POST")}>
          Create subscription link
        </button>
      )}

      {token && (
        <>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={mine} onChange={e => { setMine(e.target.checked); setCopied(false); }} />
            Only tasks assigned to me
          </label>
          <div className="flex gap-1.5">
            <input
              readOnly
              value={url}
              onFocus={e => e.currentTarget.select()}
              className="field-input py-1 text-2xs flex-1 font-mono"
              aria-label="Subscription URL"
              data-testid="calendar-feed-url"
            />
            <button className="btn-ghost py-1 text-2xs" onClick={copy}>{copied ? "Copied ✓" : "Copy"}</button>
          </div>
          <div className="flex items-center gap-2">
            <a className="btn-ghost py-1 text-2xs no-underline" href={url.replace(/^https?:/, "webcal:")}>
              Open in calendar app
            </a>
            <span className="ml-auto" />
            <button className="btn-ghost py-1 text-2xs" disabled={busy} onClick={() => call("POST")}>New link</button>
            <button className="btn-ghost py-1 text-2xs text-error" disabled={busy} onClick={() => call("DELETE")}>Turn off</button>
          </div>
        </>
      )}

      {error && <div className="form-error">{error}</div>}
    </div>
  );
}

/** "Subscribe" popover of the calendar page. */
export default function CalendarSubscribe({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  return (
    <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-label="Calendar subscription">
        <div className="modal-header">
          <span className="label">Subscribe in your calendar</span>
          <button onClick={onClose} className="text-muted hover:text-ink text-sm cursor-pointer bg-transparent border-0 p-1 leading-none">✕</button>
        </div>
        <CalendarSubscribePanel />
      </div>
    </div>
  );
}
