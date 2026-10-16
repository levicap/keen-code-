"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Alert, Button, Mascot, Spinner, cx } from "@/components/ui";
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
    // A conversations card beside a chat card, filling the space below the top bar.
    <div className="flex h-[calc(100dvh-11rem)] min-h-[32rem] gap-5">
      <aside
        aria-label="Conversations"
        className="hidden w-[272px] shrink-0 flex-col gap-1.5 rounded-[18px] border border-border bg-surface p-3.5 md:flex"
      >
        <button
          type="button"
          onClick={() => select(null)}
          className="mb-2 inline-flex h-[42px] w-full shrink-0 items-center justify-center gap-2 rounded-[11px] bg-text text-sm font-semibold text-bg transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-(--ring) focus-visible:outline-none"
        >
          <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" className="size-3.5">
            <path d="M12 5v14M5 12h14" />
          </svg>
          New chat
        </button>
        <p className="mx-2 mt-1.5 mb-1 text-xs tracking-[0.05em] text-muted uppercase">Recent</p>
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
          <ConversationList siteId={siteId} activeId={conversationId} onSelect={select} list={conversations.data ?? []} />
        </div>
        <p className="mx-2 mt-2 text-xs leading-normal text-muted">
          Uses only the aggregated, privacy-protected numbers in this dashboard.
          {status.data.configured && status.data.daily_limit > 0 && (
            <>
              {" "}
              {status.data.used_today}/{status.data.daily_limit} questions in the last 24 h.
            </>
          )}
        </p>
      </aside>
      <section className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-[18px] border border-border bg-surface">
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
            <div className="flex max-w-md flex-col items-center gap-4 text-center">
            <Mascot className="w-28" />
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
  list: { id: string; title: string; updated_at?: string }[];
}) {
  const del = useDeleteConversation(siteId);
  if (list.length === 0) return <p className="px-2 text-[13px] text-muted">Your chats will appear here. Only you can see them.</p>;
  return (
    <ul className="flex flex-col gap-0.5">
      {list.map((c) => (
        <li
          key={c.id}
          className={cx(
            "group flex items-center rounded-[10px] transition-colors",
            c.id === activeId ? "bg-surface-2" : "hover:bg-surface-2/60",
          )}
        >
          <button
            onClick={() => onSelect(c.id)}
            aria-current={c.id === activeId ? "page" : undefined}
            className="min-w-0 flex-1 rounded-[10px] px-2.5 py-2 text-left"
          >
            <span className="block truncate text-sm font-medium">{c.title}</span>
            {c.updated_at && <span className="block text-xs text-muted">{when(c.updated_at)}</span>}
          </button>
          <button
            aria-label={`Delete “${c.title}”`}
            title="Delete"
            onClick={() =>
              del.mutate(c.id, {
                onSuccess: () => c.id === activeId && onSelect(null),
              })
            }
            className="mr-1 flex size-7 shrink-0 items-center justify-center rounded-md text-muted opacity-0 group-hover:opacity-100 hover:bg-surface hover:text-danger focus:opacity-100"
          >
            <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="size-3.5">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </li>
      ))}
    </ul>
  );
}

