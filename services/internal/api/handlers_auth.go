package api

import (
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"keen/internal/auth"
	"keen/internal/httpx"
)

var errInvalidEmail = httpx.Invalid(map[string]string{"email": "Enter a valid email address."})

func cleanName(name string) (string, error) {
	name = strings.TrimSpace(name)
	if utf8.RuneCountInString(name) > 80 {
		return "", httpx.Invalid(map[string]string{"name": "Use at most 80 characters."})
	}
	return name, nil
}

func (a *API) signup(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Email         string `json:"email"`
		Name          string `json:"name"`
		Company       string `json:"company"`
		AcceptedTerms bool   `json:"accepted_terms"`
		BirthDate     string `json:"birth_date"` // YYYY-MM-DD
	}
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	// Report every problem at once, so the form shows them all together.
	fields := map[string]string{}
	email, ok := auth.NormalizeEmail(in.Email)
	if !ok {
		fields["email"] = "Enter a valid email address."
	}
	name := strings.TrimSpace(in.Name)
	if utf8.RuneCountInString(name) > 80 {
		fields["name"] = "Use at most 80 characters."
	}
	company := strings.TrimSpace(in.Company)
	if utf8.RuneCountInString(company) > 80 {
		fields["company"] = "Use at most 80 characters."
	}
	birth, msg := auth.ParseBirthDate(in.BirthDate, time.Now())
	if msg != "" {
		fields["birth_date"] = msg
	}
	if !in.AcceptedTerms {
		fields["accepted_terms"] = "Accept the Terms and Privacy Policy to create an account."
	}
	if len(fields) > 0 {
		return httpx.Invalid(fields)
	}
	if err := a.auth.StartSignup(r.Context(), email, name, company, birth, a.clientKey(r)); err != nil {
		return err
	}
	httpx.JSON(w, http.StatusAccepted, map[string]string{"status": "check_email"})
	return nil
}

func (a *API) completeSignup(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Token    string `json:"token"`
		Password string `json:"password"`
		Name     string `json:"name"`
	}
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	name, err := cleanName(in.Name)
	if err != nil {
		return err
	}
	token, sess, err := a.auth.CompleteSignup(r.Context(), in.Token, in.Password, name)
	if err != nil {
		return err
	}
	a.cookies.set(w, token)
	httpx.JSON(w, http.StatusCreated, sessionResponse{User: sess.User, CSRFToken: sess.CSRFToken})
	return nil
}

func (a *API) login(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	email, ok := auth.NormalizeEmail(in.Email)
	if !ok {
		return errInvalidEmail
	}
	token, sess, err := a.auth.Login(r.Context(), email, in.Password, a.clientKey(r))
	if err != nil {
		return err
	}
	a.cookies.set(w, token)
	httpx.JSON(w, http.StatusOK, sessionResponse{User: sess.User, CSRFToken: sess.CSRFToken})
	return nil
}

func (a *API) logout(w http.ResponseWriter, r *http.Request, sess *auth.Session) error {
	if err := a.auth.Logout(r.Context(), sess.ID); err != nil {
		return err
	}
	a.cookies.clear(w)
	httpx.NoContent(w)
	return nil
}

func (a *API) me(w http.ResponseWriter, r *http.Request, sess *auth.Session) error {
	httpx.JSON(w, http.StatusOK, sessionResponse{User: sess.User, CSRFToken: sess.CSRFToken})
	return nil
}

// session is /auth/me for pages anyone can open (the landing page, docs):
// signed out is an answer, not an error, so it returns 200 with
// {"user": null}. Browsers log every 401 as a console error.
func (a *API) session(w http.ResponseWriter, r *http.Request) error {
	sess := sessionFrom(r.Context())
	if sess == nil {
		httpx.JSON(w, http.StatusOK, map[string]any{"user": nil})
		return nil
	}
	httpx.JSON(w, http.StatusOK, sessionResponse{User: sess.User, CSRFToken: sess.CSRFToken})
	return nil
}

func (a *API) forgotPassword(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Email string `json:"email"`
	}
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	email, ok := auth.NormalizeEmail(in.Email)
	if !ok {
		return errInvalidEmail
	}
	if err := a.auth.RequestPasswordReset(r.Context(), email, a.clientKey(r)); err != nil {
		return err
	}
	httpx.JSON(w, http.StatusAccepted, map[string]string{"status": "check_email"})
	return nil
}

func (a *API) resetPassword(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Token    string `json:"token"`
		Password string `json:"password"`
	}
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	token, sess, err := a.auth.ResetPassword(r.Context(), in.Token, in.Password)
	if err != nil {
		return err
	}
	a.cookies.set(w, token)
	httpx.JSON(w, http.StatusOK, sessionResponse{User: sess.User, CSRFToken: sess.CSRFToken})
	return nil
}
