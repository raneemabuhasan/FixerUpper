-- Dev 3: resident feedback on "while you wait" tips, and residents who turned tips off.

CREATE TABLE self_help_feedback (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  resident_id TEXT NOT NULL REFERENCES residents (id),
  guide_id    TEXT NOT NULL,
  rating      TEXT NOT NULL CHECK (rating IN ('helpful', 'not_helpful', 'fixed_it')),
  -- The request closed by "This fixed it", if there was one.
  ticket_id   TEXT REFERENCES tickets (id),
  created_at  TEXT NOT NULL
);

CREATE TABLE self_help_opt_outs (
  resident_id TEXT PRIMARY KEY REFERENCES residents (id),
  created_at  TEXT NOT NULL
);
