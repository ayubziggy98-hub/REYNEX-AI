import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const dbPath = path.join(__dirname, 'reynex.db');
const db = new Database(dbPath);

db.exec(`
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS conversations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id INTEGER NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('user', 'assistant', 'system')),
    content TEXT NOT NULL,
    image_url TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
  );
`);

const insertConversationStmt = db.prepare(`
  INSERT INTO conversations (title) VALUES (?)
`);

const insertMessageStmt = db.prepare(`
  INSERT INTO messages (conversation_id, role, content, image_url)
  VALUES (?, ?, ?, ?)
`);

const listConversationsStmt = db.prepare(`
  SELECT id, title, created_at
  FROM conversations
  ORDER BY id DESC
`);

const listMessagesByConversationStmt = db.prepare(`
  SELECT id, conversation_id, role, content, image_url, created_at
  FROM messages
  WHERE conversation_id = ?
  ORDER BY id ASC
`);

export function createConversation(title = 'New session') {
  const cleanTitle = String(title || 'New session').trim() || 'New session';
  const info = insertConversationStmt.run(cleanTitle);
  return Number(info.lastInsertRowid);
}

export function addMessage(conversationId, role, content, imageUrl = null) {
  const convId = Number(conversationId);
  const cleanContent = String(content ?? '');
  const cleanImageUrl = imageUrl ? String(imageUrl) : null;
  const info = insertMessageStmt.run(convId, String(role), cleanContent, cleanImageUrl);
  return Number(info.lastInsertRowid);
}

export function getAllConversations() {
  return listConversationsStmt.all();
}

export function getConversationMessages(conversationId) {
  const convId = Number(conversationId);
  return listMessagesByConversationStmt.all(convId);
}

export default db;