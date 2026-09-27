package ai

import (
	"encoding/json"
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"
)

// Grounding checks that the numbers in an answer come from tool results.
//
// Evidence is every number in every tool result, plus common re-expressions
// of it (fractions as percentages, milliseconds as seconds). A number written
// in the answer matches evidence if it is equal after rounding to the
// precision it was written with ("4.2%" matches 0.0421; "€6.2K" matches 6180).
// Calculations must evaluate correctly from grounded operands, and their
// results become evidence for facts that quote them.
type Grounding struct {
	evidence []float64
}

func (g *Grounding) AddEvidence(raw []byte) {
	var v any
	if json.Unmarshal(raw, &v) != nil {
		return
	}
	g.walk(v)
}

func (g *Grounding) walk(v any) {
	switch x := v.(type) {
	case float64:
		g.add(x)
	case map[string]any:
		for _, e := range x {
			g.walk(e)
		}
	case []any:
		for _, e := range x {
			g.walk(e)
		}
	}
}

func (g *Grounding) add(v float64) {
	g.evidence = append(g.evidence, v)
	if math.Abs(v) <= 1 {
		g.evidence = append(g.evidence, v*100) // fraction → percent
	}
	if math.Abs(v) >= 100 {
		g.evidence = append(g.evidence, v/1000) // ms → s, units → K
	}
	if math.Abs(v) >= 100_000 {
		g.evidence = append(g.evidence, v/1_000_000) // → M
	}
}

// writtenNumber is a number as it appears in text, with the precision it was
// written at (the tolerance used to match it).
type writtenNumber struct {
	Text      string
	Value     float64
	Tolerance float64
}

var numberRE = regexp.MustCompile(`(?i)[-+−]?[€$£¥]?\d[\d,]*(?:\.\d+)?(?:\s?(?:%|k\b|m\b|×|x\b))?`)

// A number followed (or preceded) by these words describes time or position, not data.
var positionWord = regexp.MustCompile(`(?i)\b(?:step|steps|top|day|week|month|quarter|q|rank)\s*$|#\s*$`)

var ordinalUnit = regexp.MustCompile(`(?i)^\s*-?\s*(?:day|days|week|weeks|month|months|hour|hours|minute|minutes|quarter|quarters|step|steps|st|nd|rd|th)\b`)

// numbersIn extracts the numbers a claim asserts.
func numbersIn(text string) []writtenNumber {
	var out []writtenNumber
	for _, loc := range numberRE.FindAllStringIndex(text, -1) {
		token := text[loc[0]:loc[1]]
		// Skip numbers that are part of identifiers or paths (p75, /blog/2026, utm_2).
		if loc[0] > 0 {
			prev := text[loc[0]-1]
			if prev == '/' || prev == '_' || (prev >= 'a' && prev <= 'z') || (prev >= 'A' && prev <= 'Z') {
				continue
			}
		}
		clean := strings.NewReplacer(",", "", "€", "", "$", "", "£", "", "¥", "", "−", "-", "+", "", " ", "").Replace(token)
		mult := 1.0
		lower := strings.ToLower(clean)
		switch {
		case strings.HasSuffix(lower, "%"):
			clean = clean[:len(clean)-1]
		case strings.HasSuffix(lower, "k"):
			clean, mult = clean[:len(clean)-1], 1000
		case strings.HasSuffix(lower, "m"):
			clean, mult = clean[:len(clean)-1], 1_000_000
		case strings.HasSuffix(lower, "×"), strings.HasSuffix(lower, "x"):
			clean = strings.TrimRight(clean, "×xX")
		}
		v, err := strconv.ParseFloat(clean, 64)
		if err != nil {
			continue
		}
		decimals := 0
		if i := strings.IndexByte(clean, '.'); i >= 0 {
			decimals = len(clean) - i - 1
		}
		rest := text[loc[1]:]
		if v == math.Trunc(v) && mult == 1 && !strings.HasSuffix(token, "%") {
			if v >= 1990 && v <= 2100 {
				continue // a year
			}
			if v <= 366 && (ordinalUnit.MatchString(rest) || positionWord.MatchString(text[:loc[0]])) {
				continue // "7 days", "step 2", "top 5"
			}
		}
		out = append(out, writtenNumber{Text: token, Value: v * mult, Tolerance: 0.5 * math.Pow10(-decimals) * mult})
	}
	return out
}

