"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { PASSWORD_MIN_LENGTH } from "@/lib/credentials";

export default function ResetForm({ token }: { token: string }) {
  const router = useRouter();
  const [error, setError]     = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError("");
    const fd       = new FormData(e.currentTarget);
    const password = fd.get("password") as string;
    const confirm  = fd.get("confirm")  as string;
    if (password !== confirm) { setError("Passwords do not match."); return; }

    setLoading(true);
    try {
      const res = await fetch(`/api/reset/${token}`, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ password }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setError(json.error ?? "Something went wrong."); return; }

      const result = await signIn("credentials", { username: json.username, password, redirect: false });
      router.push(result?.error ? "/login" : "/start");
      router.refresh();
    } catch {
      setError("Network error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      {error && <div className="form-error">{error}</div>}
      <div className="field">
        <label className="field-label" htmlFor="reset-pw">New password</label>
        <input id="reset-pw" type="password" name="password" minLength={PASSWORD_MIN_LENGTH}
               autoComplete="new-password" className="field-input" autoFocus required />
      </div>
      <div className="field">
        <label className="field-label" htmlFor="reset-confirm">Confirm password</label>
        <input id="reset-confirm" type="password" name="confirm" minLength={PASSWORD_MIN_LENGTH}
               autoComplete="new-password" className="field-input" required />
      </div>
      <button type="submit" disabled={loading} className="btn-primary w-full justify-center mt-1">
        {loading ? "Saving…" : "Set password & sign in"}
      </button>
    </form>
  );
}
