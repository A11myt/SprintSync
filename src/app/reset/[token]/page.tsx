import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { hashResetToken, isResetToken, isResetUsable } from "@/lib/password-reset";
import ResetForm from "./ResetForm";

export const dynamic = "force-dynamic";

export default async function ResetPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!isResetToken(token)) notFound();
  const reset = await db.passwordReset.findUnique({
    where:  { tokenHash: hashResetToken(token) },
    select: { expiresAt: true, usedAt: true, user: { select: { username: true } } },
  });
  if (!reset || !isResetUsable(reset)) notFound();

  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="w-[min(360px,95vw)]">
        <div className="mb-6 text-center">
          <div className="font-mono text-sm font-bold tracking-tight mb-1">
            Vault<span className="text-primary">Board</span>
          </div>
          <div className="text-2xs text-muted">Set a new password for @{reset.user.username}</div>
        </div>
        <div className="bg-surface border border-outline rounded-sm p-6">
          <ResetForm token={token} />
        </div>
      </div>
    </div>
  );
}
