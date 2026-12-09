"use client";

import { useState } from "react";
import { signIn, signOut, useSession } from "next-auth/react";
import { PASSWORD_MIN_LENGTH } from "@/lib/credentials";
import { NOTIFICATION_KINDS, type NotificationKind } from "@/lib/notifications";
import { NOTIFICATION_KIND_LABELS } from "@/lib/notification-prefs";
import { CalendarSubscribePanel } from "@/components/CalendarSubscribe";
import {
  START_PAGE_KEYS, START_PAGE_LABELS, type StartPage, type Theme,
} from "@/lib/user-prefs";

interface Props {
  username:    string;
  role:        string;
  permissions: string[];
  createdAt:   string;
  initialMuted: NotificationKind[];
  initialDueTomorrow: boolean;
  /** Global switch (Admin → Board); when off, nobody gets due reminders. */
  dueRemindersEnabled: boolean;
  initialTheme:     Theme | null;
  initialStartPage: StartPage | null;
}

// ─── Change password ───────────────────────────────────────────

function PasswordSection({ username }: { username: string }) {
  const [error, setError]   = useState("");
  const [done, setDone]     = useState(false);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    setError("");
    setDone(false);
    const fd      = new FormData(form);
    const current = fd.get("current") as string;
    const next    = fd.get("next")    as string;
    const confirm = fd.get("confirm") as string;

    if (next.length < PASSWORD_MIN_LENGTH) { setError(`Min. ${PASSWORD_MIN_LENGTH} characters`); return; }
    if (next !== confirm)                  { setError("Passwords don't match"); return; }

    setSaving(true);
    try {
      const res = await fetch("/api/account/password", {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ current, next }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setError(json.error ?? "Error");
        return;
      }
      form.reset();
      // The change ended every session, this one included – sign in again
      // with the new password so the user stays where they are.
      const again = await signIn("credentials", { username, password: next, redirect: false });
      if (again?.error) { window.location.href = "/login"; return; }
      setDone(true);
    } catch {
      setError("Network error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="mb-8">
      <div className="flex items-center justify-between mb-3">
        <span className="label">Password</span>
        {done && <span className="text-2xs text-success">Password changed</span>}
      </div>
      <p className="text-2xs text-dim mb-2 max-w-md">
        Changing the password signs you out on all other devices.
      </p>
      <form
        onSubmit={handleSubmit}
        className="flex flex-col gap-3 bg-surface border border-secondary rounded-sm px-4 py-4 max-w-md"
      >
        <div className="field">
          <label className="field-label" htmlFor="pw-current">Current password</label>
          <input id="pw-current" type="password" name="current" className="field-input"
                 autoComplete="current-password" required />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="pw-next">New password</label>
          <input id="pw-next" type="password" name="next" className="field-input"
                 autoComplete="new-password" minLength={PASSWORD_MIN_LENGTH} required />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="pw-confirm">Confirm new password</label>
          <input id="pw-confirm" type="password" name="confirm" className="field-input"
                 autoComplete="new-password" required />
        </div>
        {error && <div className="form-error">{error}</div>}
        <div className="flex justify-end">
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving ? "Saving…" : "Change password"}
          </button>
        </div>
      </form>
    </section>
  );
}

// ─── Notifications ─────────────────────────────────────────────

type Prefs = { mutedNotifications: NotificationKind[]; remindDueTomorrow: boolean };

