package botfilter

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/netip"
	"sync"
	"time"
)

// Official feeds are fetched without sending any visitor information.
var crawlerFeeds = map[string]string{
	"GPTBot":          "https://openai.com/gptbot.json",
	"OAI-SearchBot":   "https://openai.com/searchbot.json",
	"ChatGPT-User":    "https://openai.com/chatgpt-user.json",
	"Googlebot":       "https://developers.google.com/static/crawling/ipranges/common-crawlers.json",
	"Bingbot":         "https://www.bing.com/toolbox/bingbot.json",
	"PerplexityBot":   "https://www.perplexity.com/perplexitybot.json",
	"Perplexity-User": "https://www.perplexity.com/perplexity-user.json",
}

type prefixList struct {
	Prefixes []netip.Prefix
	Fetched  time.Time
}

// Verifier maintains provider ranges in memory. Verification never does network
// I/O on the request path and never trusts a claimed UA on its own.
type Verifier struct {
	mu     sync.RWMutex
	lists  map[string]prefixList
	client *http.Client
}

func NewVerifier() *Verifier {
	return &Verifier{lists: map[string]prefixList{}, client: &http.Client{Timeout: 10 * time.Second}}
}

func (v *Verifier) Verified(name, address string) bool {
	addr, err := netip.ParseAddr(address)
	if err != nil {
		return false
	}
	addr = addr.Unmap()
	v.mu.RLock()
	defer v.mu.RUnlock()
	list, ok := v.lists[name]
	// Failed or stale downloads degrade to "UA only", never "verified".
	if !ok || time.Since(list.Fetched) > 24*time.Hour {
		return false
	}
	for _, prefix := range list.Prefixes {
		if prefix.Contains(addr) {
			return true
		}
	}
	return false
}

func (v *Verifier) refresh(ctx context.Context, name, feed string) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, feed, nil)
	if err != nil {
		return err
	}
	res, err := v.client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("crawler feed returned HTTP %d", res.StatusCode)
	}
	var data struct {
		Prefixes []struct {
			V4 string `json:"ipv4Prefix"`
			V6 string `json:"ipv6Prefix"`
		} `json:"prefixes"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 2<<20)).Decode(&data); err != nil {
		return err
	}
	var prefixes []netip.Prefix
	for _, row := range data.Prefixes {
		for _, raw := range []string{row.V4, row.V6} {
			if raw == "" {
				continue
			}
			prefix, err := netip.ParsePrefix(raw)
			if err != nil || prefix.Bits() == 0 {
				return fmt.Errorf("invalid crawler prefix")
			}
			prefixes = append(prefixes, prefix)
		}
	}
	if len(prefixes) == 0 {
		return fmt.Errorf("empty crawler feed")
	}
	v.mu.Lock()
	v.lists[name] = prefixList{prefixes, time.Now()}
	v.mu.Unlock()
	return nil
}

// Run refreshes on startup and hourly. A failed feed cannot block collection.
func (v *Verifier) Run(ctx context.Context) {
	refresh := func() {
		var wg sync.WaitGroup
		for name, feed := range crawlerFeeds {
			wg.Add(1)
			go func() {
				defer wg.Done()
				_ = v.refresh(ctx, name, feed)
			}()
		}
		wg.Wait()
	}
	refresh()
	ticker := time.NewTicker(time.Hour)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			refresh()
		}
	}
}
