package api

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"

	"keen/internal/ai"
	"keen/internal/auth"
	"keen/internal/httpx"
	"keen/internal/insights"
	"keen/internal/tenant"
)

var (
	errAIUnavailable = httpx.NewError(http.StatusServiceUnavailable, "ai_unavailable", "The AI analyst is not configured on this server.")
	errAIDisabled    = httpx.NewError(http.StatusForbidden, "ai_disabled", "The AI analyst is turned off for this site.")
	errAIRateLimited = httpx.NewError(http.StatusTooManyRequests, "rate_limited", "Too many requests. Try again in a minute.")
	errAIQuota       = httpx.NewError(http.StatusTooManyRequests, "ai_quota", "Your organization has reached today's limit of analyst questions.")
	errAIFailed      = httpx.NewError(http.StatusBadGateway, "ai_failed", "The analyst couldn't answer right now. Try again.")
)

const (
	maxQuestionLen = 1000
	askTimeout     = 150 * time.Second
)

func (a *API) aiStatus(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	site, err := a.sites.Get(r.Context(), sc)
	if err != nil {
		return err
	}
	used, err := a.aiStore.UsageSince(r.Context(), sc.OrgID, time.Now().Add(-24*time.Hour))
	if err != nil {
		return err
	}
	out := map[string]any{"configured": a.analyst != nil, "enabled": site.AIEnabled, "daily_limit": a.cfg.AIDailyLimit, "used_today": used}
	if a.analyst != nil {
		out["model"] = a.analyst.Model
	}
	httpx.JSON(w, http.StatusOK, out)
	return nil
}

func (a *API) aiAsk(w http.ResponseWriter, r *http.Request, sess *auth.Session, sc tenant.Scope) error {
	var in struct {
		Question       string     `json:"question"`
		ConversationID *uuid.UUID `json:"conversation_id"`
	}
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	in.Question = strings.TrimSpace(in.Question)
	if in.Question == "" || utf8.RuneCountInString(in.Question) > maxQuestionLen {
		return httpx.Invalid(map[string]string{"question": "Ask a question of up to 1,000 characters."})
	}
	if a.analyst == nil {
		return errAIUnavailable
	}
	site, err := a.sites.Get(r.Context(), sc)
	if err != nil {
		return err
	}
	if !site.AIEnabled {
		return errAIDisabled
	}
	var history []ai.Turn
	if in.ConversationID != nil {
		if history, err = a.aiStore.History(r.Context(), sc, sess.User.ID, *in.ConversationID); err != nil {
			return aiErr(err)
		}
	}
	if !a.aiLimit.Allow(sess.User.ID.String()) {
		return errAIRateLimited
	}
	if a.cfg.AIDailyLimit > 0 {
		used, err := a.aiStore.UsageSince(r.Context(), sc.OrgID, time.Now().Add(-24*time.Hour))
		if err != nil {
			return err
		}
		if used >= a.cfg.AIDailyLimit {
			return errAIQuota
		}
	}

	// Answers take a while: several model turns and tool calls.
	_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(askTimeout + 10*time.Second))
	ctx, cancel := context.WithTimeout(r.Context(), askTimeout)
	defer cancel()
	tz, err := time.LoadLocation(site.Timezone)
	if err != nil {
		tz = time.UTC
	}
	siteCtx := ai.SiteContext{Scope: sc, Name: site.Name, Timezone: tz, Currency: site.Currency, K: site.KThreshold}
	res, err := a.analyst.Ask(ctx, siteCtx, history, in.Question)
	if err != nil {
		if r.Context().Err() != nil {
			return nil // the client went away
		}
		a.log.Error("ai ask", "site_id", sc.SiteID, "err", err)
		return errAIFailed
	}

	var convID uuid.UUID
	if in.ConversationID != nil {
		convID = *in.ConversationID
	} else if convID, err = a.aiStore.Start(r.Context(), sc, sess.User.ID, in.Question); err != nil {
		return err
	}
	ex, err := a.aiStore.Record(r.Context(), sc, convID, in.Question, res)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"conversation_id": convID, "exchange": ex})
	return nil
}

func aiErr(err error) error {
	if errors.Is(err, ai.ErrNotFound) {
		return httpx.ErrNotFound
	}
	return err
}

func (a *API) aiConversations(w http.ResponseWriter, r *http.Request, sess *auth.Session, sc tenant.Scope) error {
	list, err := a.aiStore.List(r.Context(), sc, sess.User.ID)
	if err != nil {
		return err
	}
	if list == nil {
		list = []ai.Conversation{}
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"conversations": list})
	return nil
}

func (a *API) aiConversation(w http.ResponseWriter, r *http.Request, sess *auth.Session, sc tenant.Scope) error {
	id, err := pathUUID(r, "conversationID")
	if err != nil {
		return err
	}
	c, exchanges, err := a.aiStore.Get(r.Context(), sc, sess.User.ID, id)
	if err != nil {
		return aiErr(err)
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"conversation": c, "exchanges": exchanges})
	return nil
}

func (a *API) aiDeleteConversation(w http.ResponseWriter, r *http.Request, sess *auth.Session, sc tenant.Scope) error {
	id, err := pathUUID(r, "conversationID")
	if err != nil {
		return err
	}
	if err := a.aiStore.Delete(r.Context(), sc, sess.User.ID, id); err != nil {
		return aiErr(err)
	}
	httpx.NoContent(w)
	return nil
}

func (a *API) listInsights(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	list, err := a.insights.List(r.Context(), sc, limitParam(r, 30, 100))
	if err != nil {
		return err
	}
	if list == nil {
		list = []insights.Stored{}
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"insights": list})
	return nil
}

func (a *API) refreshInsights(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	if !a.refreshes.Allow(sc.SiteID.String()) {
		return errAIRateLimited
	}
	created, err := a.insights.RunSite(r.Context(), sc.SiteID)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"created": created})
	return nil
}
