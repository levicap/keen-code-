-- +goose Up

-- AI analyst conversations. Only aggregated, threshold-suppressed analytics
-- ever reach the model; these tables store the questions, structured
-- answers and the tool calls (with their aggregated results) behind them.
CREATE TABLE ai_conversations (
    id              uuid PRIMARY KEY,
    site_id         uuid NOT NULL REFERENCES sites (id) ON DELETE CASCADE,
    organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    user_id         uuid REFERENCES users (id) ON DELETE SET NULL,
    title           text NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ai_conversations_site_idx ON ai_conversations (site_id, updated_at DESC);

CREATE TABLE ai_messages (
    id              uuid PRIMARY KEY,
    conversation_id uuid NOT NULL REFERENCES ai_conversations (id) ON DELETE CASCADE,
    organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    role            text NOT NULL CHECK (role IN ('user', 'assistant')),
    question        text NOT NULL DEFAULT '',
    answer          jsonb,           -- structured answer (facts, calculations, assumptions, recommendations)
    tool_calls      jsonb NOT NULL DEFAULT '[]'::jsonb, -- tools run, with their aggregated results (the answer's evidence)
    model           text NOT NULL DEFAULT '',
    input_tokens    integer NOT NULL DEFAULT 0,
    output_tokens   integer NOT NULL DEFAULT 0,
    created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ai_messages_conversation_idx ON ai_messages (conversation_id, created_at);

-- Automated insights: deterministic, template-generated observations with the
-- numbers they are based on.
CREATE TABLE insights (
    id              uuid PRIMARY KEY,
    site_id         uuid NOT NULL REFERENCES sites (id) ON DELETE CASCADE,
    organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    kind            text NOT NULL,
    dedupe_key      text NOT NULL,
    severity        text NOT NULL CHECK (severity IN ('positive', 'info', 'warning')),
    title           text NOT NULL,
    body            text NOT NULL,
    evidence        jsonb NOT NULL,
    period_start    timestamptz NOT NULL,
    period_end      timestamptz NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX insights_dedupe_key ON insights (site_id, kind, dedupe_key, period_end);
CREATE INDEX insights_site_idx ON insights (site_id, created_at DESC);

-- +goose Down
DROP TABLE insights;
DROP TABLE ai_messages;
DROP TABLE ai_conversations;
