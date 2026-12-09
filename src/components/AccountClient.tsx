"use client";

import { useState } from "react";
import { signIn, signOut } from "next-auth/react";
import { PASSWORD_MIN_LENGTH } from "@/lib/credentials";

interface Props {
  username:    string;
  role:        string;
  permissions: string[];
  createdAt:   string;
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
            Calendar feed links stay valid (manage them under Calendar → Subscribe).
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

export default function AccountClient({ username, role, permissions, createdAt }: Props) {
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

      <PasswordSection username={username} />
      <SessionsSection />
    </div>
  );
}
