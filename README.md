# hackathon26 — Nimbleway Search Proxy

Small Node.js backend that proxies a search query to the Nimbleway Search API
and returns normalized web results.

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
  -d '{"query":"datadog logo","max_results":5}'
```

Response shape:

```json
{
  "answer": null,
  "total_results": 5,
  "request_id": "...",
  "results": [
    { "title": "...", "url": "...", "snippet": "..." }
  ]
}
```

## Notes

- Image search is not supported — Nimbleway's search returns web pages, not
  images. An "icon" / "logo" query returns pages *about* the icon.
- No authentication on the proxy. Intended for localhost only.
