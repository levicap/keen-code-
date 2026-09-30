package stripe

import (
	"context"
	"net/http"
	"net/url"
)

// Calls for Keen Analytics' own subscription billing (its own Stripe
// account and secret key), separate from the site owners' connections.

// CreateCustomer creates a customer for a workspace.
func (c *Client) CreateCustomer(ctx context.Context, email, name, orgID string) (string, error) {
	var out struct {
		ID string `json:"id"`
	}
	form := url.Values{"email": {email}, "name": {name}, "metadata[org_id]": {orgID}}
	err := c.do(ctx, http.MethodPost, "/v1/customers", form, &out)
	return out.ID, err
}

// SubscriptionCheckout starts a Checkout session for a subscription to price.
func (c *Client) SubscriptionCheckout(ctx context.Context, customer, price, orgID, successURL, cancelURL string) (string, error) {
	var out struct {
		URL string `json:"url"`
	}
	form := url.Values{
		"mode":                                {"subscription"},
		"customer":                            {customer},
		"line_items[0][price]":                {price},
		"line_items[0][quantity]":             {"1"},
		"client_reference_id":                 {orgID},
		"subscription_data[metadata][org_id]": {orgID},
		"allow_promotion_codes":               {"true"},
		"automatic_tax[enabled]":              {"true"},
		"customer_update[address]":            {"auto"},
		"customer_update[name]":               {"auto"},
		"tax_id_collection[enabled]":          {"true"},
		"success_url":                         {successURL},
		"cancel_url":                          {cancelURL},
	}
	err := c.do(ctx, http.MethodPost, "/v1/checkout/sessions", form, &out)
	return out.URL, err
}

// PortalSession opens the Stripe customer portal (cards, invoices, cancel).
func (c *Client) PortalSession(ctx context.Context, customer, returnURL string) (string, error) {
	var out struct {
		URL string `json:"url"`
	}
	err := c.do(ctx, http.MethodPost, "/v1/billing_portal/sessions",
		url.Values{"customer": {customer}, "return_url": {returnURL}}, &out)
	return out.URL, err
}

// Subscription is the part of a Stripe subscription billing needs.
type Subscription struct {
	ID       string            `json:"id"`
	Customer Expandable        `json:"customer"`
	Status   string            `json:"status"`
	Metadata map[string]string `json:"metadata"`
	Items    struct {
		Data []struct {
			CurrentPeriodEnd int64 `json:"current_period_end"`
			Price            struct {
				ID        string `json:"id"`
				Currency  string `json:"currency"`
				Recurring struct {
					Interval string `json:"interval"`
				} `json:"recurring"`
			} `json:"price"`
		} `json:"data"`
	} `json:"items"`
	CurrentPeriodEnd int64 `json:"current_period_end"` // older API versions
}

// GetSubscription fetches a subscription.
func (c *Client) GetSubscription(ctx context.Context, id string) (Subscription, error) {
	var s Subscription
	err := c.do(ctx, http.MethodGet, "/v1/subscriptions/"+url.PathEscape(id), nil, &s)
	return s, err
}
