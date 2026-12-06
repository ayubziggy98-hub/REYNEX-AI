import 'dotenv/config';
import express from 'express';
import path from 'path';
import crypto from 'crypto';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const { DatabaseSync } = require('node:sqlite');
const dbPath = path.join(__dirname, 'reynex_v2.db');
const db = new DatabaseSync(dbPath);

db.exec(`
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
`);

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '2mb' }));
app.use(express.static(__dirname));

const GROQ_API_KEY = (process.env.GROQ_API_KEY || '').trim();
const TAVILY_API_KEY = (process.env.TAVILY_API_KEY || '').trim();
const ENV_GROQ_MODEL = (process.env.GROQ_MODEL || '').trim();

const MODELS_BY_MODE = {
  auto: [
    ...(ENV_GROQ_MODEL ? [ENV_GROQ_MODEL] : []),
    'llama-3.3-70b-versatile',
    'openai/gpt-oss-20b',
    'llama3-70b-8192',
    'gemma2-9b-it'
  ],
  code: [
    ...(ENV_GROQ_MODEL ? [ENV_GROQ_MODEL] : []),
    'llama-3.3-70b-versatile',
    'qwen/qwen3-32b',
    'openai/gpt-oss-20b',
    'llama3-70b-8192'
  ],
  pro: [
    ...(ENV_GROQ_MODEL ? [ENV_GROQ_MODEL] : []),
    'llama-3.3-70b-versatile',
    'openai/gpt-oss-20b',
    'llama3-70b-8192',
    'gemma2-9b-it'
  ]
};

function makeId(prefix = 'id') {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function makeTitle(text = '') {
  const clean = String(text)
    .replace(/^\/img\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return 'New session';
  return clean.length > 36 ? `${clean.slice(0, 36)}...` : clean;
}

function getAllSessions() {
  return db
    .prepare('SELECT id, title, updated_at FROM sessions ORDER BY updated_at DESC, rowid DESC')
    .all();
}

function getSessionById(id) {
  return db.prepare('SELECT id, title, updated_at FROM sessions WHERE id = ?').get(String(id));
}

function getMessagesBySession(sessionId) {
  return db
    .prepare('SELECT id, session_id, role, content, created_at FROM messages WHERE session_id = ? ORDER BY rowid ASC')
    .all(String(sessionId));
}

function createSession(title = 'New session') {
  const id = makeId('sess');
  const now = new Date().toISOString();
  db.prepare('INSERT INTO sessions (id, title, updated_at) VALUES (?, ?, ?)').run(id, String(title), now);
  return getSessionById(id);
}

function saveMessage(sessionId, role, content) {
  const id = makeId('msg');
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO messages (id, session_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(id, String(sessionId), String(role), String(content), now);
  db.prepare('UPDATE sessions SET updated_at = ? WHERE id = ?').run(now, String(sessionId));
  return { id, session_id: String(sessionId), role: String(role), content: String(content), created_at: now };
}

function buildSystemPrompt(mode = 'auto') {
  const base = [
    'Wewe ni Reynex AI, msaidizi mahiri, safi, na mwenye mpangilio wa hali ya juu.',
    'Jibu kwa lugha ile ile aliyouliza mtumiaji. Kama mtumiaji ameuliza kwa Kiswahili, tumia Kiswahili sanifu, fasaha, na wazi bila kuchanganya maneno ya ovyo au kujirudia.',
    'Epuka kurudia aya au sentensi zile zile ndani ya jibu moja. Tumia vichwa vya habari, orodha, na code blocks safi pale inapofaa.'
  ];

  if (mode === 'code') {
    base.push(
      'Umebobea katika uandishi wa code (JavaScript, Node.js, Express, Python, C/C++, Java, PHP, SQL, HTML/CSS). Toa code iliyokamilika, sahihi, na maelezo mafupi yaliyonyooka.'
    );
  } else if (mode === 'pro') {
    base.push(
      'Umebobea katika mitandao ya kompyuta (VLAN, subnetting, routing, switching, Cisco Packet Tracer, Linux, usalama wa mtandao) na uchambuzi wa kina wa kiufundi.'
    );
  }

  return base.join('\n');
}

function needsWebSearch(query = '') {
  const q = String(query).toLowerCase();
  if (q.startsWith('/img')) return false;
  return /\b(leo|sasa|2026|habari|bei|matokeo|mshindi|ratiba|hali ya hewa|latest|current|news|weather|price|score)\b/.test(
    q
  );
}

async function runTavilySearch(query) {
  if (!TAVILY_API_KEY) return '';
  try {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: TAVILY_API_KEY,
        query,
        max_results: 4,
        search_depth: 'basic'
      })
    });
    if (!res.ok) return '';
    const data = await res.json();
    const items = Array.isArray(data.results) ? data.results : [];
    if (!items.length) return '';
    return items
      .map((item, idx) => `${idx + 1}. ${item.title}: ${item.content} (${item.url})`)
      .join('\n');
  } catch {
    return '';
  }
}

