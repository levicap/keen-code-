package api

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"keen/internal/apikeys"
	"keen/internal/audit"
	"keen/internal/auth"
	"keen/internal/db"
	"keen/internal/httpx"
	"keen/internal/jobs"
	"keen/internal/lifecycle"
	"keen/internal/tenant"
)

var (
	errExportRunning  = httpx.NewError(http.StatusConflict, "export_in_progress", "An export for this site is already being prepared.")
	errOwnerElsewhere = func(names []string) error {
		return httpx.NewError(http.StatusConflict, "sole_owner",
			"You are the only owner of "+strings.Join(names, ", ")+", which has other members. Make someone else an owner or delete the organization first.")
	}
)

// confirmName requires the caller to type the name of what they delete.
func confirmName(r *http.Request, want string) error {
	var in struct {
		Confirm string `json:"confirm"`
	}
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	if strings.TrimSpace(in.Confirm) != want {
		return httpx.Invalid(map[string]string{"confirm": fmt.Sprintf("Type “%s” to confirm.", want)})
	}
	return nil
}

func (a *API) beginDeletion(ctx context.Context, tx pgx.Tx, scope string, orgID, siteID, userID uuid.UUID) (uuid.UUID, error) {
	id, err := lifecycle.Begin(ctx, tx, scope, orgID, siteID, userID)
	if err != nil {
		return id, err
	}
	_, err = a.jobs.InsertTx(ctx, tx, jobs.DeleteData{RequestID: id}, nil)
	return id, err
}

func (a *API) deletionResponse(w http.ResponseWriter, id uuid.UUID) error {
	httpx.JSON(w, http.StatusAccepted, map[string]any{"request_id": id})
	return nil
}

func (a *API) deleteSite(w http.ResponseWriter, r *http.Request, sess *auth.Session, sc tenant.Scope) error {
	site, err := a.sites.Get(r.Context(), sc)
	if err != nil {
		return err
	}
	if err := confirmName(r, site.Name); err != nil {
		return err
	}
	var id uuid.UUID
	err = db.InTx(r.Context(), a.pool, func(tx pgx.Tx) error {
		id, err = a.beginDeletion(r.Context(), tx, lifecycle.ScopeSite, sc.OrgID, sc.SiteID, sess.User.ID)
		return err
	})
	if err != nil {
		return err
	}
	return a.deletionResponse(w, id)
}

func (a *API) deleteSiteData(w http.ResponseWriter, r *http.Request, sess *auth.Session, sc tenant.Scope) error {
	site, err := a.sites.Get(r.Context(), sc)
	if err != nil {
		return err
	}
	if err := confirmName(r, site.Name); err != nil {
		return err
	}
	var id uuid.UUID
	err = db.InTx(r.Context(), a.pool, func(tx pgx.Tx) error {
		id, err = a.beginDeletion(r.Context(), tx, lifecycle.ScopeSiteData, sc.OrgID, sc.SiteID, sess.User.ID)
		return err
	})
	if err != nil {
		return err
	}
	return a.deletionResponse(w, id)
}

func (a *API) deleteOrg(w http.ResponseWriter, r *http.Request, sess *auth.Session, sc tenant.Scope) error {
	org, err := a.orgs.Get(r.Context(), sc)
	if err != nil {
		return err
	}
	if err := confirmName(r, org.Name); err != nil {
		return err
	}
	var id uuid.UUID
	err = db.InTx(r.Context(), a.pool, func(tx pgx.Tx) error {
		id, err = a.beginDeletion(r.Context(), tx, lifecycle.ScopeOrg, sc.OrgID, uuid.Nil, sess.User.ID)
		return err
	})
	if err != nil {
		return err
	}
	return a.deletionResponse(w, id)
}

func (a *API) listDeletions(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	list, err := lifecycle.Requests(r.Context(), a.pool, sc.OrgID)
	if err != nil {
		return err
	}
	if list == nil {
		list = []lifecycle.Request{}
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"deletions": list})
	return nil
}

