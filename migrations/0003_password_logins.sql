-- Kings and officers without Discord sign in with their kingdom, a name and a password. The account is an ordinary row in
-- users (id "p:…"); this is how it signs in. It's deleted when they lose their role, so the name is free again.
CREATE TABLE password_logins (
  user_id       TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  kingdom_id    INTEGER NOT NULL REFERENCES kingdoms(id) ON DELETE CASCADE,
  name_key      TEXT NOT NULL,
  password_hash TEXT NOT NULL,                   -- iterations$salt$hash, keyed with SESSION_SECRET
  epoch         INTEGER NOT NULL DEFAULT 0,      -- goes up when the password changes, which signs out every other device
  created_at    INTEGER NOT NULL,
  UNIQUE (kingdom_id, name_key)
);
