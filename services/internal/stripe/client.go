// Package stripe is a minimal Stripe API client and webhook verifier.
//
// Data minimization: responses and webhook payloads are decoded into structs
// that contain only the fields Keen Analytics needs (IDs, amounts, currencies,
// timestamps, product names, the keen_ref marker and the payment's country
// code). Customer emails, names, street addresses and card details are never
// decoded, so they cannot be logged, queued or stored by accident.
package stripe

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const DefaultBaseURL = "https://api.stripe.com"

// Events Keen Analytics subscribes to.
var WebhookEvents = []string{
	"charge.succeeded",
	"charge.refunded",
	"checkout.session.completed",
	"payment_intent.succeeded",
	"customer.created",
	"customer.updated",
	"customer.subscription.created",
	"customer.subscription.updated",
	"customer.subscription.deleted",
}

type Client struct {
	key  string
	base string
	http *http.Client
}

func NewClient(apiKey, baseURL string) *Client {
	if baseURL == "" {
		baseURL = DefaultBaseURL
	}
	return &Client{key: apiKey, base: strings.TrimRight(baseURL, "/"), http: &http.Client{Timeout: 20 * time.Second}}
}

// Error is an error response from Stripe.
type Error struct {
	Status  int
	Type    string `json:"type"`
	Code    string `json:"code"`
	Message string `json:"message"`
}

func (e *Error) Error() string { return fmt.Sprintf("stripe: %d %s: %s", e.Status, e.Type, e.Message) }

// IsPermission reports whether err means the key lacks a permission.
func IsPermission(err error) bool {
	var se *Error
	return errors.As(err, &se) && (se.Status == http.StatusForbidden || se.Status == http.StatusUnauthorized)
}

func (c *Client) do(ctx context.Context, method, path string, form url.Values, out any) error {
	var body io.Reader
	u := c.base + path
	if method == http.MethodGet && len(form) > 0 {
		u += "?" + form.Encode()
	} else if len(form) > 0 {
		body = strings.NewReader(form.Encode())
	}
	req, err := http.NewRequestWithContext(ctx, method, u, body)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+c.key)
	if body != nil {
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	}
	res, err := c.http.Do(req)
	if err != nil {
		return fmt.Errorf("stripe: %s %s: %w", method, path, err)
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(res.Body, 4<<20))
	if err != nil {
		return err
	}
	if res.StatusCode >= 300 {
		var wrapper struct {
			Error Error `json:"error"`
		}
		_ = json.Unmarshal(raw, &wrapper)
		wrapper.Error.Status = res.StatusCode
		return &wrapper.Error
	}
	if out == nil {
		return nil
	}
	return json.Unmarshal(raw, out)
}

// CheckAccess verifies the key works and can read charges.
func (c *Client) CheckAccess(ctx context.Context) error {
	return c.do(ctx, http.MethodGet, "/v1/charges", url.Values{"limit": {"1"}}, nil)
}

type WebhookEndpoint struct {
	ID     string `json:"id"`
	Secret string `json:"secret"`
}

// CreateWebhookEndpoint registers endpointURL for WebhookEvents.
func (c *Client) CreateWebhookEndpoint(ctx context.Context, endpointURL string) (WebhookEndpoint, error) {
	form := url.Values{"url": {endpointURL}, "description": {"Keen Analytics revenue attribution"}}
	for _, e := range WebhookEvents {
		form.Add("enabled_events[]", e)
	}
	var ep WebhookEndpoint
	err := c.do(ctx, http.MethodPost, "/v1/webhook_endpoints", form, &ep)
	return ep, err
}

func (c *Client) DeleteWebhookEndpoint(ctx context.Context, id string) error {
	return c.do(ctx, http.MethodDelete, "/v1/webhook_endpoints/"+url.PathEscape(id), nil, nil)
}

// Expandable is a Stripe field that is either an ID string or an expanded object.
type Expandable struct {
	ID  string
	raw json.RawMessage
}

func (e *Expandable) UnmarshalJSON(b []byte) error {
	*e = Expandable{}
	if string(b) == "null" {
		return nil
	}
	if len(b) > 0 && b[0] == '"' {
		return json.Unmarshal(b, &e.ID)
	}
	var obj struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(b, &obj); err != nil {
		return err
	}
	e.ID, e.raw = obj.ID, b
	return nil
}

func (e Expandable) MarshalJSON() ([]byte, error) { return json.Marshal(e.ID) }

// Decode unmarshals the expanded object, if the field was expanded.
func (e Expandable) Decode(v any) bool {
	return len(e.raw) > 0 && json.Unmarshal(e.raw, v) == nil
}

type BalanceTransaction struct {
	Amount   int64  `json:"amount"`
	Currency string `json:"currency"`
}

