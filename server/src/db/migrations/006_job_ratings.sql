-- Dev 3: a resident's star rating and written feedback on a finished repair. One per request; the resident can edit it.
CREATE TABLE job_ratings (
  ticket_id     TEXT PRIMARY KEY REFERENCES tickets (id),
  resident_id   TEXT NOT NULL REFERENCES residents (id),
  -- The technician assigned when the rating was given, so staff can see ratings per technician.
  technician_id TEXT REFERENCES staff (id),
  stars         INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
  feedback      TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);
