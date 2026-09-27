"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { safeNext, useSession } from "@/lib/session";

// Pages for signed-out visitors. Invitation and email-link pages are not
// listed: they work while signed in (accepting an invitation uses the session).
const SIGNED_OUT_ONLY = new Set(["/login", "/signup", "/forgot-password"]);

// SignedInRedirect sends already signed-in users on to the app instead of
// showing a login form that suggests they aren't.
export function SignedInRedirect() {
  const pathname = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  const user = useSession().data;
  useEffect(() => {
    if (user && SIGNED_OUT_ONLY.has(pathname)) router.replace(safeNext(params.get("next")));
  }, [user, pathname, params, router]);
  return null;
}
