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
  "count": 3,
  "results": [
    {
      "source": "iconify",
      "source_url": "https://api.iconify.design/logos:datadog.svg",
      "iconify_name": "logos:datadog",
      "svg": "<svg xmlns='http://www.w3.org/2000/svg' ...>...</svg>"
    }
  ]
}
```

Up to 5 results are returned per query, combining Nimbleway extracts and
Iconify matches (de-duped by SVG content). SVG attributes use single quotes
so the JSON wire form has no `\"` escapes — paste the `svg` field directly
into a viewer.

## Notes

- No authentication on the proxy. Intended for localhost only.
- One SVG per request. Format conversion (PNG, JSX) is out of scope.
