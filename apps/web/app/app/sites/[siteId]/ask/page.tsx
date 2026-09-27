"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Alert, Button, Card, Spinner, cx } from "@/components/ui";
import {
  describeToolCall,
  useAIStatus,
  useAsk,
  useConversation,
  useConversations,
  useDeleteConversation,
  type Answer,
  type Exchange,
  type Statement,
  type ToolCall,
} from "@/lib/ai";

const SUGGESTIONS = [
  "Which traffic source brings the most revenue this month?",
  "Why did revenue change this week?",
  "Which landing pages convert best?",
  "Are slow pages costing us conversions?",
];

export default function AskPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Ask />
    </Suspense>
  );
}

function Ask() {
  const { siteId } = useParams<{ siteId: string }>();
  const router = useRouter();
  const params = useSearchParams();
  const conversationId = params.get("c");
  const status = useAIStatus(siteId);
  const conversations = useConversations(siteId);

  const select = (id: string | null) =>
    router.replace(`/app/sites/${siteId}/ask${id ? `?c=${id}` : ""}`, {
      scroll: false,
    });

  if (status.isPending) return <Spinner />;
  if (status.error) return <Alert>{status.error.message}</Alert>;

  return (
    <div className="grid gap-6 md:grid-cols-[14rem_1fr]">
      <aside className="flex flex-col gap-2" aria-label="Conversations">
        <Button variant="secondary" onClick={() => select(null)} className="w-full">
          New question
        </Button>
        <ConversationList siteId={siteId} activeId={conversationId} onSelect={select} list={conversations.data ?? []} />
      </aside>
      <section className="min-w-0">
        {!status.data.configured ? (
          <Alert kind="info">
            The AI analyst isn’t set up on this server. An administrator can enable it by setting ANTHROPIC_API_KEY for the API
            service.
          </Alert>
        ) : !status.data.enabled ? (
          <Alert kind="info">
            The AI analyst is turned off for this site. Turn it on in{" "}
            <Link className="underline" href={`/app/sites/${siteId}/settings`}>
              Settings
            </Link>
            .
          </Alert>
        ) : (
          <Thread key={conversationId ?? "new"} siteId={siteId} conversationId={conversationId} onCreated={select} />
        )}
        <p className="mt-6 text-xs text-muted">
          The analyst works only with the aggregated, privacy-protected numbers shown in this dashboard. Every number in an answer
          is checked against the data it came from; anything that couldn’t be checked is marked.
          {status.data.configured && status.data.daily_limit > 0 && (
            <>
              {" "}
              {status.data.used_today} of {status.data.daily_limit} questions used in the last 24 hours on your account.
            </>
          )}
        </p>
      </section>
    </div>
  );
}

function ConversationList({
  siteId,
  activeId,
  onSelect,
  list,
}: {
  siteId: string;
  activeId: string | null;
  onSelect: (id: string | null) => void;
  list: { id: string; title: string }[];
}) {
  const del = useDeleteConversation(siteId);
  if (list.length === 0)
    return <p className="px-1 text-xs text-muted">Your questions will appear here. Only you can see them.</p>;
  return (
    <ul className="flex flex-col gap-0.5">
      {list.map((c) => (
        <li key={c.id} className="group flex items-center">
          <button
            onClick={() => onSelect(c.id)}
            aria-current={c.id === activeId ? "page" : undefined}
            className={cx(
              "min-w-0 flex-1 truncate rounded-md px-2 py-1.5 text-left text-sm",
              c.id === activeId ? "bg-surface-2 font-medium" : "text-muted hover:bg-surface-2 hover:text-text",
            )}
          >
            {c.title}
          </button>
          <button
            aria-label={`Delete “${c.title}”`}
            title="Delete"
            onClick={() =>
              del.mutate(c.id, {
                onSuccess: () => c.id === activeId && onSelect(null),
              })
            }
            className="ml-1 rounded px-1.5 text-muted opacity-0 group-hover:opacity-100 hover:text-danger focus:opacity-100"
          >
            ×
          </button>
        </li>
      ))}
    </ul>
  );
}

