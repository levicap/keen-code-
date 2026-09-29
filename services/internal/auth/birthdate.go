package auth

import "time"

// MinAge is the minimum age to create an account.
const MinAge = 18

// ParseBirthDate validates a YYYY-MM-DD date of birth and returns it, or a
// user-facing problem. The person must be at least MinAge on today's date.
func ParseBirthDate(raw string, now time.Time) (time.Time, string) {
	d, err := time.Parse(time.DateOnly, raw)
	if err != nil {
		return time.Time{}, "Enter your date of birth."
	}
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	if d.After(today) {
		return time.Time{}, "Your date of birth can't be in the future."
	}
	if d.Before(today.AddDate(-120, 0, 0)) {
		return time.Time{}, "Check the year of your date of birth."
	}
	// Someone born on 29 February turns 18 on 1 March in non-leap years,
	// which AddDate gives us.
	if d.AddDate(MinAge, 0, 0).After(today) {
		return time.Time{}, "You must be at least 18 to create an account."
	}
	return d, ""
}
