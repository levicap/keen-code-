// Package mail sends transactional email (account verification, password
// reset, invitations). Emails go only to Keen Analytics account holders, never to
// visitors of customer websites.
package mail

import (
	"context"
	"crypto/tls"
	"fmt"
	"log/slog"
	"net"
	"net/smtp"
	"net/url"
	"strings"
	"sync"
	"time"
)

type Message struct {
	To      string
	Subject string
	Text    string
}

type Mailer interface {
	Send(ctx context.Context, msg Message) error
}

// New returns an SMTP mailer for smtp:// (plain or STARTTLS when offered) or
// smtps:// (implicit TLS) URLs, or a log-only mailer when url is empty.
func New(rawURL, from string, log *slog.Logger) (Mailer, error) {
	if rawURL == "" {
		return &LogMailer{Log: log}, nil
	}
	u, err := url.Parse(rawURL)
	if err != nil || (u.Scheme != "smtp" && u.Scheme != "smtps") || u.Host == "" {
		return nil, fmt.Errorf("mail: invalid SMTP URL")
	}
	return &SMTPMailer{url: u, from: from}, nil
}

type SMTPMailer struct {
	url  *url.URL
	from string
}

func (m *SMTPMailer) Send(ctx context.Context, msg Message) error {
	host := m.url.Hostname()
	addr := m.url.Host
	if m.url.Port() == "" {
		if m.url.Scheme == "smtps" {
			addr = net.JoinHostPort(host, "465")
		} else {
			addr = net.JoinHostPort(host, "587")
		}
	}
	dialer := &net.Dialer{Timeout: 10 * time.Second}
	var conn net.Conn
	var err error
	if m.url.Scheme == "smtps" {
		conn, err = tls.DialWithDialer(dialer, "tcp", addr, &tls.Config{ServerName: host})
	} else {
		conn, err = dialer.DialContext(ctx, "tcp", addr)
	}
	if err != nil {
		return fmt.Errorf("mail: dial: %w", err)
	}
	c, err := smtp.NewClient(conn, host)
	if err != nil {
		conn.Close()
		return fmt.Errorf("mail: client: %w", err)
	}
	defer c.Close()
	if ok, _ := c.Extension("STARTTLS"); ok && m.url.Scheme == "smtp" {
		if err := c.StartTLS(&tls.Config{ServerName: host}); err != nil {
			return fmt.Errorf("mail: starttls: %w", err)
		}
	}
	if m.url.User != nil {
		pass, _ := m.url.User.Password()
		if err := c.Auth(smtp.PlainAuth("", m.url.User.Username(), pass, host)); err != nil {
			return fmt.Errorf("mail: auth: %w", err)
		}
	}
	fromAddr := m.from
	if i := strings.LastIndex(fromAddr, "<"); i >= 0 {
		fromAddr = strings.Trim(fromAddr[i:], "<>")
	}
	if err := c.Mail(fromAddr); err != nil {
		return fmt.Errorf("mail: from: %w", err)
	}
	if err := c.Rcpt(msg.To); err != nil {
		return fmt.Errorf("mail: rcpt: %w", err)
	}
	w, err := c.Data()
	if err != nil {
		return err
	}
	body := "From: " + m.from + "\r\n" +
		"To: " + msg.To + "\r\n" +
		"Subject: " + msg.Subject + "\r\n" +
		"Date: " + time.Now().UTC().Format(time.RFC1123Z) + "\r\n" +
		"MIME-Version: 1.0\r\n" +
		"Content-Type: text/plain; charset=utf-8\r\n\r\n" +
		strings.ReplaceAll(msg.Text, "\n", "\r\n")
	if _, err := w.Write([]byte(body)); err != nil {
		return err
	}
	if err := w.Close(); err != nil {
		return err
	}
	return c.Quit()
}

// LogMailer logs that an email was sent (subject only) instead of sending it.
type LogMailer struct{ Log *slog.Logger }

func (m *LogMailer) Send(_ context.Context, msg Message) error {
	m.Log.Info("email not sent (no SMTP configured)", "subject", msg.Subject)
	return nil
}

// Recorder captures messages in memory; used by tests.
type Recorder struct {
	mu   sync.Mutex
	msgs []Message
}

func (r *Recorder) Send(_ context.Context, msg Message) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.msgs = append(r.msgs, msg)
	return nil
}

func (r *Recorder) Messages() []Message {
	r.mu.Lock()
	defer r.mu.Unlock()
	return append([]Message(nil), r.msgs...)
}
