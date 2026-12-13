'use strict';

/**
 * NovaCare Studio chat API.
 *   POST /api/chat  - FAQ-based answers with rule-based fallback
 *   GET  /api/faq   - FAQ list for frontend quick replies
 *
 * Matching pipeline: normalize (lowercase, strip punctuation) ->
 * tokenize -> drop stopwords -> keyword-overlap scoring ->
 * confident match returns the FAQ answer, otherwise a human-handoff
 * response (optionally enhanced by AI when an API key is configured).
 * Works fully with NO API key.
 */

const fs = require('fs');
const path = require('path');
const express = require('express');

const router = express.Router();

const KB_PATH = path.join(__dirname, '..', '..', 'knowledge_base.json');
const MAX_MESSAGE_LENGTH = 500;
const CONFIDENCE_THRESHOLD = 0.3;

const DEFAULT_ESCALATION =
  "I'm sorry, I couldn't find an answer to that. I've escalated your " +
  "question to a human specialist who will follow up within one business " +
  "day. You can also reach us at +1 (800) 555-0142.";

// --- Knowledge base loading (never crash on a missing/malformed file) ---

let kb = { business: {}, intents: [], smalltalk: [], escalation_message: DEFAULT_ESCALATION };

function loadKnowledgeBase() {
  try {
    const parsed = JSON.parse(fs.readFileSync(KB_PATH, 'utf8'));
    kb = {
      business: parsed.business || {},
      intents: Array.isArray(parsed.intents) ? parsed.intents : [],
      smalltalk: Array.isArray(parsed.smalltalk) ? parsed.smalltalk : [],
      escalation_message:
        typeof parsed.escalation_message === 'string' && parsed.escalation_message.trim()
          ? parsed.escalation_message
          : DEFAULT_ESCALATION,
    };
    console.log('[kb] loaded ' + kb.intents.length + ' intents from knowledge_base.json');
  } catch (err) {
    console.error('[kb] failed to load knowledge_base.json (' + err.message + '); using empty knowledge base');
    kb = { business: {}, intents: [], smalltalk: [], escalation_message: DEFAULT_ESCALATION };
  }
}

loadKnowledgeBase();

// --- Normalization and scoring ---

function normalize(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')   // remove punctuation
    .replace(/\s+/g, ' ')
    .trim();
}

const STOP_WORDS = new Set([
  'a','an','the','and','or','but','if','of','to','in','on','at','by','for','with','from',
  'about','into','over','after','before','is','are','am','was','were','be','been','being',
  'do','does','did','have','has','had','will','would','can','could','should','shall','may',
  'might','must','i','you','he','she','it','we','they','me','my','your','our','their','this',
  'that','these','those','what','which','who','whom','how','when','where','why','there','here',
  'not','no','so','too','very','just','also','please','really','something','anything','today',
  'now','still','any','some','all','out','up','off','want','need','get','কি','আপনার','আপনি','আমি','আমার','কেমন','কোন','হয়','জন্য','করা',
]);

/** Keyword token match with light prefix tolerance (refund <-> refunds). */
function tokenMatches(inputToken, keywordToken) {
  if (inputToken === keywordToken) return true;
  return (
    inputToken.length >= 4 &&
    keywordToken.length >= 4 &&
    (inputToken.startsWith(keywordToken) || keywordToken.startsWith(inputToken))
  );
}

/** Score = 0.7 * precision (hits / input tokens) + 0.3 * coverage (distinct keyword tokens hit / total). */
function scoreEntry(contentTokens, keywords) {
  const kwTokens = new Set();
  (keywords || []).forEach(function (kw) {
    normalize(kw).split(' ').forEach(function (t) { if (t) kwTokens.add(t); });
  });
  if (kwTokens.size === 0 || contentTokens.length === 0) return { score: 0, hits: 0 };

  let hits = 0;
  const matched = new Set();
  contentTokens.forEach(function (token) {
    for (const kw of kwTokens) {
      if (tokenMatches(token, kw)) {
        hits += 1;
        matched.add(kw);
        return;
      }
    }
  });

  const precision = hits / contentTokens.length;
  const coverage = matched.size / kwTokens.size;
  return { score: 0.7 * precision + 0.3 * coverage, hits: hits };
}

