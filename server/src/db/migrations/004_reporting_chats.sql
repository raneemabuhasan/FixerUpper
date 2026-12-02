-- Resident-facing reporting history, separate from model context and tool traffic.
CREATE TABLE reporting_chats (
  id TEXT PRIMARY KEY,
  resident_id TEXT NOT NULL REFERENCES residents(id),
  created_at TEXT NOT NULL
);
CREATE TABLE reporting_chat_messages (
  id INTEGER PRIMARY KEY,
  chat_id TEXT NOT NULL REFERENCES reporting_chats(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('resident', 'assistant')),
  text TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX reporting_chat_messages_chat_idx ON reporting_chat_messages(chat_id, id);
CREATE TABLE reporting_chat_tickets (
  chat_id TEXT NOT NULL REFERENCES reporting_chats(id) ON DELETE CASCADE,
  ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  PRIMARY KEY (chat_id, ticket_id)
);
CREATE INDEX reporting_chat_tickets_ticket_idx ON reporting_chat_tickets(ticket_id);
