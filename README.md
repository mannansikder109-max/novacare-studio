# NovaCare Studio

NovaCare Studio is a complete, runnable demo of an **AI customer-support chatbot** for a
fictional skincare and wellness studio. It answers repeated customer questions from a local
FAQ knowledge base (25 intents covering opening hours, pricing, services, booking rules,
refund policy, response times and contact), and hands unresolved issues to a human with a
friendly escalation message.

The stack is deliberately simple: **Node.js + Express 5** on the backend, **vanilla
HTML/CSS/JavaScript** on the frontend (no framework, no build step), and a single dependency.
Matching runs entirely on the rule-based FAQ engine, so the demo works locally with **no AI
key, no network calls and no configuration**. An optional LLM enhancement can be enabled with
an environment variable.

> **Portfolio note:** NovaCare Studio is a *fictional concept project* built for portfolio
> and demonstration purposes only. The business, address, phone numbers, prices, policies and
> FAQ content are entirely imaginary, and nothing here is connected to a real company or a
> production system.

## Features

- **FAQ-based answers** — repeated questions are matched against `knowledge_base.json` and
  answered instantly from curated responses.
- **Rule-based fallback** — keyword-overlap scoring runs locally, so the bot works with zero
  configuration and no paid API key.
- **Human-handoff escalation** — when nothing matches, the bot returns a clear handoff
  message that sets response-time expectations, plus clickable follow-up suggestions.
- **Responsive, accessible UI** — branded chat window with typing indicator, quick-reply
  chips, error states and full keyboard support.
- **Optional AI enhancement** — if an AI key is present, answers can be LLM-enhanced; the
  rule-based path remains the safety net.

## Setup

**Requirements:** Node.js 18 or newer (the test suite uses built-in `fetch`).

```bash
npm install
npm start
```

Then open **http://localhost:3000** in your browser. That is all — no API key, no `.env`, no
database.

The port comes from `config.port` in `package.json` (default `3000`) and can be overridden:

```bash
PORT=8080 npm start
```

## Folder structure

```text
NovaCare Studio/
├── public/                  # Static frontend (vanilla HTML/CSS/JS, no build step)
│   ├── index.html           # Chat page: header, message log, composer, FAQ chips
│   ├── css/
│   │   └── style.css        # Theme, bubbles, typing indicator, responsive layout
│   └── js/
│       └── script.js        # Send/receive logic, chips, escalation, error states
├── server/                  # Express 5 backend
│   ├── index.js             # Entry point: static files, JSON 404/error handlers
│   └── routes/
│       ├── index.js         # Mounts the API routers
│       └── chat.js          # POST /api/chat, FAQ matcher, optional AI call
├── test/
│   └── chat.test.js         # 16-case API test suite (npm test)
├── knowledge_base.json      # 25 FAQ intents + business info + escalation message
├── package.json             # express dependency, start/test scripts, config.port
└── README.md
```

## API behavior

All responses are JSON. Errors always have the shape `{"error": "…"}` and never include
stack traces.

### `GET /api/health`

```json
{"status":"ok","service":"novacare-studio","uptime":12,"timestamp":"2026-01-01T12:00:00.000Z"}
```

### `GET /api/faq`

Returns the 25 FAQ entries used by the UI's quick-reply chips — `id`, `category` and
`question` only (keyword lists are internal and never exposed):

```json
{"faqs":[{"id":"hours_weekday","category":"opening_hours","question":"What are your opening hours on weekdays?"}]}
```

### `POST /api/chat`

Request (`Content-Type: application/json`):

```bash
curl -X POST http://localhost:3000/api/chat -H "Content-Type: application/json" -d '{"message": "How much does a facial cost?"}'
```

Success (HTTP 200):

```json
{
  "reply": "Facials start at $89, massage treatments at $99, ...",
  "source": "faq",
  "matched_intent": "pricing_overview",
  "escalated": false
}
```

| `source` | Meaning |
| --- | --- |
| `faq` | Matched a knowledge-base entry — `matched_intent` is set, `escalated` is `false`. |
| `fallback` | No match above threshold — returns the human-handoff message with `escalated: true` and `suggestions` (up to 4 related questions the customer can tap). |
| `ai` | Only when an AI key is configured (see below). |

