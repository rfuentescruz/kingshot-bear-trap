-- KvK buff scheduler. A kingdom owns its King, officers and roster; a cycle (one KvK) owns links, answers, notes and schedules.
CREATE TABLE kingdoms (
  id              INTEGER PRIMARY KEY,           -- the in-game kingdom number, e.g. 2546
  public_schedule INTEGER NOT NULL DEFAULT 0,    -- 1: anyone can see published days at /buffs/k/<id>
  created_at      INTEGER NOT NULL
);

CREATE TABLE kingdom_members (
  kingdom_id INTEGER NOT NULL REFERENCES kingdoms(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       TEXT NOT NULL CHECK (role IN ('king', 'officer')),
  since      INTEGER NOT NULL,
  PRIMARY KEY (kingdom_id, user_id)
);
CREATE UNIQUE INDEX one_king_per_kingdom ON kingdom_members(kingdom_id) WHERE role = 'king';

-- One-time codes that make whoever claims them King or officer. Only a keyed hash is kept.
CREATE TABLE role_codes (
  id           INTEGER PRIMARY KEY,
  kingdom_id   INTEGER NOT NULL REFERENCES kingdoms(id) ON DELETE CASCADE,
  role         TEXT NOT NULL CHECK (role IN ('king', 'officer')),
  code_hash    TEXT NOT NULL UNIQUE,
  created_by   TEXT NOT NULL,
  by_admin     INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,
  cancelled_at INTEGER,
  claimed_by   TEXT,
  claimed_at   INTEGER
);
CREATE INDEX role_codes_kingdom ON role_codes(kingdom_id);

CREATE TABLE players (
  id           INTEGER PRIMARY KEY,
  kingdom_id   INTEGER NOT NULL REFERENCES kingdoms(id) ON DELETE CASCADE,
  alliance     TEXT NOT NULL,
  name         TEXT NOT NULL,
  alliance_key TEXT NOT NULL,                    -- normalized for matching what players type
  name_key     TEXT NOT NULL,
  game_id      TEXT,                             -- in-game Player ID, optional
  created_at   INTEGER NOT NULL,
  UNIQUE (kingdom_id, alliance_key, name_key)
);
CREATE UNIQUE INDEX players_game_id ON players(kingdom_id, game_id) WHERE game_id IS NOT NULL;

CREATE TABLE cycles (
  id         INTEGER PRIMARY KEY,
  kingdom_id INTEGER NOT NULL REFERENCES kingdoms(id) ON DELETE CASCADE,
  start_date TEXT NOT NULL,                      -- the Monday prep starts, YYYY-MM-DD, 00:00 UTC
  created_at INTEGER NOT NULL,
  UNIQUE (kingdom_id, start_date)
);

CREATE TABLE cycle_days (
  cycle_id     INTEGER NOT NULL REFERENCES cycles(id) ON DELETE CASCADE,
  day          INTEGER NOT NULL CHECK (day BETWEEN 1 AND 5),
  buff         TEXT,                             -- the default buff; NULL: no buffs planned that day
  generated_at INTEGER,                          -- set: answers are locked
  published_at INTEGER,                          -- set: players can see the schedule
  PRIMARY KEY (cycle_id, day)
);

CREATE TABLE cycle_players (
  cycle_id        INTEGER NOT NULL REFERENCES cycles(id) ON DELETE CASCADE,
  player_id       INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  note            TEXT NOT NULL DEFAULT '',      -- only the King and officers see this
  code            TEXT UNIQUE,                   -- the player's short link, /b/<code>
  code_expires_at INTEGER,
  pin_hash        TEXT,                          -- set when the player first opens the link
  fails           INTEGER NOT NULL DEFAULT 0,    -- wrong tries in a row; 5 locks the link
  epoch           INTEGER NOT NULL DEFAULT 0,    -- goes up on a reset, which signs out every device
  opened_at       INTEGER,
  PRIMARY KEY (cycle_id, player_id)
);

CREATE TABLE availability (
  cycle_id   INTEGER NOT NULL REFERENCES cycles(id) ON DELETE CASCADE,
  player_id  INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  day        INTEGER NOT NULL CHECK (day BETWEEN 1 AND 5),
  buff       TEXT,                               -- NULL: doesn't want a buff that day
  slots      TEXT NOT NULL,                      -- 48 characters, 1 for each half hour the player can make
  priority   INTEGER NOT NULL DEFAULT 0,         -- 1: the King chose them in a conflict
  answered_at INTEGER NOT NULL,                  -- first answer; editing doesn't lose your place in line
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (cycle_id, player_id, day)
);

CREATE TABLE assignments (
  cycle_id     INTEGER NOT NULL REFERENCES cycles(id) ON DELETE CASCADE,
  day          INTEGER NOT NULL CHECK (day BETWEEN 1 AND 5),
  buff         TEXT NOT NULL,
  slot         INTEGER NOT NULL CHECK (slot BETWEEN 0 AND 47),
  player_id    INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  source       TEXT NOT NULL CHECK (source IN ('chosen', 'leftover', 'manual')),
  pinned       INTEGER NOT NULL DEFAULT 0,
  appointed_at INTEGER,
  PRIMARY KEY (cycle_id, day, buff, slot),
  UNIQUE (cycle_id, day, player_id)              -- one buff per player per day
);

CREATE TABLE share_links (
  id         INTEGER PRIMARY KEY,
  cycle_id   INTEGER NOT NULL REFERENCES cycles(id) ON DELETE CASCADE,
  code       TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

-- Wrong codes per visitor in a ten-minute window. Visitors are kept as a keyed hash of their IP address.
CREATE TABLE attempts (
  visitor TEXT NOT NULL,
  bucket  INTEGER NOT NULL,
  n       INTEGER NOT NULL,
  PRIMARY KEY (visitor, bucket)
);