function Thread({
  siteId,
  conversationId,
  onCreated,
}: {
  siteId: string;
  conversationId: string | null;
  onCreated: (id: string) => void;
}) {
  const conv = useConversation(siteId, conversationId);
  const ask = useAsk(siteId);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const exchanges = conv.data?.exchanges ?? [];

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [exchanges.length, pending]);

  const submit = (question: string) => {
    const q = question.trim();
    if (!q || ask.isPending) return;
    setPending(q);
    setDraft("");
    ask.mutate(
      { question: q, conversationId },
      {
        onSuccess: (res) => {
          if (!conversationId) onCreated(res.conversation_id);
        },
        onError: () => setDraft(q),
        onSettled: () => setPending(null),
      },
    );
  };

  if (conversationId && conv.isPending) return <Spinner />;
  if (conv.error) return <Alert>{conv.error.message}</Alert>;

  return (
    <div className="flex flex-col gap-6">
      {exchanges.length === 0 && !pending && (
        <div className="py-6">
          <h2 className="text-lg font-semibold tracking-tight">Ask about your traffic and revenue</h2>
          <p className="mt-1 text-sm text-muted">Answers come with the numbers behind them, checked against your data.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                onClick={() => submit(s)}
                className="rounded-full border border-border bg-surface px-3 py-1.5 text-sm hover:border-accent hover:text-accent"
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      )}
      {exchanges.map((ex) => (
        <ExchangeView key={ex.id} ex={ex} />
      ))}
      {pending && (
        <div className="flex flex-col gap-3">
          <Question text={pending} />
          <Card className="flex items-center gap-3 p-4 text-sm text-muted">
            <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />
            Looking at your data… this can take up to a minute.
          </Card>
        </div>
      )}
      {ask.error && <Alert>{ask.error.message}</Alert>}
      <div ref={end} />
      <Composer draft={draft} setDraft={setDraft} onSubmit={submit} busy={ask.isPending} followUp={exchanges.length > 0} />
    </div>
  );
}

function Composer({
  draft,
  setDraft,
  onSubmit,
  busy,
  followUp,
}: {
  draft: string;
  setDraft: (v: string) => void;
  onSubmit: (q: string) => void;
  busy: boolean;
  followUp: boolean;
}) {
  const send = (e: FormEvent) => {
    e.preventDefault();
    onSubmit(draft);
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      onSubmit(draft);
    }
  };
  return (
    <form
      onSubmit={send}
      className="sticky bottom-4 flex items-end gap-2 rounded-lg border border-border bg-surface p-2 shadow-sm"
    >
      <label htmlFor="question" className="sr-only">
        Your question
      </label>
      <textarea
        id="question"
        rows={2}
        maxLength={1000}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKey}
        placeholder={followUp ? "Ask a follow-up…" : "e.g. Which campaigns brought paying customers last month?"}
        className="min-h-10 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-muted"
      />
      <Button type="submit" loading={busy} disabled={!draft.trim()}>
        Ask
      </Button>
    </form>
  );
}

function Question({ text }: { text: string }) {
  return <div className="ml-auto max-w-[85%] rounded-lg bg-surface-2 px-3.5 py-2 text-sm whitespace-pre-wrap">{text}</div>;
}

function ExchangeView({ ex }: { ex: Exchange }) {
  return (
    <div className="flex flex-col gap-3">
      <Question text={ex.question} />
      <AnswerCard answer={ex.answer} calls={ex.tool_calls} />
    </div>
  );
}

function Check({ s }: { s: { verified: boolean; problems?: string[] } }) {
  if (s.verified) {
    return (
      <span
        className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-good text-[10px] text-white"
        title="Verified against the data"
        aria-label="Verified"
      >
        ✓
      </span>
    );
  }
  return (
    <span
      className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-warning text-[10px] font-bold text-white"
      title={(s.problems ?? []).join("\n") || "Could not be verified"}
      aria-label="Not verified"
    >
      !
    </span>
  );
}