// Charge contains only non-personal charge fields.
type Charge struct {
	ID                 string            `json:"id"`
	Amount             int64             `json:"amount"`
	AmountRefunded     int64             `json:"amount_refunded"`
	Currency           string            `json:"currency"`
	Created            int64             `json:"created"`
	Customer           Expandable        `json:"customer"`
	Invoice            Expandable        `json:"invoice"`
	PaymentIntent      Expandable        `json:"payment_intent"`
	BalanceTransaction Expandable        `json:"balance_transaction"`
	Metadata           map[string]string `json:"metadata"`
	// Only the country codes are read from these; the rest of the address
	// and card details are never decoded.
	BillingDetails struct {
		Address struct {
			Country string `json:"country"`
		} `json:"address"`
	} `json:"billing_details"`
	PaymentMethodDetails struct {
		Card struct {
			Country string `json:"country"`
		} `json:"card"`
	} `json:"payment_method_details"`
}

// PaymentCountry is the billing country, else the card's issuing country:
// an uppercase two-letter code, or "".
func (ch Charge) PaymentCountry() string {
	for _, c := range []string{ch.BillingDetails.Address.Country, ch.PaymentMethodDetails.Card.Country} {
		c = strings.ToUpper(strings.TrimSpace(c))
		if len(c) == 2 && c[0] >= 'A' && c[0] <= 'Z' && c[1] >= 'A' && c[1] <= 'Z' {
			return c
		}
	}
	return ""
}

// GetCharge fetches a charge with its balance transaction expanded.
func (c *Client) GetCharge(ctx context.Context, id string) (Charge, error) {
	var ch Charge
	err := c.do(ctx, http.MethodGet, "/v1/charges/"+url.PathEscape(id),
		url.Values{"expand[]": {"balance_transaction"}}, &ch)
	return ch, err
}

// Settlement returns the charge amount in the account's settlement currency
// when the balance transaction is available, else the charge currency.
func (ch Charge) Settlement() (amount int64, currency string) {
	var bt BalanceTransaction
	if ch.BalanceTransaction.Decode(&bt) && bt.Currency != "" {
		return bt.Amount, strings.ToUpper(bt.Currency)
	}
	return ch.Amount, strings.ToUpper(ch.Currency)
}

type Product struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type lineItem struct {
	Price struct {
		Product Expandable `json:"product"`
	} `json:"price"`
	// API versions from 2025-03 describe invoice lines via pricing.
	Pricing struct {
		PriceDetails struct {
			Product string `json:"product"`
		} `json:"price_details"`
	} `json:"pricing"`
}

func (li lineItem) product() (Product, bool) {
	var p Product
	if li.Price.Product.Decode(&p) {
		return p, true
	}
	if id := li.Price.Product.ID; id != "" {
		return Product{ID: id}, true
	}
	if id := li.Pricing.PriceDetails.Product; id != "" {
		return Product{ID: id}, true
	}
	return Product{}, false
}

type list[T any] struct {
	Data []T `json:"data"`
}

// InvoiceProduct returns the first product on an invoice.
func (c *Client) InvoiceProduct(ctx context.Context, invoiceID string) (Product, error) {
	var l list[lineItem]
	if err := c.do(ctx, http.MethodGet, "/v1/invoices/"+url.PathEscape(invoiceID)+"/lines",
		url.Values{"limit": {"5"}}, &l); err != nil {
		return Product{}, err
	}
	return c.firstProduct(ctx, l.Data)
}

type CheckoutSession struct {
	ID                string            `json:"id"`
	ClientReferenceID string            `json:"client_reference_id"`
	Customer          Expandable        `json:"customer"`
	PaymentIntent     Expandable        `json:"payment_intent"`
	Subscription      Expandable        `json:"subscription"`
	Created           int64             `json:"created"`
	Metadata          map[string]string `json:"metadata"`
}

// CheckoutSessionForPaymentIntent finds the Checkout Session that created a payment.
func (c *Client) CheckoutSessionForPaymentIntent(ctx context.Context, paymentIntentID string) (CheckoutSession, bool, error) {
	var l list[CheckoutSession]
	if err := c.do(ctx, http.MethodGet, "/v1/checkout/sessions",
		url.Values{"payment_intent": {paymentIntentID}, "limit": {"1"}}, &l); err != nil {
		return CheckoutSession{}, false, err
	}
	if len(l.Data) == 0 {
		return CheckoutSession{}, false, nil
	}
	return l.Data[0], true, nil
}

// CheckoutProduct returns the first product of a Checkout Session.
func (c *Client) CheckoutProduct(ctx context.Context, sessionID string) (Product, error) {
	var l list[lineItem]
	if err := c.do(ctx, http.MethodGet, "/v1/checkout/sessions/"+url.PathEscape(sessionID)+"/line_items",
		url.Values{"limit": {"5"}, "expand[]": {"data.price.product"}}, &l); err != nil {
		return Product{}, err
	}
	return c.firstProduct(ctx, l.Data)
}

func (c *Client) firstProduct(ctx context.Context, items []lineItem) (Product, error) {
	for _, li := range items {
		p, ok := li.product()
		if !ok {
			continue
		}
		if p.Name == "" {
			if err := c.do(ctx, http.MethodGet, "/v1/products/"+url.PathEscape(p.ID), nil, &p); err != nil {
				return Product{ID: p.ID}, nil // the name is optional; keep the ID
			}
		}
		return p, nil
	}
	return Product{}, nil
}
