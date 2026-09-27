// Package httpx holds small HTTP helpers shared by the Keen Analytics services:
// JSON encoding, typed API errors and common middleware.
package httpx

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strings"
)

// Error is an API error with a stable machine-readable code.
type Error struct {
	Status  int               `json:"-"`
	Code    string            `json:"code"`
	Message string            `json:"message"`
	Fields  map[string]string `json:"fields,omitempty"`
}

func (e *Error) Error() string { return e.Code + ": " + e.Message }

func NewError(status int, code, msg string) *Error {
	return &Error{Status: status, Code: code, Message: msg}
}

var (
	ErrNotFound     = NewError(http.StatusNotFound, "not_found", "Not found.")
	ErrUnauthorized = NewError(http.StatusUnauthorized, "unauthorized", "Sign in required.")
	ErrForbidden    = NewError(http.StatusForbidden, "forbidden", "You do not have permission to do this.")
	ErrRateLimited  = NewError(http.StatusTooManyRequests, "rate_limited", "Too many requests. Try again shortly.")
)

// Invalid builds a 422 validation error with per-field messages.
func Invalid(fields map[string]string) *Error {
	return &Error{Status: http.StatusUnprocessableEntity, Code: "invalid", Message: "Some fields are invalid.", Fields: fields}
}

// HandlerFunc is an http handler that may return an error; see Handle.
type HandlerFunc func(w http.ResponseWriter, r *http.Request) error

// Handle adapts a HandlerFunc, rendering returned errors as JSON. Unknown errors
// become opaque 500s; their details are logged, never sent to the client.
func Handle(log *slog.Logger, h HandlerFunc) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := h(w, r); err != nil {
			WriteError(log, w, r, err)
		}
	})
}

func WriteError(log *slog.Logger, w http.ResponseWriter, r *http.Request, err error) {
	var apiErr *Error
	if !errors.As(err, &apiErr) {
		log.Error("request failed", "method", r.Method, "path", r.URL.Path, "request_id", RequestID(r.Context()), "err", err)
		apiErr = NewError(http.StatusInternalServerError, "internal", "Something went wrong.")
	}
	JSON(w, apiErr.Status, map[string]any{"error": apiErr})
}

func JSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	if v != nil {
		_ = json.NewEncoder(w).Encode(v)
	}
}

func NoContent(w http.ResponseWriter) { w.WriteHeader(http.StatusNoContent) }

// MaxJSONBody bounds JSON request bodies.
const MaxJSONBody = 64 << 10

// DecodeJSON strictly decodes a JSON request body into dst. The body size is
// limited by the BodyLimit middleware.
func DecodeJSON(r *http.Request, dst any) error {
	if ct := r.Header.Get("Content-Type"); !strings.HasPrefix(ct, "application/json") {
		return NewError(http.StatusUnsupportedMediaType, "unsupported_media_type", "Content-Type must be application/json.")
	}
	// JSON API bodies are small; the global limit is larger for webhooks.
	dec := json.NewDecoder(http.MaxBytesReader(nil, r.Body, MaxJSONBody))
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			return NewError(http.StatusRequestEntityTooLarge, "too_large", "Request body is too large.")
		}
		return NewError(http.StatusBadRequest, "bad_json", fmt.Sprintf("Invalid JSON body: %s", jsonErrMsg(err)))
	}
	if dec.Decode(&struct{}{}) != io.EOF {
		return NewError(http.StatusBadRequest, "bad_json", "Request body must contain a single JSON object.")
	}
	return nil
}

func jsonErrMsg(err error) string {
	var typeErr *json.UnmarshalTypeError
	if errors.As(err, &typeErr) {
		return fmt.Sprintf("field %q has the wrong type", typeErr.Field)
	}
	if strings.HasPrefix(err.Error(), "json: unknown field") {
		return strings.TrimPrefix(err.Error(), "json: ")
	}
	return "malformed JSON"
}