function buildImageReply(promptText) {
  const cleanPrompt =
    promptText.replace(/^\/img\s*/i, '').trim() || 'modern futuristic technology artwork';
  const encoded = encodeURIComponent(cleanPrompt);
  const seed = Math.floor(Math.random() * 100000);
  const url = `https://image.pollinations.ai/prompt/${encoded}?width=1024&height=1024&seed=${seed}&nologo=true`;
  return `Picha imetengenezwa kwa maelezo: **${cleanPrompt}**\n\n![${cleanPrompt}](${url})\n\n[Fungua picha kamili](${url})`;
}

async function callGroqChat(messages, mode = 'auto') {
  if (!GROQ_API_KEY) {
    throw new Error('GROQ_API_KEY haijawekwa kwenye faili la .env.');
  }

  const candidates = MODELS_BY_MODE[mode] || MODELS_BY_MODE.auto;
  let lastError = 'Imeshindikana kupata jibu kutoka Groq.';

  for (const model of candidates) {
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${GROQ_API_KEY}`
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: mode === 'code' ? 0.3 : 0.65,
          max_tokens: 2048
        })
      });

      const data = await res.json();
      if (!res.ok) {
        lastError = data?.error?.message || `Hitilafu ya model ${model}`;
        continue;
      }

      const reply = data?.choices?.[0]?.message?.content?.trim();
      if (reply) return reply;
      lastError = `Model ${model} haikurudisha maandishi.`;
    } catch (err) {
      lastError = err.message || 'Hitilafu ya mtandao kwenda Groq.';
    }
  }

  throw new Error(lastError);
}

app.get('/api/sessions', (req, res) => {
  try {
    const sessions = getAllSessions();
    res.json({ sessions });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/sessions', (req, res) => {
  try {
    const title = makeTitle(req.body?.title || 'New session');
    const session = createSession(title);
    res.json({ session, messages: [] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/sessions/:id/messages', (req, res) => {
  try {
    const session = getSessionById(req.params.id);
    if (!session) {
      return res.status(404).json({ error: 'Session haikupatikana.' });
    }
    const messages = getMessagesBySession(session.id);
    res.json({ session, messages });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/chat', async (req, res) => {
  try {
    const rawMessage = String(req.body?.message || '').trim();
    const mode = ['auto', 'code', 'pro'].includes(req.body?.mode) ? req.body.mode : 'auto';
    let sessionId = req.body?.sessionId;

    if (!rawMessage) {
      return res.status(400).json({ error: 'Tafadhali andika ujumbe.' });
    }

    let session = sessionId ? getSessionById(sessionId) : null;
    if (!session) {
      session = createSession(makeTitle(rawMessage));
      sessionId = session.id;
    }

    const existingMessages = getMessagesBySession(sessionId);
    const hasPriorUserMsg = existingMessages.some((m) => m.role === 'user');
    if (!hasPriorUserMsg) {
      const nextTitle = makeTitle(rawMessage);
      db.prepare('UPDATE sessions SET title = ? WHERE id = ?').run(String(nextTitle), String(sessionId));
    }

    saveMessage(sessionId, 'user', rawMessage);

    let assistantReply = '';
    if (/^\/img\b/i.test(rawMessage)) {
      assistantReply = buildImageReply(rawMessage);
    } else {
      const historyForModel = getMessagesBySession(sessionId)
        .slice(-12)
        .map((m) => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: m.content
        }));

      const systemParts = [buildSystemPrompt(mode)];
      if (needsWebSearch(rawMessage)) {
        const searchContext = await runTavilySearch(rawMessage);
        if (searchContext) {
          systemParts.push(`Taarifa za mtandao zinazohusiana na swali:\n${searchContext}`);
        }
      }

      assistantReply = await callGroqChat(
        [{ role: 'system', content: systemParts.join('\n\n') }, ...historyForModel],
        mode
      );
    }

    saveMessage(sessionId, 'assistant', assistantReply);

    const updatedSession = getSessionById(sessionId);
    const messages = getMessagesBySession(sessionId);

    res.json({
      sessionId,
      session: updatedSession,
      reply: assistantReply,
      messages
    });
  } catch (err) {
    console.error('Chat error:', err);
    res.status(500).json({ error: err.message || 'Hitilafu ya ndani ya server.' });
  }
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Reynex AI server inafanya kazi kwenye http://localhost:${PORT}`);
});