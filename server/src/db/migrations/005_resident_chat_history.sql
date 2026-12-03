ALTER TABLE reporting_chats ADD COLUMN title TEXT NOT NULL DEFAULT 'Maintenance conversation';
ALTER TABLE reporting_chats ADD COLUMN updated_at TEXT;
ALTER TABLE reporting_chats ADD COLUMN demo INTEGER NOT NULL DEFAULT 0 CHECK (demo IN (0, 1));
UPDATE reporting_chats SET
  updated_at = COALESCE((SELECT MAX(at) FROM reporting_chat_messages WHERE chat_id = reporting_chats.id), created_at),
  title = COALESCE(
    (SELECT SUBSTR(t.title, 1, 60) FROM reporting_chat_tickets ct JOIN tickets t ON t.id = ct.ticket_id WHERE ct.chat_id = reporting_chats.id LIMIT 1),
    (SELECT SUBSTR(text, 1, 60) FROM reporting_chat_messages WHERE chat_id = reporting_chats.id AND role = 'resident' ORDER BY id LIMIT 1),
    'Maintenance conversation');
CREATE INDEX reporting_chats_resident_updated_idx ON reporting_chats(resident_id, updated_at DESC);
-- Only sanitized conversation context, never provider payloads, prompts, or tool traffic.
CREATE TABLE reporting_chat_state (
  chat_id TEXT PRIMARY KEY REFERENCES reporting_chats(id) ON DELETE CASCADE,
  state TEXT NOT NULL
);
-- A stable client message key prevents a lost-response retry from replaying actions.
CREATE TABLE reporting_chat_turns (
  chat_id TEXT NOT NULL REFERENCES reporting_chats(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL,
  status INTEGER,
  response TEXT,
  PRIMARY KEY (chat_id, request_id)
);
