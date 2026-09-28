"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Alert, Button, Spinner, cx } from "@/components/ui";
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
  const ready = status.data.configured && status.data.enabled;

  return (
    // A chat window filling the space between the top bar and the dock.
    <div className="flex h-[calc(100dvh-15rem)] min-h-[30rem] overflow-hidden rounded-2xl border border-border bg-surface shadow-sm">
      <aside
        aria-label="Conversations"
        className="hidden w-60 shrink-0 flex-col gap-2 border-r border-border bg-surface-2/40 p-3 md:flex"
      >
        <Button variant="secondary" onClick={() => select(null)} className="w-full">
          + New chat
        </Button>
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
          <ConversationList siteId={siteId} activeId={conversationId} onSelect={select} list={conversations.data ?? []} />
        </div>
        <p className="px-1 text-[11px] leading-snug text-muted">
          Uses only the aggregated, privacy-protected numbers in this dashboard.
          {status.data.configured && status.data.daily_limit > 0 && (
            <>
              {" "}
              {status.data.used_today}/{status.data.daily_limit} questions in the last 24 h.
            </>
          )}
        </p>
      </aside>
      <section className="flex min-w-0 flex-1 flex-col">
        {ready ? (
          <Thread
            key={conversationId ?? "new"}
            siteId={siteId}
            conversationId={conversationId}
            onCreated={select}
            onNew={() => select(null)}
          />
        ) : (
          <div className="flex flex-1 items-center justify-center p-6">
            <Alert kind="info">
              {!status.data.configured ? (
                <>
                  The AI analyst isn’t set up on this server. An administrator can enable it by setting ANTHROPIC_API_KEY for the
                  API service.
                </>
              ) : (
                <>
                  The AI analyst is turned off for this site. Turn it on in{" "}
                  <Link className="underline" href={`/app/sites/${siteId}/settings`}>
                    Settings
                  </Link>
                  .
                </>
              )}
            </Alert>
          </div>
        )}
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
  if (list.length === 0) return <p className="px-1 text-xs text-muted">Your chats will appear here. Only you can see them.</p>;
  return (
    <ul className="flex flex-col gap-0.5">
      {list.map((c) => (
        <li key={c.id} className="group flex items-center">
          <button
            onClick={() => onSelect(c.id)}
            aria-current={c.id === activeId ? "page" : undefined}
            className={cx(
              "min-w-0 flex-1 truncate rounded-lg px-2.5 py-2 text-left text-sm",
              c.id === activeId ? "bg-surface font-medium shadow-sm" : "text-muted hover:bg-surface hover:text-text",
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
  onNew,
}: {
  siteId: string;
  conversationId: string | null;
  onCreated: (id: string) => void;
  onNew: () => void;
}) {
  const conv = useConversation(siteId, conversationId);
  const ask = useAsk(siteId);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const exchanges = conv.data?.exchanges ?? [];

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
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

  const empty = exchanges.length === 0 && !pending;

  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border px-4">
        <AnalystAvatar />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{conv.data?.conversation.title ?? "AI analyst"}</p>
          <p className="flex items-center gap-1.5 text-[11px] text-muted">
            <span className="size-1.5 rounded-full bg-good" aria-hidden />
            Answers checked against your data
          </p>
        </div>
        <Button variant="ghost" onClick={onNew} className="md:hidden">
          New chat
        </Button>
      </header>

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto" aria-live="polite">
        <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
          {conversationId && conv.isPending && <Spinner />}
          {conv.error && <Alert>{conv.error.message}</Alert>}
          {empty && !(conversationId && conv.isPending) && (
            <div className="flex flex-col items-center py-8 text-center">
              <AnalystAvatar large />
              <h2 className="mt-4 text-lg font-semibold tracking-tight">How can I help with your numbers?</h2>
              <p className="mt-1 max-w-md text-sm text-muted">
                Ask about traffic, conversions or revenue. Every number in my answers is checked against your data.
              </p>
              <div className="mt-6 grid w-full max-w-xl gap-2 sm:grid-cols-2">
                {SUGGESTIONS.map((q) => (
                  <button
                    key={q}
                    onClick={() => submit(q)}
                    className="rounded-xl border border-border bg-surface px-3.5 py-3 text-left text-sm transition-colors hover:border-accent/60 hover:bg-accent/5"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}
          {exchanges.map((ex) => (
            <ExchangeView key={ex.id} ex={ex} />
          ))}
          {pending && (
            <>
              <Question text={pending} />
              <AnalystMessage>
                <span className="flex items-center gap-2 text-sm text-muted">
                  <span className="flex gap-1" aria-hidden>
                    {[0, 150, 300].map((d) => (
                      <span
                        key={d}
                        className="size-1.5 animate-bounce rounded-full bg-muted motion-reduce:animate-none"
                        style={{ animationDelay: `${d}ms` }}
                      />
                    ))}
                  </span>
                  Looking at your data…
                </span>
              </AnalystMessage>
            </>
          )}
          {ask.error && <Alert>{ask.error.message}</Alert>}
        </div>
      </div>

      <div className="shrink-0 border-t border-border px-4 py-3">
        <div className="mx-auto max-w-3xl">
          <Composer draft={draft} setDraft={setDraft} onSubmit={submit} busy={ask.isPending} followUp={exchanges.length > 0} />
        </div>
      </div>
    </>
  );
}

function AnalystAvatar({ large }: { large?: boolean }) {
  return (
    <span
      aria-hidden
      className={cx(
        "flex shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-violet-600 via-indigo-500 to-sky-400 text-white shadow-[0_0_14px_1px_rgba(124,77,255,0.35)]",
        large ? "size-12" : "size-8",
      )}
    >
      <svg viewBox="0 0 24 24" fill="currentColor" className={large ? "size-6" : "size-4"}>
        <path d="M12 2l1.9 5.6L19.5 9.5l-5.6 1.9L12 17l-1.9-5.6L4.5 9.5l5.6-1.9L12 2zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z" />
      </svg>
    </span>
  );
}

function AnalystMessage({ children }: { children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <AnalystAvatar />
      <div className="min-w-0 flex-1 rounded-2xl rounded-tl-md border border-border bg-surface-2/50 px-4 py-3">{children}</div>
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
      className="flex items-end gap-2 rounded-2xl border border-border bg-surface p-1.5 pl-3 shadow-sm focus-within:border-accent/60"
    >
      <label htmlFor="question" className="sr-only">
        Message
      </label>
      <textarea
        id="question"
        rows={1}
        maxLength={1000}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          // Grow with the text, up to about six lines.
          e.target.style.height = "auto";
          e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
        }}
        onKeyDown={onKey}
        placeholder={followUp ? "Ask a follow-up…" : "Message the analyst…"}
        className="max-h-40 min-h-9 flex-1 resize-none bg-transparent py-2 text-sm outline-none placeholder:text-muted"
      />
      <button
        type="submit"
        disabled={!draft.trim() || busy}
        aria-label="Send"
        className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-on-accent transition-opacity hover:bg-accent-strong disabled:opacity-40"
      >
        {busy ? (
          <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />
        ) : (
          <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="size-4">
            <path d="M12 19V5m0 0l-6 6m6-6l6 6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </button>
    </form>
  );
}

function Question({ text }: { text: string }) {
  return (
    <div className="ml-auto max-w-[80%] rounded-2xl rounded-tr-md bg-accent px-4 py-2.5 text-sm whitespace-pre-wrap text-on-accent shadow-sm">
      {text}
    </div>
  );
}

function ExchangeView({ ex }: { ex: Exchange }) {
  return (
    <>
      <Question text={ex.question} />
      <AnalystMessage>
        <AnswerBody answer={ex.answer} calls={ex.tool_calls} />
      </AnalystMessage>
    </>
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

// AnswerBody renders an answer as a chat reply: the headline and findings up
// front, next steps, then the calculations and raw data folded away.
function AnswerBody({ answer, calls }: { answer: Answer; calls: ToolCall[] }) {
  if (answer.refused) return <p className="text-sm">{answer.message}</p>;
  const byId = new Map(calls.map((c) => [c.id, c]));
  const details = answer.calculations.length + answer.assumptions.length + calls.length;
  return (
    <div className="flex flex-col gap-3 text-sm leading-relaxed">
      <div>
        <p className="text-[15px] font-medium">{answer.headline.text}</p>
        <Unverified s={answer.headline} />
      </div>

      {answer.facts.length > 0 && (
        <ul className="flex flex-col gap-2">
          {answer.facts.map((f, i) => (
            <li key={i} className="flex gap-2">
              <Check s={f} />
              <div className="min-w-0">
                <p>{f.text}</p>
                <Unverified s={f} />
                {f.evidence.length > 0 && (
                  <p className="mt-1 flex flex-wrap gap-1">
                    {f.evidence.map((id) => (
                      <span key={id} className="rounded-md bg-surface px-1.5 py-0.5 text-[11px] text-muted">
                        {byId.has(id) ? describeToolCall(byId.get(id)!) : "unknown source"}
                      </span>
                    ))}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {answer.recommendations.length > 0 && (
        <div>
          <p className="mb-1 font-semibold">What I’d do next</p>
          <ul className="flex list-disc flex-col gap-1 pl-5">
            {answer.recommendations.map((r, i) => (
              <li key={i}>
                {r.text}
                <Unverified s={r} />
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-col gap-1 border-t border-border/70 pt-2 text-xs">
        <span className={cx("inline-flex items-center gap-1.5", answer.verified ? "text-good" : "text-warning")}>
          <Check s={answer} />
          {answer.verified ? "All numbers checked against your data" : "Some numbers couldn’t be checked — they’re marked"}
        </span>
        {details > 0 && (
          <details>
            <summary className="cursor-pointer text-muted hover:text-text">Show the numbers behind this</summary>
            <div className="mt-2 flex flex-col gap-3">
              {answer.calculations.length > 0 && (
                <Block title="Calculations">
                  <ul className="flex flex-col gap-2">
                    {answer.calculations.map((c, i) => (
                      <li key={i} className="flex gap-2">
                        <Check s={c} />
                        <div className="min-w-0">
                          <p>{c.description}</p>
                          <p className="font-mono break-all text-muted">
                            {c.formula} = <span className="text-text">{c.result}</span>
                          </p>
                          <Unverified s={c} />
                        </div>
                      </li>
                    ))}
                  </ul>
                </Block>
              )}
              {answer.assumptions.length > 0 && (
                <Block title="Assumptions">
                  <ul className="flex list-disc flex-col gap-1 pl-5 text-muted">
                    {answer.assumptions.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                </Block>
              )}
              {calls.length > 0 && (
                <Block title={`Data used (${calls.length})`}>
                  <ul className="flex flex-col gap-1.5">
                    {calls.map((c) => (
                      <li key={c.id}>
                        <details>
                          <summary className="cursor-pointer">
                            {describeToolCall(c)}
                            {c.error && <span className="text-danger"> — failed</span>}
                          </summary>
                          <pre className="mt-1 max-h-64 overflow-auto rounded-lg bg-surface p-2 text-[11px] leading-snug">
                            {c.error ?? JSON.stringify(c.result, null, 2)}
                          </pre>
                        </details>
                      </li>
                    ))}
                  </ul>
                </Block>
              )}
            </div>
          </details>
        )}
      </div>
    </div>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="mb-1.5 text-[11px] font-medium tracking-wide text-muted uppercase">{title}</h3>
      {children}
    </div>
  );
}
