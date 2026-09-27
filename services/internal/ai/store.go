package ai

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"keen/internal/tenant"
)

// ErrNotFound is returned for conversations outside the caller's scope.
var ErrNotFound = errors.New("conversation not found")

// Store keeps each user's conversations for a site. Conversations are
// private to the member who started them.
type Store struct{ Pool *pgxpool.Pool }

type Conversation struct {
	ID        uuid.UUID `json:"id"`
	Title     string    `json:"title"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

type Exchange struct {
	ID        uuid.UUID  `json:"id"`
	Question  string     `json:"question"`
	Answer    Answer     `json:"answer"`
	ToolCalls []ToolCall `json:"tool_calls"`
	Model     string     `json:"model"`
	CreatedAt time.Time  `json:"created_at"`
}

const historyTurns = 6

func title(question string) string {
	r := []rune(question)
	if len(r) > 80 {
		return string(r[:79]) + "…"
	}
	return question
}

// Start creates a conversation titled after its first question.
func (s *Store) Start(ctx context.Context, sc tenant.Scope, userID uuid.UUID, question string) (uuid.UUID, error) {
	id := uuid.Must(uuid.NewV7())
	_, err := s.Pool.Exec(ctx, `INSERT INTO ai_conversations (id, site_id, organization_id, user_id, title)
		VALUES ($1, $2, $3, $4, $5)`, id, sc.SiteID, sc.OrgID, userID, title(question))
	return id, err
}

// History returns the last few exchanges of a conversation, oldest first.
func (s *Store) History(ctx context.Context, sc tenant.Scope, userID, convID uuid.UUID) ([]Turn, error) {
	_, exchanges, err := s.Get(ctx, sc, userID, convID)
	if err != nil {
		return nil, err
	}
	if len(exchanges) > historyTurns {
		exchanges = exchanges[len(exchanges)-historyTurns:]
	}
	turns := make([]Turn, len(exchanges))
	for i, ex := range exchanges {
		turns[i] = Turn{Question: ex.Question, Answer: ex.Answer}
	}
	return turns, nil
}

// Record stores a question and its answer.
func (s *Store) Record(ctx context.Context, sc tenant.Scope, convID uuid.UUID, question string, res *Result) (Exchange, error) {
	answer, _ := json.Marshal(res.Answer)
	calls := res.ToolCalls
	if calls == nil {
		calls = []ToolCall{}
	}
	toolCalls, _ := json.Marshal(calls)
	ex := Exchange{ID: uuid.Must(uuid.NewV7()), Question: question, Answer: res.Answer, ToolCalls: calls, Model: res.Model}
	err := pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		now := time.Now()
		if _, err := tx.Exec(ctx, `INSERT INTO ai_messages (id, conversation_id, organization_id, role, question, created_at)
			VALUES ($1, $2, $3, 'user', $4, $5)`, uuid.Must(uuid.NewV7()), convID, sc.OrgID, question, now); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `INSERT INTO ai_messages (id, conversation_id, organization_id, role, answer, tool_calls, model, input_tokens, output_tokens, created_at)
			VALUES ($1, $2, $3, 'assistant', $4, $5, $6, $7, $8, $9) RETURNING created_at`,
			ex.ID, convID, sc.OrgID, answer, toolCalls, res.Model, res.InputTokens, res.OutputTokens, now.Add(time.Microsecond)).Scan(&ex.CreatedAt); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `UPDATE ai_conversations SET updated_at = now() WHERE id = $1 AND site_id = $2`, convID, sc.SiteID)
		return err
	})
	return ex, err
}

// List returns the user's conversations for the site, newest first.
func (s *Store) List(ctx context.Context, sc tenant.Scope, userID uuid.UUID) ([]Conversation, error) {
	rows, err := s.Pool.Query(ctx, `SELECT id, title, created_at, updated_at FROM ai_conversations
		WHERE site_id = $1 AND organization_id = $2 AND user_id = $3 ORDER BY updated_at DESC LIMIT 100`, sc.SiteID, sc.OrgID, userID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Conversation])
}

// Get returns a conversation with its exchanges.
func (s *Store) Get(ctx context.Context, sc tenant.Scope, userID, convID uuid.UUID) (Conversation, []Exchange, error) {
	var c Conversation
	err := s.Pool.QueryRow(ctx, `SELECT id, title, created_at, updated_at FROM ai_conversations
		WHERE id = $1 AND site_id = $2 AND organization_id = $3 AND user_id = $4`, convID, sc.SiteID, sc.OrgID, userID).
		Scan(&c.ID, &c.Title, &c.CreatedAt, &c.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return c, nil, ErrNotFound
	}
	if err != nil {
		return c, nil, err
	}
	rows, err := s.Pool.Query(ctx, `SELECT id, role, question, answer, tool_calls, model, created_at FROM ai_messages
		WHERE conversation_id = $1 AND organization_id = $2 ORDER BY created_at`, convID, sc.OrgID)
	if err != nil {
		return c, nil, err
	}
	defer rows.Close()
	out := []Exchange{}
	pending := ""
	for rows.Next() {
		var ex Exchange
		var role string
		var answer, calls []byte
		if err := rows.Scan(&ex.ID, &role, &ex.Question, &answer, &calls, &ex.Model, &ex.CreatedAt); err != nil {
			return c, nil, err
		}
		if role == "user" {
			pending = ex.Question
			continue
		}
		ex.Question = pending
		if err := json.Unmarshal(answer, &ex.Answer); err != nil {
			return c, nil, err
		}
		if err := json.Unmarshal(calls, &ex.ToolCalls); err != nil {
			return c, nil, err
		}
		out = append(out, ex)
	}
	return c, out, rows.Err()
}

// Delete removes a conversation and its messages.
func (s *Store) Delete(ctx context.Context, sc tenant.Scope, userID, convID uuid.UUID) error {
	tag, err := s.Pool.Exec(ctx, `DELETE FROM ai_conversations WHERE id = $1 AND site_id = $2 AND organization_id = $3 AND user_id = $4`,
		convID, sc.SiteID, sc.OrgID, userID)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return err
}

// UsageSince returns the organization's analyst questions since t (for rate limiting).
func (s *Store) UsageSince(ctx context.Context, orgID uuid.UUID, t time.Time) (int, error) {
	var n int
	err := s.Pool.QueryRow(ctx, `SELECT count(*) FROM ai_messages WHERE organization_id = $1 AND role = 'assistant' AND created_at >= $2`, orgID, t).Scan(&n)
	return n, err
}