function Unverified({ s }: { s: Statement | { verified: boolean; problems?: string[] } }) {
  if (s.verified || !s.problems?.length) return null;
  return <p className="mt-0.5 text-xs text-warning">Not verified: {s.problems.join("; ")}</p>;
}

function AnswerCard({ answer, calls }: { answer: Answer; calls: ToolCall[] }) {
  if (answer.refused) {
    return <Card className="p-4 text-sm text-muted">{answer.message}</Card>;
  }
  const byId = new Map(calls.map((c) => [c.id, c]));
  return (
    <Card className="flex flex-col gap-4 p-4">
      <div>
        <p className="text-base leading-relaxed font-medium">{answer.headline.text}</p>
        <Unverified s={answer.headline} />
        <p className={cx("mt-2 inline-flex items-center gap-1.5 text-xs", answer.verified ? "text-good" : "text-warning")}>
          <Check s={answer} />
          {answer.verified ? "Every number checked against your data" : "Some numbers couldn’t be checked — they’re marked below"}
        </p>
      </div>

      {answer.facts.length > 0 && (
        <Block title="Findings">
          <ul className="flex flex-col gap-2.5">
            {answer.facts.map((f, i) => (
              <li key={i} className="flex gap-2 text-sm">
                <Check s={f} />
                <div className="min-w-0">
                  <p>{f.text}</p>
                  <Unverified s={f} />
                  {f.evidence.length > 0 && (
                    <p className="mt-1 flex flex-wrap gap-1">
                      {f.evidence.map((id) => (
                        <span key={id} className="rounded bg-surface-2 px-1.5 py-0.5 text-xs text-muted">
                          {byId.has(id) ? describeToolCall(byId.get(id)!) : "unknown source"}
                        </span>
                      ))}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Block>
      )}

      {answer.calculations.length > 0 && (
        <Block title="Calculations">
          <ul className="flex flex-col gap-2">
            {answer.calculations.map((c, i) => (
              <li key={i} className="flex gap-2 text-sm">
                <Check s={c} />
                <div className="min-w-0">
                  <p>{c.description}</p>
                  <p className="font-mono text-xs break-all text-muted">
                    {c.formula} = <span className="text-text">{c.result}</span>
                  </p>
                  <Unverified s={c} />
                </div>
              </li>
            ))}
          </ul>
        </Block>
      )}

      {answer.recommendations.length > 0 && (
        <Block title="What to do next">
          <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm">
            {answer.recommendations.map((r, i) => (
              <li key={i}>
                {r.text}
                <Unverified s={r} />
              </li>
            ))}
          </ul>
        </Block>
      )}

      {answer.assumptions.length > 0 && (
        <Block title="Assumptions">
          <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-muted">
            {answer.assumptions.map((a, i) => (
              <li key={i}>{a}</li>
            ))}
          </ul>
        </Block>
      )}

      {calls.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-xs text-muted hover:text-text">
            Data used ({calls.length} {calls.length === 1 ? "query" : "queries"})
          </summary>
          <ul className="mt-2 flex flex-col gap-2">
            {calls.map((c) => (
              <li key={c.id}>
                <details>
                  <summary className="cursor-pointer text-xs">
                    {describeToolCall(c)}
                    {c.error && <span className="text-danger"> — failed</span>}
                  </summary>
                  <pre className="mt-1 max-h-64 overflow-auto rounded bg-surface-2 p-2 text-[11px] leading-snug">
                    {c.error ?? JSON.stringify(c.result, null, 2)}
                  </pre>
                </details>
              </li>
            ))}
          </ul>
        </details>
      )}
    </Card>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="mb-2 text-xs font-medium tracking-wide text-muted uppercase">{title}</h3>
      {children}
    </div>
  );
}
