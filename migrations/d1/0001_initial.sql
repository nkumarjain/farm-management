PRAGMA foreign_keys = ON;

CREATE TABLE farmers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 2 AND 100),
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_sessions_expiry ON sessions(expires_at);

CREATE TABLE transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
  legacy_id TEXT,
  date TEXT NOT NULL CHECK(date GLOB '????-??-??'),
  type TEXT NOT NULL CHECK(type IN ('income','expense')),
  amount_cents INTEGER NOT NULL CHECK(amount_cents > 0 AND amount_cents <= 9999999999999),
  category TEXT NOT NULL CHECK(length(category) BETWEEN 1 AND 100),
  crop TEXT NOT NULL CHECK(length(crop) BETWEEN 1 AND 100),
  paid_by_or_received_by TEXT NOT NULL DEFAULT '' CHECK(length(paid_by_or_received_by) <= 100),
  notes TEXT NOT NULL CHECK(length(notes) BETWEEN 1 AND 500),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_transactions_farmer_date ON transactions(farmer_id, date DESC, id DESC);
CREATE INDEX idx_transactions_farmer_category ON transactions(farmer_id, category);
CREATE INDEX idx_transactions_farmer_crop ON transactions(farmer_id, crop);
CREATE UNIQUE INDEX idx_transactions_legacy_import ON transactions(farmer_id, legacy_id) WHERE legacy_id IS NOT NULL;