func (g *Grounding) supported(n writtenNumber) bool {
	for _, e := range g.evidence {
		if math.Abs(math.Abs(n.Value)-math.Abs(e)) <= n.Tolerance+1e-9 {
			return true
		}
	}
	return false
}

// Unsupported returns the numbers in text that no evidence supports.
func (g *Grounding) Unsupported(text string) []string {
	var bad []string
	for _, n := range numbersIn(text) {
		if !g.supported(n) {
			bad = append(bad, n.Text)
		}
	}
	return bad
}

// CheckCalculation verifies formula = result using grounded operands. On
// success the result becomes evidence.
func (g *Grounding) CheckCalculation(formula, result string) []string {
	var problems []string
	for _, n := range numbersIn(formula) {
		if !g.supported(n) {
			problems = append(problems, fmt.Sprintf("operand %s is not in the tool results", n.Text))
		}
	}
	got, err := evaluate(formula)
	if err != nil {
		return append(problems, "formula could not be evaluated: "+err.Error())
	}
	res := numbersIn(result)
	if len(res) != 1 {
		return append(problems, "result must be a single number")
	}
	want := res[0]
	ok := math.Abs(got-want.Value) <= want.Tolerance+1e-9 || math.Abs(got*100-want.Value) <= want.Tolerance+1e-9 // ratio shown as %
	if !ok {
		problems = append(problems, fmt.Sprintf("%s evaluates to %.4g, not %s", formula, got, want.Text))
	}
	if len(problems) == 0 {
		g.add(got)
		g.evidence = append(g.evidence, want.Value)
	}
	return problems
}

// evaluate computes an arithmetic expression: numbers (with the same
// notations as numbersIn), + - * / ×, parentheses.
func evaluate(expr string) (float64, error) {
	p := &parser{src: strings.NewReplacer("×", "*", "÷", "/", "−", "-", " ", " ").Replace(expr)}
	v, err := p.expr()
	if err != nil {
		return 0, err
	}
	p.skip()
	if p.pos != len(p.src) {
		return 0, fmt.Errorf("unexpected %q", p.src[p.pos:])
	}
	return v, nil
}

type parser struct {
	src string
	pos int
}

func (p *parser) skip() {
	for p.pos < len(p.src) && p.src[p.pos] == ' ' {
		p.pos++
	}
}

func (p *parser) expr() (float64, error) {
	v, err := p.term()
	for err == nil {
		p.skip()
		if p.pos >= len(p.src) || (p.src[p.pos] != '+' && p.src[p.pos] != '-') {
			return v, nil
		}
		op := p.src[p.pos]
		p.pos++
		var r float64
		if r, err = p.term(); err == nil {
			if op == '+' {
				v += r
			} else {
				v -= r
			}
		}
	}
	return v, err
}

func (p *parser) term() (float64, error) {
	v, err := p.factor()
	for err == nil {
		p.skip()
		if p.pos >= len(p.src) || (p.src[p.pos] != '*' && p.src[p.pos] != '/') {
			return v, nil
		}
		op := p.src[p.pos]
		p.pos++
		var r float64
		if r, err = p.factor(); err == nil {
			if op == '*' {
				v *= r
			} else if r == 0 {
				return 0, fmt.Errorf("division by zero")
			} else {
				v /= r
			}
		}
	}
	return v, err
}

var operandRE = regexp.MustCompile(`^(?i)[€$£¥]?\d[\d,]*(?:\.\d+)?(?:%|k\b|m\b)?`)

func (p *parser) factor() (float64, error) {
	p.skip()
	if p.pos >= len(p.src) {
		return 0, fmt.Errorf("unexpected end")
	}
	switch p.src[p.pos] {
	case '(':
		p.pos++
		v, err := p.expr()
		if err != nil {
			return 0, err
		}
		p.skip()
		if p.pos >= len(p.src) || p.src[p.pos] != ')' {
			return 0, fmt.Errorf("missing )")
		}
		p.pos++
		return v, nil
	case '-':
		p.pos++
		v, err := p.factor()
		return -v, err
	}
	tok := operandRE.FindString(p.src[p.pos:])
	if tok == "" {
		return 0, fmt.Errorf("unexpected %q", p.src[p.pos:])
	}
	p.pos += len(tok)
	n := numbersIn(tok)
	if len(n) != 1 {
		return 0, fmt.Errorf("bad number %q", tok)
	}
	if strings.HasSuffix(tok, "%") {
		return n[0].Value / 100, nil
	}
	return n[0].Value, nil
}