function NotificationsSection({ initial, dueRemindersEnabled }: {
  initial: Prefs;
  dueRemindersEnabled: boolean;
}) {
  const [prefs, setPrefs]   = useState<Prefs>(initial);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved]   = useState(false);
  const [error, setError]   = useState("");
  const muted = prefs.mutedNotifications;

  /** Optimistic update; rolls back when the server refuses. */
  const save = async (patch: Partial<Prefs>) => {
    const prev = prefs;
    setPrefs({ ...prefs, ...patch });
    setSaving(true);
    setSaved(false);
    setError("");
    try {
      const res = await fetch("/api/account/preferences", {
        method:  "PATCH",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify(patch),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Error");
      setPrefs(json);
      setSaved(true);
    } catch (err) {
      setPrefs(prev);
      setError(err instanceof Error ? err.message : "Error");
    } finally {
      setSaving(false);
    }
  };

  const toggle = (kind: NotificationKind) =>
    save({ mutedNotifications: muted.includes(kind) ? muted.filter(k => k !== kind) : [...muted, kind] });

  return (
    <section className="mb-8">
      <div className="flex items-center justify-between mb-3 max-w-md">
        <span className="label">Notifications</span>
        {saved && <span className="text-2xs text-success">Saved</span>}
      </div>
      <p className="text-2xs text-dim mb-2 max-w-md">
        Switched-off notifications are not created at all (not just hidden).
      </p>
      <div className="flex flex-col gap-2 max-w-md">
        {NOTIFICATION_KINDS.map(kind => {
          const on = !muted.includes(kind);
          const { label, desc } = NOTIFICATION_KIND_LABELS[kind];
          const globallyOff = kind === "due" && !dueRemindersEnabled;
          return (
            <div key={kind}
                 className="flex items-center justify-between gap-4
                            bg-surface border border-secondary rounded-sm px-4 py-2.5">
              <div>
                <div className="text-xs font-medium text-ink mb-0.5">{label}</div>
                <div className="text-2xs text-muted">
                  {desc}
                  {globallyOff && <span className="text-warning"> Currently off for everyone (Admin → Board).</span>}
                </div>
                {kind === "due" && on && (
                  <label className="flex items-center gap-1.5 mt-1.5 text-2xs text-muted cursor-pointer">
                    <input
                      type="checkbox"
                      checked={prefs.remindDueTomorrow}
                      disabled={saving}
                      onChange={e => save({ remindDueTomorrow: e.target.checked })}
                    />
                    Also the day before (“due tomorrow”)
                  </label>
                )}
              </div>
              <button
                role="switch"
                aria-checked={on}
                aria-label={label}
                disabled={saving}
                onClick={() => toggle(kind)}
                className={[
                  "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full",
                  "transition-colors duration-150 cursor-pointer border-0",
                  on ? "bg-primary" : "bg-outline",
                  saving ? "opacity-50 cursor-not-allowed" : "",
                ].join(" ")}
              >
                <span
                  className={[
                    "inline-block h-3.5 w-3.5 rounded-full bg-background shadow transition-transform duration-150",
                    on ? "translate-x-[18px]" : "translate-x-[3px]",
                  ].join(" ")}
                />
              </button>
            </div>
          );
        })}
      </div>
      {error && <div className="form-error mt-2">{error}</div>}
    </section>
  );
}

// ─── Appearance & start page ───────────────────────────────────

type Appearance = { theme: Theme | null; startPage: StartPage | null };

function applyTheme(theme: Theme | null) {
  if (!theme) return;   // "this device decides": keep whatever is active here
  localStorage.setItem("theme", theme);
  document.documentElement.classList.toggle("light", theme === "light");
  window.dispatchEvent(new CustomEvent("vaultboard:theme", { detail: theme }));
}

function AppearanceSection({ initial }: { initial: Appearance }) {
  const { update: refreshSession } = useSession();
  const [prefs, setPrefs]   = useState<Appearance>(initial);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved]   = useState(false);
  const [error, setError]   = useState("");

  const save = async (patch: Partial<Appearance>) => {
    const prev = prefs;
    setPrefs({ ...prefs, ...patch });
    setSaving(true);
    setSaved(false);
    setError("");
    try {
      const res = await fetch("/api/account/preferences", {
        method:  "PATCH",
        headers: { "Content-Type": "application/json" },
        // null must be sent explicitly ("reset to default"), see CLAUDE.md
        body:    JSON.stringify(patch),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Error");
      setPrefs({ theme: json.theme ?? null, startPage: json.startPage ?? null });
      if ("theme" in patch) applyTheme(json.theme ?? null);
      setSaved(true);
      // Re-reads the claims from the DB, so the sidebar toggle knows about it
      refreshSession().catch(() => {});
    } catch (err) {
      setPrefs(prev);
      setError(err instanceof Error ? err.message : "Error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="mb-8">
      <div className="flex items-center justify-between mb-3 max-w-md">
        <span className="label">Appearance</span>
        {saved && <span className="text-2xs text-success">Saved</span>}
      </div>
      <p className="text-2xs text-dim mb-2 max-w-md">
        Saved on your account, so phone and computer look the same. With a fixed
        theme the sidebar toggle changes it for all devices; “Per device” keeps it local.
      </p>
      <div className="flex flex-col gap-3 bg-surface border border-secondary rounded-sm px-4 py-4 max-w-md">
        <div className="field">
          <label className="field-label" htmlFor="pref-theme">Theme</label>
          <select
            id="pref-theme"
            className="field-input"
            value={prefs.theme ?? ""}
            disabled={saving}
            onChange={e => save({ theme: (e.target.value || null) as Theme | null })}
          >
            <option value="">Per device</option>
            <option value="dark">Dark</option>
            <option value="light">Light</option>
          </select>
        </div>
        <div className="field">
          <label className="field-label" htmlFor="pref-start">Start page</label>
          <select
            id="pref-start"
            className="field-input"
            value={prefs.startPage ?? "dashboard"}
            disabled={saving}
            onChange={e => save({ startPage: e.target.value === "dashboard" ? null : e.target.value as StartPage })}
          >
            {START_PAGE_KEYS.map(k => (
              <option key={k} value={k}>{START_PAGE_LABELS[k]}</option>
            ))}
          </select>
          <p className="text-2xs text-dim mt-1">
            Shown after login and when you open the app. The Dashboard stays in the sidebar.
          </p>
        </div>
        {error && <div className="form-error">{error}</div>}
      </div>
    </section>
  );
}

// ─── Calendar feed ─────────────────────────────────────────────

function CalendarSection() {
  return (
    <section className="mb-8">
      <div className="mb-3"><span className="label">Calendar subscription</span></div>
      <div className="bg-surface border border-secondary rounded-sm px-4 py-3 max-w-md">
        <CalendarSubscribePanel />
      </div>
    </section>
  );
}

// ─── Sessions ──────────────────────────────────────────────────

function SessionsSection() {
  const [error, setError] = useState("");
  const [busy, setBusy]   = useState(false);

  const signOutEverywhere = async () => {
    if (!confirm("Sign out on all devices, including this one?")) return;
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/account/sessions", { method: "DELETE" });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setError(json.error ?? "Error");
        return;
      }
      await signOut({ callbackUrl: "/login" });
    } catch {
      setError("Network error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mb-8">
      <div className="mb-3"><span className="label">Sessions</span></div>
      <div className="flex items-center justify-between gap-4 max-w-md
                      bg-surface border border-secondary rounded-sm px-4 py-3">
        <div>
          <div className="text-xs font-medium text-ink mb-0.5">Sign out everywhere</div>
          <div className="text-2xs text-muted">
            Ends all sessions on every device, e.g. after using a shared computer.
            Calendar subscription links stay valid (see above).
          </div>
          {error && <div className="form-error mt-1">{error}</div>}
        </div>
        <button onClick={signOutEverywhere} disabled={busy} className="btn-ghost shrink-0">
          {busy ? "…" : "Sign out all"}
        </button>
      </div>
    </section>
  );
}

// ─── Page ──────────────────────────────────────────────────────

export default function AccountClient({
  username, role, permissions, createdAt, initialMuted, initialDueTomorrow, dueRemindersEnabled,
  initialTheme, initialStartPage,
}: Props) {
  return (
    <div className="p-4 sm:p-6 max-w-4xl overflow-y-auto">
      <div className="flex items-center justify-between mb-5 pb-4 border-b border-secondary">
        <h1 className="text-md font-semibold tracking-tight">Account</h1>
      </div>

      <section className="mb-8">
        <div className="mb-3"><span className="label">Profile</span></div>
        <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1.5 text-xs
                       bg-surface border border-secondary rounded-sm px-4 py-3 max-w-md m-0">
          <dt className="text-muted">Username</dt>
          <dd className="m-0 font-mono">@{username}</dd>
          <dt className="text-muted">Role</dt>
          <dd className="m-0">{role}</dd>
          <dt className="text-muted">Permissions</dt>
          <dd className="m-0">{permissions.length ? permissions.join(", ") : "—"}</dd>
          <dt className="text-muted">Joined</dt>
          <dd className="m-0">{new Date(createdAt).toLocaleDateString()}</dd>
        </dl>
        <p className="text-2xs text-dim mt-2 max-w-md">
          Usernames can't be changed: tasks, comments and the Obsidian vault reference them by name.
        </p>
      </section>

      <AppearanceSection initial={{ theme: initialTheme, startPage: initialStartPage }} />
      <PasswordSection username={username} />
      <NotificationsSection
        initial={{ mutedNotifications: initialMuted, remindDueTomorrow: initialDueTomorrow }}
        dueRemindersEnabled={dueRemindersEnabled}
      />
      <CalendarSection />
      <SessionsSection />
    </div>
  );
}