// when labels a chat by its last activity: Today, Yesterday or a short date.
function when(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(new Date()) - day(d)) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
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
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border/60 px-4 sm:px-5">
        <AnalystAvatar />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{conv.data?.conversation.title ?? "AI analyst"}</p>
          <p className="flex items-center gap-1.5 text-xs text-muted">
            <span className="size-1.5 rounded-full bg-good" aria-hidden />
            Answers checked against your data
          </p>
        </div>
        <Button variant="secondary" onClick={onNew} className="md:hidden">
          New chat
        </Button>
      </header>

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto" aria-live="polite">
        <div className="mx-auto flex min-h-full max-w-[860px] flex-col gap-[18px] px-4 py-6 sm:px-7 sm:py-7">
          {conversationId && conv.isPending && <Spinner />}
          {conv.error && <Alert>{conv.error.message}</Alert>}
          {empty && !(conversationId && conv.isPending) && (
            <div className="m-auto flex w-full max-w-[620px] flex-col items-center gap-[18px] py-4 text-center">
              <Mascot className="w-32 sm:w-40" label="Kee, the Keen mascot" />
              <h1 className="text-[24px] font-bold tracking-[-0.02em] sm:text-[28px]">How can I help with your numbers?</h1>
              <p className="max-w-md text-[14.5px] text-muted">
                Ask about traffic, conversions or revenue. Every number in my answers is checked against your data.
              </p>
              <div className="grid w-full gap-2.5 sm:grid-cols-2">
                {SUGGESTIONS.map((q) => (
                  <button
                    key={q}
                    onClick={() => submit(q)}
                    className="min-h-11 rounded-xl border border-border bg-surface px-3.5 py-3 text-left text-sm transition-colors hover:bg-surface-2/60 focus-visible:ring-2 focus-visible:ring-(--ring) focus-visible:outline-none"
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

      <div className="shrink-0 border-t border-border/60 px-4 py-4 sm:px-5">
        <div className="mx-auto max-w-[860px]">
          <Composer draft={draft} setDraft={setDraft} onSubmit={submit} busy={ask.isPending} followUp={exchanges.length > 0} />
        </div>
      </div>
    </>
  );
}

function AnalystAvatar() {
  return (
    <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-accent-soft text-accent">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4">
        <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />
      </svg>
    </span>
  );
}

function AnalystMessage({ children }: { children: ReactNode }) {
  return (
    <div className="flex max-w-[780px] items-start gap-3">
      <AnalystAvatar />
      <div className="min-w-0 flex-1 pt-1">{children}</div>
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
    <form onSubmit={send} className="flex items-end gap-2.5">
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
        className="max-h-40 min-h-12 min-w-0 flex-1 resize-none rounded-xl border border-border bg-surface px-3.5 py-3 text-[15px] text-text outline-none placeholder:text-muted/70 focus:border-accent focus:ring-2 focus:ring-(--ring)"
      />
      <button
        type="submit"
        disabled={!draft.trim() || busy}
        aria-label="Send"
        className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-accent text-on-accent transition-opacity hover:bg-accent-strong focus-visible:ring-2 focus-visible:ring-(--ring) focus-visible:outline-none disabled:opacity-40"
      >
        {busy ? (
          <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />
        ) : (
          <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="size-[18px]">
            <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </button>
    </form>
  );
}

function Question({ text }: { text: string }) {
  return (
    <div className="ml-auto max-w-[85%] rounded-[16px_16px_4px_16px] bg-surface-2 px-4 py-3 text-[15px] whitespace-pre-wrap text-text sm:max-w-[75%]">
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
        className="mt-[3px] inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-good-soft text-good"
        title="Verified against the data"
        aria-label="Verified"
        role="img"
      >
        <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" className="size-2.5">
          <path d="M5 12l5 5L20 7" />
        </svg>
      </span>
    );
  }
  return (
    <span
      className="mt-[3px] inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-warning-soft text-[10px] font-bold text-warning"
      title={(s.problems ?? []).join("\n") || "Could not be verified"}
      aria-label="Not verified"
      role="img"
    >
      !
    </span>
  );
}

function Unverified({ s }: { s: Statement | { verified: boolean; problems?: string[] } }) {
  if (s.verified || !s.problems?.length) return null;
  return <p className="mt-0.5 text-xs text-warning">Not verified: {s.problems.join("; ")}</p>;
}

// AnswerBody renders an answer as a chat reply: a verification badge, the
// headline and findings up front, next steps, then the calculations and raw
// data folded away.
function AnswerBody({ answer, calls }: { answer: Answer; calls: ToolCall[] }) {
  if (answer.refused) return <p className="text-[15px] leading-relaxed">{answer.message}</p>;
  const byId = new Map(calls.map((c) => [c.id, c]));
  const details = answer.calculations.length + answer.assumptions.length + calls.length;
  return (
    <div className="flex flex-col gap-3 text-[15px] leading-relaxed">
      <span
        className={cx(
          "inline-flex items-center gap-1.5 self-start rounded-full px-2.5 py-[3px] text-xs font-semibold",
          answer.verified ? "bg-good-soft text-good" : "bg-warning-soft text-warning",
        )}
        title={answer.verified ? "Verified against the data" : "Some numbers couldn’t be checked; they’re marked"}
      >
        {answer.verified ? (
          <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="size-3">
            <path d="M5 12l5 5L20 7" />
          </svg>
        ) : (
          <span aria-hidden className="font-bold">
            !
          </span>
        )}
        {answer.verified ? "Verified" : "Partly verified"}
        <span className="sr-only">
          {answer.verified ? ": all numbers checked against your data" : ": some numbers couldn’t be checked; they’re marked"}
        </span>
      </span>

      <div>
        <p className="font-semibold">{answer.headline.text}</p>
        <Unverified s={answer.headline} />
      </div>

      {answer.facts.length > 0 && (
        <ul className="flex flex-col gap-2.5">
          {answer.facts.map((f, i) => (
            <li key={i} className="flex gap-2.5">
              <Check s={f} />
              <div className="min-w-0">
                <p>{f.text}</p>
                <Unverified s={f} />
                {f.evidence.length > 0 && (
                  <p className="mt-1.5 flex flex-wrap gap-1">
                    {f.evidence.map((id) => (
                      <span key={id} className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[11.5px] leading-normal text-muted">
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

      {details > 0 && (
        <details className="group overflow-hidden rounded-xl border border-border">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 bg-surface-2/60 px-3.5 py-2.5 text-sm font-semibold hover:bg-surface-2 [&::-webkit-details-marker]:hidden">
            Show the numbers behind this
            <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0 text-muted transition-transform group-open:rotate-180">
              <path d="M6 9l6 6 6-6" />
            </svg>
          </summary>
          <div className="flex flex-col gap-3.5 p-3.5 text-[13.5px]">
            {answer.assumptions.length > 0 && (
              <Block title="Assumptions">
                <ul className="flex list-disc flex-col gap-1 pl-5 text-muted">
                  {answer.assumptions.map((a, i) => (
                    <li key={i}>{a}</li>
                  ))}
                </ul>
              </Block>
            )}
            {answer.calculations.length > 0 && (
              <Block title="Calculations">
                <ul className="flex flex-col gap-2.5">
                  {answer.calculations.map((c, i) => (
                    <li key={i} className="flex gap-2.5">
                      <Check s={c} />
                      <div className="min-w-0 flex-1">
                        <p>{c.description}</p>
                        <p className="mt-1 rounded-[10px] bg-[#1a1a19] px-3 py-2 font-mono text-[12.5px] break-all text-[#e9e7e1]">
                          {c.formula} = <span className="font-semibold text-white">{c.result}</span>
                        </p>
                        <Unverified s={c} />
                      </div>
                    </li>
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
                        <summary className="cursor-pointer text-muted hover:text-text">
                          {describeToolCall(c)}
                          {c.error && <span className="text-danger"> (failed)</span>}
                        </summary>
                        <pre className="mt-1.5 max-h-64 overflow-auto rounded-[10px] bg-[#1a1a19] p-3 font-mono text-[11.5px] leading-snug text-[#e9e7e1]">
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

      {answer.recommendations.length > 0 && (
        <div className="rounded-xl bg-accent-soft p-3.5">
          <p className="mb-1.5 text-sm font-semibold">What I’d do next</p>
          <ul className="flex list-disc flex-col gap-1 pl-[18px] text-sm">
            {answer.recommendations.map((r, i) => (
              <li key={i}>
                {r.text}
                <Unverified s={r} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="mb-1.5 text-[13px] font-semibold">{title}</h3>
      {children}
    </div>
  );
}
