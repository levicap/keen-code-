package insights

import (
	"fmt"
	"math"
	"sort"
	"strings"
)

// twoProportionZ tests whether x1/n1 differs from x2/n2. It returns the z
// statistic and two-sided p-value (normal approximation).
func twoProportionZ(x1, n1, x2, n2 uint64) (z, p float64) {
	if n1 == 0 || n2 == 0 {
		return 0, 1
	}
	p1, p2 := float64(x1)/float64(n1), float64(x2)/float64(n2)
	pool := float64(x1+x2) / float64(n1+n2)
	se := math.Sqrt(pool * (1 - pool) * (1/float64(n1) + 1/float64(n2)))
	if se == 0 {
		return 0, 1
	}
	z = (p1 - p2) / se
	return z, math.Erfc(math.Abs(z) / math.Sqrt2)
}

// robustZ scores x against a baseline using the median and the median
// absolute deviation (scaled to be comparable to a standard deviation).
func robustZ(x float64, baseline []float64) (z, median float64) {
	if len(baseline) == 0 {
		return 0, 0
	}
	s := append([]float64(nil), baseline...)
	sort.Float64s(s)
	median = quantile(s, 0.5)
	dev := make([]float64, len(s))
	for i, v := range s {
		dev[i] = math.Abs(v - median)
	}
	sort.Float64s(dev)
	mad := 1.4826 * quantile(dev, 0.5)
	if mad == 0 {
		// Flat baseline: fall back to a relative scale so tiny noise isn't "infinite".
		mad = math.Max(math.Abs(median)*0.1, 1)
	}
	return (x - median) / mad, median
}

func quantile(sorted []float64, q float64) float64 {
	if len(sorted) == 0 {
		return 0
	}
	pos := q * float64(len(sorted)-1)
	lo := int(math.Floor(pos))
	hi := int(math.Ceil(pos))
	return sorted[lo] + (sorted[hi]-sorted[lo])*(pos-float64(lo))
}

func pctChange(cur, prev float64) float64 {
	if prev == 0 {
		return 0
	}
	return (cur - prev) / prev
}

// fmtPct formats a fraction as a percentage ("4.2%").
func fmtPct(f float64) string {
	v := f * 100
	if math.Abs(v) >= 10 {
		return fmt.Sprintf("%.0f%%", v)
	}
	return fmt.Sprintf("%.1f%%", v)
}

func fmtInt(n uint64) string {
	s := fmt.Sprint(n)
	var b strings.Builder
	for i, r := range s {
		if i > 0 && (len(s)-i)%3 == 0 {
			b.WriteByte(',')
		}
		b.WriteRune(r)
	}
	return b.String()
}

var currencySymbols = map[string]string{"EUR": "€", "USD": "$", "GBP": "£", "JPY": "¥", "CAD": "CA$", "AUD": "A$"}
var zeroDecimal = map[string]bool{"JPY": true, "KRW": true}

// fmtMoney formats minor units as whole currency units ("€6,180").
func fmtMoney(minor int64, currency string) string {
	major := float64(minor)
	if !zeroDecimal[currency] {
		major /= 100
	}
	sign := ""
	if major < 0 {
		sign, major = "-", -major
	}
	amount := fmtInt(uint64(math.Round(major)))
	if sym, ok := currencySymbols[currency]; ok {
		return sign + sym + amount
	}
	return sign + amount + " " + currency
}
