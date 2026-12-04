CREATE TABLE visit_preferences (
  ticket_id TEXT PRIMARY KEY REFERENCES tickets(id) ON DELETE CASCADE,
  preferred_date TEXT NOT NULL,
  preferred_window TEXT NOT NULL CHECK (preferred_window IN ('morning', 'afternoon')),
  time_zone TEXT NOT NULL,
  saved_at TEXT NOT NULL
);