**Matching rules**

1. The message is normalized: lowercased, punctuation stripped, Unicode-aware — accented
   Latin and Bangla script both survive (combining marks included).
2. Words are tokenized and common stopwords (`the`, `is`, `want`, `need`, …) are dropped.
3. Each intent's `keywords` are scored: `score = 0.7 × precision + 0.3 × coverage`, where
   precision is the share of message words that hit and coverage the share of intent
   keywords hit (prefix matches count for words of 4+ characters).
4. The best score wins if it reaches the confidence threshold of **0.3**; otherwise the bot
   escalates to a human.

**Input validation (all HTTP 400 with a JSON `error`)**

| Case | `error` |
| --- | --- |
| `message` missing | `'message' is required` |
| Empty or whitespace-only | `'message' must not be empty` |
| Non-string value | `'message' must be a string` |
| Longer than 500 characters | `'message' must be 500 characters or fewer` (plus `"max": 500`) |
| Malformed JSON body | `Request body must be valid JSON` |
| Wrong content type | `A JSON body with a 'message' field is required` |

Exactly 500 characters is accepted. Unknown API and site paths return JSON 404s
(`{"error":"Not found","path":"…"}`).

### Optional AI enhancement

Set one of these before `npm start` to let an LLM draft answers — the rule-based matcher
still handles validation, and any AI failure or timeout (8 seconds) silently falls back to
the rule-based reply:

```bash
NOVACARE_AI_KEY=... npm start
# or
OPENAI_API_KEY=sk-... npm start
```

`NOVACARE_AI_URL` can point at any OpenAI-compatible endpoint. Without a key the app never
makes an outbound call.

## Sample questions to try

The UI shows every knowledge-base question as a clickable chip; you can also type freely.

| Type | Example question | Expected behaviour |
| --- | --- | --- |
| FAQ match | *What are your opening hours on weekdays?* | Direct answer from `knowledge_base.json` |
| FAQ match | *How much does a facial cost?* | Pricing answer (`$89`) |
| FAQ match | *Can I cancel my appointment?* | 48-hour cancellation policy |
| FAQ match (Bangla) | *আপনার খোলার সময় কি?* | Opening-hours answer via Bangla keywords |
| Smalltalk | *Hi!* | Greeting from the `smalltalk` block |
| Escalation | *Can you help me fix the Wi-Fi on my laptop?* | Human-handoff message + suggestion chips |
| Validation | *(empty message)* | HTTP 400 — `'message' must not be empty` |
| Validation | *(501-character message)* | HTTP 400 — `... 500 characters or fewer` |

## Testing

```bash
npm test
```

`test/chat.test.js` starts its own server on port 3997 (nothing to set up), sends **16
requests** to `POST /api/chat`, prints one `PASS`/`FAIL` line per case plus a summary, and
exits non-zero if anything fails — CI-friendly. Zero test dependencies.

Cases cover:

- valid FAQ matches (hours, pricing, mixed-case/punctuation normalization, greeting)
- Bangla-language input — a Bangla FAQ question must match; a Bangla unknown query must
  escalate gracefully (never a 500)
- unknown queries and gibberish → escalation with suggestions
- input validation — empty, whitespace, missing field, non-string, 501-character overlong,
  and the 500-character boundary (accepted)
- malformed JSON and wrong content type → clean 400s with no stack traces

## Customizing the knowledge base

All bot content lives in `knowledge_base.json` — no code changes needed. To add an FAQ
intent, append an object to the `intents` array with these fields:

- **`id`** — unique identifier, e.g. `"hours_weekday"`.
- **`category`** — grouping, e.g. `opening_hours`, `pricing`, `services`, `booking`,
  `refunds`, `response_times`, `contact`.
- **`question`** — the canonical customer question this entry answers.
- **`keywords`** — trigger words/phrases matched against the customer's message (English or
  Bangla both work).
- **`answer`** — the reply sent to the customer.

Also in the file:

- **`business`** — studio name, tagline, support hours and handoff channel.
- **`smalltalk`** — greetings, thanks and farewells.
- **`escalation_message`** — sent when nothing matches; keep the response-time expectation
  and follow-up instructions in it.

After editing, restart the server (`Ctrl+C`, then `npm start`) for changes to take effect.

