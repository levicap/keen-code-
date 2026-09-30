"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import { Spinner } from "@/components/ui";
import { useHomeOrg } from "@/lib/queries";

// /app/billing forwards to the workspace's billing page. Stripe Checkout and
// the customer portal return here, since they don't know the workspace ID.
export default function BillingRedirect() {
  return (
    <Suspense fallback={<Spinner />}>
      <Redirect />
    </Suspense>
  );
}

function Redirect() {
  const router = useRouter();
  const params = useSearchParams();
  const home = useHomeOrg().data;
  useEffect(() => {
    if (home) router.replace(`/app/orgs/${home.id}/billing${params.size ? `?${params.toString()}` : ""}`);
  }, [home, params, router]);
  return <Spinner />;
}
