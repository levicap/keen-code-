# Server-side events

Send conversions that happen on your backend, such as a completed signup or a trial start. They
are recorded like browser events and attributed to the visit that produced them.

## 1. Create an API key

Site settings → **Server-side events** → Create key. The key (`keen_sk_…`) is shown once.
Only an HMAC of it is stored. Revoking a key takes effect within seconds.

## 2. Get a `ref` in the browser

```js
const ref = await keen.ref(); // signed token for the current visit, valid 48 hours
// send it to your backend with the signup form, e.g. as a hidden field
```

## 3. Send the event from your server

```sh
curl https://c.keenanalytics.example/api/v1/events \
  -H "Authorization: Bearer keen_sk_…" \
  -H "Content-Type: application/json" \
  -d '{"name": "trial_started", "ref": "<ref>", "path": "/signup", "props": {"plan": "pro"}}'
```

| Field | Required | Notes |
|---|---|---|
| `name` | yes | 1–64 letters, digits, spaces or `- _ : .`; not `pageview` |
| `ref` | yes | From `keen.ref()` on the same site, less than 48 hours old |
| `path` | no | Defaults to the visit's landing page |
| `props` | no | ≤ 10 string, number or boolean properties; values that look like emails, phone or card numbers are dropped |

`202 {"accepted": true}` on success. Errors are JSON, e.g.
`{"error": {"code": "invalid_ref", "message": "…"}}`:

| Status | Code | Meaning |
|---|---|---|
| 401 | `unauthorized` | Missing, malformed, unknown or revoked key |
| 403 | `browser_request` | The request has an `Origin` header. Keys must stay on your server. |
| 422 | `invalid_name`, `invalid_ref`, `unknown_visit` | Invalid name; the ref is forged, expired or from another site; or no visit matches |
| 429 | `rate_limited` | More than about 20 events per second per key |

No IP address or user agent is read from these requests: the event inherits the visit's source,
landing page, country and device.
