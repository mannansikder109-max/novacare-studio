'use strict';

/**
 * NovaCare Studio chat UI.
 * Vanilla JS — no frameworks, no CDN. Talks to POST /api/chat and GET /api/faq.
 */

const API_CHAT = '/api/chat';
const API_FAQ = '/api/faq';

const els = {
  form: document.getElementById('chat-form'),
  input: document.getElementById('message-input'),
  send: document.getElementById('send-button'),
  messages: document.getElementById('messages'),
  faqChips: document.getElementById('faq-chips'),
};

let pending = false;

/* ---------- DOM helpers ---------- */

function scrollToLatest() {
  els.messages.scrollTop = els.messages.scrollHeight;
}

function createRow(role) {
  const row = document.createElement('div');
  row.className = 'msg-row ' + role;

  if (role === 'bot') {
    const avatar = document.createElement('div');
    avatar.className = 'msg-avatar';
    avatar.setAttribute('aria-hidden', 'true');
    avatar.textContent = 'NC';
    row.appendChild(avatar);
  }

  return row;
}

function addUserMessage(text) {
  const row = createRow('user');
  const bubble = document.createElement('div');
  bubble.className = 'bubble user';
  bubble.textContent = text;
  row.appendChild(bubble);
  els.messages.appendChild(row);
  scrollToLatest();
}

function addBotMessage(text, { escalated = false, suggestions = [] } = {}) {
  const row = createRow('bot');
  const bubble = document.createElement('div');
  bubble.className = 'bubble bot' + (escalated ? ' escalated' : '');

  if (escalated) {
    const banner = document.createElement('div');
    banner.className = 'escalation-banner';
    const icon = document.createElement('span');
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = '👤';
    banner.appendChild(icon);
    banner.appendChild(document.createTextNode(' Handing you over to a human agent'));
    bubble.appendChild(banner);
  }

  const body = document.createElement('p');
  body.className = 'bubble-text';
  body.style.margin = '0';
  body.textContent = text;
  bubble.appendChild(body);

  if (escalated && Array.isArray(suggestions) && suggestions.length > 0) {
    const group = document.createElement('div');
    group.className = 'suggestions';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Suggested questions');
    for (const question of suggestions) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip suggestion-chip';
      chip.textContent = question;
      chip.addEventListener('click', () => sendMessage(question));
      group.appendChild(chip);
    }
    bubble.appendChild(group);
  }

  row.appendChild(bubble);
  els.messages.appendChild(row);
  scrollToLatest();
}

function addErrorMessage(text) {
  const row = createRow('bot');
  // Errors drop the avatar row styling slightly: keep avatar for layout stability.
  const bubble = document.createElement('div');
  bubble.className = 'bubble error';
  bubble.setAttribute('role', 'alert');
  bubble.textContent = text;
  row.appendChild(bubble);
  els.messages.appendChild(row);
  scrollToLatest();
}

function showTyping() {
  if (document.getElementById('typing-indicator')) return;
  const row = createRow('bot');
  row.id = 'typing-indicator';
  const bubble = document.createElement('div');
  bubble.className = 'bubble bot typing';
  bubble.setAttribute('aria-label', 'Assistant is typing');
  for (let i = 0; i < 3; i++) {
    bubble.appendChild(document.createElement('span'));
  }
  row.appendChild(bubble);
  els.messages.appendChild(row);
  scrollToLatest();
}

function hideTyping() {
  const el = document.getElementById('typing-indicator');
  if (el) el.remove();
}

/* ---------- Sending ---------- */

async function sendMessage(text) {
  const message = (text || '').trim();
  if (!message || pending) return;

  pending = true;
  els.send.disabled = true;
  els.input.value = '';
  updateSendState();

  addUserMessage(message);
  showTyping();

  try {
    const res = await fetch(API_CHAT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message }),
    });

    let data = null;
    try {
      data = await res.json();
    } catch (parseErr) {
      data = null;
    }

    hideTyping();

    if (!res.ok) {
      addErrorMessage(
        (data && data.error) || 'Request failed (' + res.status + '). Please try again.'
      );
      return;
    }

    addBotMessage(data.reply, {
      escalated: Boolean(data.escalated),
      suggestions: data.suggestions || [],
    });
  } catch (err) {
    hideTyping();
    addErrorMessage('Could not reach our support service. Please make sure the server is running (npm start) and try again.');
  } finally {
    pending = false;
    updateSendState();
    scrollToLatest();
  }
}

function updateSendState() {
  els.send.disabled = pending || els.input.value.trim() === '';
}

/* ---------- FAQ quick replies ---------- */

async function loadFaqs() {
  try {
    const res = await fetch(API_FAQ);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    const faqs = (data && data.faqs) || [];

    els.faqChips.textContent = '';
    if (faqs.length === 0) {
      els.faqChips.textContent = 'No questions available right now.';
      return;
    }

    for (const faq of faqs) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip faq-chip';
      chip.textContent = faq.question;
      chip.setAttribute('aria-label', 'Ask: ' + faq.question);
      chip.addEventListener('click', () => sendMessage(faq.question));
      els.faqChips.appendChild(chip);
    }
  } catch (err) {
    els.faqChips.textContent = 'Could not load suggested questions — you can still type your own.';
    els.faqChips.classList.add('chips-error');
  }
}

/* ---------- Wiring ---------- */

els.form.addEventListener('submit', (event) => {
  event.preventDefault();
  sendMessage(els.input.value);
});

els.input.addEventListener('input', updateSendState);

document.addEventListener('DOMContentLoaded', () => {
  addBotMessage(
    'Hi! I’m the NovaCare Studio virtual assistant. Ask me about services, pricing, opening hours or bookings — or pick a question below.'
  );
  loadFaqs();
  updateSendState();
});
