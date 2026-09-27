"use client";

import { useSearchParams } from "next/navigation";

// Confirms an account deletion after the redirect from account settings.
export function AccountDeletedNotice() {
  if (useSearchParams().get("account") !== "deleted") return null;
  return (
    <div role="status" className="bg-accent-soft px-4 py-3 text-center text-sm">
      Your account was deleted. Your websites and all their data are being removed.
    </div>
  );
}
