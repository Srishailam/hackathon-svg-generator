# hackathon26 — Icon SVG Endpoint

Node.js backend that returns raw SVG markup for an icon matching a query.
Primary discovery via Nimbleway (search + extract). Falls back to Iconify
when Nimbleway can't surface a usable SVG.

## Setup

```sh
npm install
cp .env.example .env
# edit .env and paste your Nimbleway API key
```

## Run

```sh
npm start
```

The server listens on `http://localhost:3000` by default (override with `PORT`).

## Example request

```sh
curl -X POST http://localhost:3000/search \
  -H 'Content-Type: application/json' \
  -d '{"query":"datadog"}'
```

Response shape:

```json
{
  "query": "datadog",
  "source": "nimbleway",
  "source_url": "https://www.svgrepo.com/svg/448219/datadog",
  "iconify_name": null,
  "svg": "<svg ...>...</svg>"
}
```

When the icon is served via the Iconify fallback, `source` is `"iconify"`,
`iconify_name` is e.g. `"logos:datadog"`, and `source_url` points at the
Iconify SVG endpoint.

## Notes

- No authentication on the proxy. Intended for localhost only.
- One SVG per request. Format conversion (PNG, JSX) is out of scope.
