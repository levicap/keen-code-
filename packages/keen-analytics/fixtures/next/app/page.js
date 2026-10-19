import Link from "next/link";
import TestControls from "./test-controls";
export default function Page() {
  return <main><h1>Keen Next.js SDK local test</h1><p>Server crawler reporting runs before this page renders. No JavaScript is required for crawler collection.</p><Link href="/pricing">Pricing page</Link><p><TestControls /></p></main>;
}
