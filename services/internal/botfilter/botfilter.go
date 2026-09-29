// Package botfilter keeps non-human traffic out of the stats, on top of the
// user-agent bot check in package ua:
//
//   - Referrer spam: "visits" whose referrer advertises a spam site, matched
//     against a built-in list (a domain and all its subdomains).
//   - Data centers: requests from hosting and cloud networks (AWS, Google
//     Cloud, Azure, DigitalOcean, OVH, Hetzner…), where scrapers and bots
//     run. The network (ASN) is looked up in memory in a MaxMind-format ASN
//     database such as DB-IP "IP to ASN Lite" (CC BY 4.0); nothing is stored.
//     Consumer VPN networks and Cloudflare (WARP, iCloud Private Relay) are
//     deliberately not on the list, so real people using them still count.
package botfilter

import (
	"net/netip"
	"strings"

	"github.com/oschwald/maxminddb-golang/v2"
)

// spamDomains are well-known referrer spam senders.
var spamDomains = map[string]bool{}

func init() {
	for _, d := range strings.Fields(`
		semalt.com semalt.semalt.com buttons-for-website.com buttons-for-your-website.com darodar.com
		ilovevitaly.com ilovevitaly.ru priceg.com blackhatworth.com hulfingtonpost.com best-seo-offer.com
		best-seo-solution.com 7makemoneyonline.com free-share-buttons.com get-free-traffic-now.com
		social-buttons.com simple-share-buttons.com trafficmonetize.org 4webmasters.org
		floating-share-buttons.com event-tracking.com free-social-buttons.com success-seo.com
		videos-for-your-business.com e-buyeasy.com webmonetizer.net traffic2money.com site-auditor.online
		seo-platform.com rank-checker.online keywords-monitoring-your-success.com googlsucks.com
		o-o-6-o-o.com o-o-8-o-o.com humanorightswatch.org anticrawler.org 100dollars-seo.com
		sanjosestartups.com smailik.org cenokos.ru kambasoft.com savetubevideo.com screentoolkit.com
		bestwebsitesawards.com 8-seo.com traffic-cash.xyz seoexperimenty.ru copyrightclaims.org
		fix-website-errors.com website-errors-scanner.com uptime-alarm.com web-revenue.xyz`) {
		spamDomains[d] = true
	}
}

// IsSpamReferrer reports whether host (a referrer's hostname) is on the
// spam list, including any subdomain of a listed domain.
func IsSpamReferrer(host string) bool {
	host = strings.TrimSuffix(strings.ToLower(strings.TrimSpace(host)), ".")
	for host != "" {
		if spamDomains[host] {
			return true
		}
		i := strings.IndexByte(host, '.')
		if i < 0 {
			return false
		}
		host = host[i+1:]
	}
	return false
}

// hostingASNs are cloud and hosting networks. Not listed on purpose:
// Cloudflare (13335) and VPN-heavy networks, whose users are real people.
var hostingASNs = map[uint]bool{
	16509: true, 14618: true, 8987: true, // Amazon AWS
	396982: true, 15169: true, 19527: true, // Google Cloud / Google
	8075: true, 8068: true, // Microsoft Azure
	14061: true,              // DigitalOcean
	16276: true, 35540: true, // OVH
	24940: true, 213230: true, // Hetzner
	63949: true,              // Linode (Akamai Cloud)
	20473: true,              // Vultr / Choopa
	51167: true,              // Contabo
	31898: true,              // Oracle Cloud
	45102: true, 37963: true, // Alibaba Cloud
	132203: true, 45090: true, // Tencent Cloud
	12876: true,                           // Scaleway
	60781: true, 16265: true, 28753: true, // Leaseweb
	47583:  true, // Hostinger
	8560:   true, // IONOS
	202053: true, // UpCloud
	36007:  true, // Kamatera
	40676:  true, // Psychz
	7979:   true, // Servers.com
}

// DataCenters tells whether an IP belongs to a hosting network.
type DataCenters interface {
	IsDataCenter(ip string) bool
	Close() error
}

// OpenDataCenters loads an ASN database, or returns a checker that never
// matches when path is "".
func OpenDataCenters(path string) (DataCenters, error) {
	if path == "" {
		return none{}, nil
	}
	db, err := maxminddb.Open(path)
	if err != nil {
		return nil, err
	}
	return &asnDB{db: db}, nil
}

type none struct{}

func (none) IsDataCenter(string) bool { return false }
func (none) Close() error             { return nil }

type asnDB struct{ db *maxminddb.Reader }

func (a *asnDB) IsDataCenter(ip string) bool {
	addr, err := netip.ParseAddr(ip)
	if err != nil || !addr.IsGlobalUnicast() || addr.IsPrivate() {
		return false
	}
	var rec struct {
		ASN uint `maxminddb:"autonomous_system_number"`
	}
	if err := a.db.Lookup(addr.Unmap()).Decode(&rec); err != nil {
		return false
	}
	return IsHostingASN(rec.ASN)
}

func (a *asnDB) Close() error { return a.db.Close() }

// IsHostingASN reports whether an autonomous system is a hosting network.
func IsHostingASN(asn uint) bool { return hostingASNs[asn] }
