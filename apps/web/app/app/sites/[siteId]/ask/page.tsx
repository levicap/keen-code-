import { redirect } from "next/navigation";

// Keep old bookmarks working without exposing the removed Ask AI interface.
// Existing conversations and the independent MCP integration are preserved.
export default async function AskPage({ params }: { params: Promise<{ siteId: string }> }) {
  const { siteId } = await params;
  redirect(`/app/sites/${siteId}`);
}