// deleteAccount removes the signed-in user. Organizations where they are the
// only member are deleted with all their data; organizations with other
// members must have another owner first.
func (a *API) deleteAccount(w http.ResponseWriter, r *http.Request, sess *auth.Session) error {
	var in struct {
		Password string `json:"password"`
	}
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	if err := a.auth.CheckPassword(r.Context(), sess.User.ID, in.Password); err != nil {
		return err
	}
	ctx := r.Context()
	err := db.InTx(ctx, a.pool, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT o.id, o.name,
			       (SELECT count(*) FROM memberships x WHERE x.organization_id = o.id AND x.user_id <> $1) AS others,
			       (SELECT count(*) FROM memberships x WHERE x.organization_id = o.id AND x.user_id <> $1 AND x.role = 'owner') AS other_owners
			FROM organizations o JOIN memberships m ON m.organization_id = o.id
			WHERE m.user_id = $1 AND m.role = 'owner' AND o.deleted_at IS NULL
			FOR UPDATE OF o`, sess.User.ID)
		if err != nil {
			return err
		}
		type owned struct {
			ID                  uuid.UUID
			Name                string
			Others, OtherOwners int
		}
		list, err := pgx.CollectRows(rows, pgx.RowToStructByPos[owned])
		if err != nil {
			return err
		}
		var blocked []string
		for _, o := range list {
			if o.Others > 0 && o.OtherOwners == 0 {
				blocked = append(blocked, "“"+o.Name+"”")
			}
		}
		if len(blocked) > 0 {
			return errOwnerElsewhere(blocked)
		}
		for _, o := range list {
			if o.Others == 0 {
				if _, err := a.beginDeletion(ctx, tx, lifecycle.ScopeOrg, o.ID, uuid.Nil, sess.User.ID); err != nil {
					return err
				}
			}
		}
		// The user's own analyst conversations go with them.
		if _, err := tx.Exec(ctx, `DELETE FROM ai_conversations WHERE user_id = $1`, sess.User.ID); err != nil {
			return err
		}
		// Cascades to sessions, memberships and email tokens; audit entries keep
		// the action but lose the actor.
		if _, err := tx.Exec(ctx, `DELETE FROM users WHERE id = $1`, sess.User.ID); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "user.delete", TargetType: "user", TargetID: sess.User.ID.String()})
	})
	if err != nil {
		return err
	}
	a.cookies.clear(w)
	httpx.NoContent(w)
	return nil
}

// ---- Exports ----

func (a *API) listExports(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	list, err := lifecycle.Exports(r.Context(), a.pool, sc)
	if err != nil {
		return err
	}
	if list == nil {
		list = []lifecycle.Export{}
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"exports": list, "ttl_hours": int(lifecycle.ExportTTL.Hours())})
	return nil
}

func (a *API) createExport(w http.ResponseWriter, r *http.Request, sess *auth.Session, sc tenant.Scope) error {
	id := uuid.Must(uuid.NewV7())
	err := db.InTx(r.Context(), a.pool, func(tx pgx.Tx) error {
		// Serialize per site so two clicks don't start two exports.
		if _, err := tx.Exec(r.Context(), `SELECT 1 FROM sites WHERE id = $1 FOR UPDATE`, sc.SiteID); err != nil {
			return err
		}
		var busy bool
		if err := tx.QueryRow(r.Context(), `SELECT EXISTS (SELECT 1 FROM exports
			WHERE site_id = $1 AND status IN ('pending', 'running') AND created_at > now() - interval '1 hour')`, sc.SiteID).Scan(&busy); err != nil {
			return err
		}
		if busy {
			return errExportRunning
		}
		if _, err := tx.Exec(r.Context(), `INSERT INTO exports (id, site_id, organization_id, requested_by) VALUES ($1, $2, $3, $4)`,
			id, sc.SiteID, sc.OrgID, sess.User.ID); err != nil {
			return err
		}
		if _, err := a.jobs.InsertTx(r.Context(), tx, jobs.ExportSite{ExportID: id, SiteID: sc.SiteID}, nil); err != nil {
			return err
		}
		return audit.Record(r.Context(), tx, audit.Entry{OrgID: sc.OrgID, ActorID: sess.User.ID, Action: "export.create",
			TargetType: "site", TargetID: sc.SiteID.String(), Metadata: map[string]any{"export_id": id}})
	})
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusAccepted, map[string]any{"id": id, "status": "pending"})
	return nil
}

var unsafeFilename = regexp.MustCompile(`[^a-z0-9.-]+`)

func (a *API) downloadExport(w http.ResponseWriter, r *http.Request, sess *auth.Session, sc tenant.Scope) error {
	id, err := pathUUID(r, "exportID")
	if err != nil {
		return err
	}
	body, size, err := lifecycle.OpenExport(r.Context(), a.pool, a.store, sc, id, time.Now())
	if errors.Is(err, lifecycle.ErrExportUnavailable) {
		return httpx.ErrNotFound
	}
	if err != nil {
		return err
	}
	defer body.Close()
	site, err := a.sites.Get(r.Context(), sc)
	if err != nil {
		return err
	}
	if err := audit.Record(r.Context(), a.pool, audit.Entry{OrgID: sc.OrgID, ActorID: sess.User.ID, Action: "export.download",
		TargetType: "site", TargetID: sc.SiteID.String(), Metadata: map[string]any{"export_id": id}}); err != nil {
		return err
	}
	name := strings.Trim(unsafeFilename.ReplaceAllString(strings.ToLower(site.Name), "-"), "-")
	h := w.Header()
	h.Set("Content-Type", "application/zip")
	h.Set("Content-Length", strconv.FormatInt(size, 10))
	h.Set("Content-Disposition", fmt.Sprintf(`attachment; filename="keen-%s-%s.zip"`, name, time.Now().Format("2006-01-02")))
	h.Set("Cache-Control", "no-store")
	_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(30 * time.Minute))
	_, _ = io.Copy(w, body)
	return nil
}

// ---- API keys ----

func (a *API) listAPIKeys(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	list, err := a.apiKeys.List(r.Context(), sc)
	if err != nil {
		return err
	}
	if list == nil {
		list = []apikeys.Key{}
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"keys": list})
	return nil
}

func (a *API) createAPIKey(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	var in struct {
		Name  string `json:"name"`
		Scope string `json:"scope"`
	}
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	k, plain, err := a.apiKeys.CreateScoped(r.Context(), sc, in.Name, in.Scope)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusCreated, map[string]any{"key": k, "secret": plain})
	return nil
}

func (a *API) revokeAPIKey(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	id, err := pathUUID(r, "keyID")
	if err != nil {
		return err
	}
	if err := a.apiKeys.Revoke(r.Context(), sc, id); err != nil {
		return err
	}
	httpx.NoContent(w)
	return nil
}

// ---- Audit log ----

func (a *API) auditLog(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	before, _ := strconv.ParseInt(r.URL.Query().Get("before"), 10, 64)
	list, err := audit.List(r.Context(), a.pool, sc.OrgID, before, limitParam(r, 50, 200))
	if err != nil {
		return err
	}
	if list == nil {
		list = []audit.Row{}
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"entries": list})
	return nil
}
