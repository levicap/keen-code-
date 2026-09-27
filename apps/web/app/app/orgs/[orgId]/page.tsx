"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import { Spinner } from "@/components/ui";

// Old organization URLs now lead to the websites list.
export default function OrgRedirect() {
  return (
    <Suspense fallback={<Spinner />}>
      <Redirect />
    </Suspense>
  );
}

function Redirect() {
  const router = useRouter();
  const params = useSearchParams().toString();
  useEffect(() => router.replace(`/app${params ? `?${params}` : ""}`), [router, params]);
  return <Spinner />;
}