function findBestMatch(contentTokens) {
  let best = null;
  kb.intents.concat(kb.smalltalk).forEach(function (entry) {
    if (!entry || !entry.id || !Array.isArray(entry.keywords)) return;
    const result = scoreEntry(contentTokens, entry.keywords);
    if (
      !best ||
      result.score > best.score ||
      (result.score === best.score && result.hits > best.hits)
    ) {
      best = { score: result.score, hits: result.hits, entry: entry };
    }
  });
  if (!best || best.hits === 0 || best.score < CONFIDENCE_THRESHOLD) return null;
  return best;
}

/** Up to 4 quick-reply questions, one per category where possible. */
function buildSuggestions() {
  const seen = {};
  const out = [];
  kb.intents.forEach(function (entry) {
    if (!entry.question) return;
    const category = entry.category || 'general';
    if (seen[category] || out.length >= 4) return;
    seen[category] = true;
    out.push(entry.question);
  });
  kb.intents.forEach(function (entry) {
    if (out.length >= 4) return;
    if (entry.question && out.indexOf(entry.question) === -1) out.push(entry.question);
  });
  return out;
}

// --- Optional AI enhancement (degrades to fallback on any failure) ---

async function askAi(message) {
  const key = process.env.NOVACARE_AI_KEY || process.env.OPENAI_API_KEY;
  if (!key) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(function () { controller.abort(); }, 8000);
    const res = await fetch(process.env.NOVACARE_AI_URL || 'https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + key,
      },
      body: JSON.stringify({
        model: process.env.NOVACARE_AI_MODEL || 'gpt-4o-mini',
        max_tokens: 300,
        messages: [
          {
            role: 'system',
            content:
              'You are Nova, the customer-support assistant for NovaCare Studio, a fictional skincare and wellness studio. ' +
              'Answer concisely and professionally. If the question is not something you can answer, say a human specialist ' +
              'will follow up within one business day.',
          },
          { role: 'user', content: message },
        ],
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    const reply = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    return typeof reply === 'string' && reply.trim() ? reply.trim() : null;
  } catch (err) {
    console.error('[ai] request failed: ' + err.message);
    return null;
  }
}

// --- Body parsing with JSON errors as JSON (never HTML) ---

function parseJsonBody(req, res, next) {
  express.json({ limit: '32kb' })(req, res, function (err) {
    if (err) {
      return res.status(400).json({ error: 'Request body must be valid JSON' });
    }
    next();
  });
}

// --- Routes ---

router.post('/chat', parseJsonBody, async function (req, res) {
  const body = req.body;
  if (!body || typeof body !== 'object') {
    return res.status(400).json({ error: 'A JSON body with a \'message\' field is required' });
  }

  const message = body.message;
  if (message === undefined || message === null) {
    return res.status(400).json({ error: '\'message\' is required' });
  }
  if (typeof message !== 'string') {
    return res.status(400).json({ error: '\'message\' must be a string' });
  }
  if (message.trim() === '') {
    return res.status(400).json({ error: '\'message\' must not be empty' });
  }
  if (message.length > MAX_MESSAGE_LENGTH) {
    return res.status(400).json({
      error: '\'message\' must be ' + MAX_MESSAGE_LENGTH + ' characters or fewer',
      max: MAX_MESSAGE_LENGTH,
    });
  }

  const normalized = normalize(message);
  const tokens = normalized ? normalized.split(' ') : [];
  const contentTokens = tokens.filter(function (t) { return !STOP_WORDS.has(t); });
  const effectiveTokens = contentTokens.length ? contentTokens : tokens;

  const best = effectiveTokens.length ? findBestMatch(effectiveTokens) : null;
  if (best) {
    return res.json({
      reply: best.entry.answer,
      source: 'faq',
      matched_intent: best.entry.id,
      escalated: false,
    });
  }

  // No confident FAQ match: try optional AI, otherwise hand off to a human.
  const aiReply = await askAi(message);
  if (aiReply) {
    return res.json({ reply: aiReply, source: 'ai', escalated: false });
  }

  return res.json({
    reply: kb.escalation_message,
    source: 'fallback',
    escalated: true,
    suggestions: buildSuggestions(),
  });
});

router.get('/faq', function (req, res) {
  res.json({
    faqs: kb.intents.map(function (entry) {
      return { id: entry.id, category: entry.category, question: entry.question };
    }),
  });
});

module.exports = router;
// Test/debug hook: expose scoring internals for verification scripts.
router._internals = {
  normalize: normalize,
  scoreEntry: scoreEntry,
  findBestMatch: findBestMatch,
  STOP_WORDS: STOP_WORDS,
  getKb: function () { return kb; },
};

