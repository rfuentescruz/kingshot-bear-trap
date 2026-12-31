-- KvK Rally Command. One row per board; the whole board (leaders, groups, rallies) is one JSON document.
-- version goes up by one on every change, so two commanders can't overwrite each other.
CREATE TABLE rally_boards (
  id         INTEGER PRIMARY KEY,
  edit_code  TEXT NOT NULL UNIQUE,               -- /r/<code> that can change the board
  view_code  TEXT NOT NULL UNIQUE,               -- /r/<code> that can only watch it
  state      TEXT NOT NULL,
  version    INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX rally_boards_updated ON rally_boards(updated_at);
