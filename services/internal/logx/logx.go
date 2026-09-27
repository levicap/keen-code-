// Package logx configures structured logging.
//
// Privacy rule: logs must never contain IP addresses, user agents, emails,
// passwords, tokens or request bodies. Handlers log IDs, never personal data.
package logx

import (
	"log/slog"
	"os"
)

func New(env string) *slog.Logger {
	opts := &slog.HandlerOptions{Level: slog.LevelInfo}
	if env == "dev" {
		opts.Level = slog.LevelDebug
		return slog.New(slog.NewTextHandler(os.Stderr, opts))
	}
	return slog.New(slog.NewJSONHandler(os.Stderr, opts))
}
