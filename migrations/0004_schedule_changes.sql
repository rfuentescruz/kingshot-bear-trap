-- Changes the King makes by hand, kept so the player can be told what happened.
ALTER TABLE assignments ADD COLUMN moved_from_buff TEXT;     -- where the player was when the day was published, if they've been moved since
ALTER TABLE assignments ADD COLUMN moved_from_slot INTEGER;

-- A cancelled player stays out of that day's schedule, even after a redo, until the King puts them back.
CREATE TABLE cancellations (
  cycle_id     INTEGER NOT NULL REFERENCES cycles(id) ON DELETE CASCADE,
  day          INTEGER NOT NULL CHECK (day BETWEEN 1 AND 5),
  player_id    INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  buff         TEXT NOT NULL,
  slot         INTEGER NOT NULL,
  cancelled_at INTEGER NOT NULL,
  PRIMARY KEY (cycle_id, day, player_id)
);
