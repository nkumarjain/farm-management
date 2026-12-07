PRAGMA foreign_keys = ON;

CREATE TABLE parties (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
  party_code TEXT NOT NULL,
  name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 160),
  mobile TEXT NOT NULL DEFAULT '' CHECK(length(mobile) <= 30),
  address TEXT NOT NULL DEFAULT '' CHECK(length(address) <= 500),
  party_type TEXT NOT NULL CHECK(party_type IN ('CUSTOMER','VENDOR','BOTH')),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','INACTIVE')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(farmer_id, party_code)
);
CREATE INDEX idx_parties_farmer_name ON parties(farmer_id, name COLLATE NOCASE);
CREATE INDEX idx_parties_farmer_type_status ON parties(farmer_id, party_type, status);

CREATE TABLE accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
  account_code TEXT NOT NULL,
  name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
  account_type TEXT NOT NULL CHECK(account_type IN ('ASSET','LIABILITY','EQUITY','INCOME','EXPENSE')),
  system_key TEXT,
  is_system INTEGER NOT NULL DEFAULT 0 CHECK(is_system IN (0,1)),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','INACTIVE')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(farmer_id, account_code),
  UNIQUE(farmer_id, system_key)
);
CREATE INDEX idx_accounts_farmer_type ON accounts(farmer_id, account_type, status);

WITH seed(account_code,name,account_type,system_key) AS (
  VALUES
    ('1000','Cash','ASSET','CASH'),
    ('1100','Bank','ASSET','BANK'),
    ('1200','Customer Receivables','ASSET','CUSTOMER_RECEIVABLE'),
    ('2000','Vendor Payables','LIABILITY','VENDOR_PAYABLE'),
    ('3000','Owner Capital','EQUITY','OWNER_CAPITAL'),
    ('3100','Drawings','EQUITY','DRAWINGS'),
    ('4000','Crop Sales','INCOME','CROP_SALES'),
    ('4100','Other Farm Income','INCOME','OTHER_INCOME'),
    ('5000','Seeds','EXPENSE','SEEDS'),
    ('5010','Fertilizers','EXPENSE','FERTILIZERS'),
    ('5020','Labour','EXPENSE','LABOUR'),
    ('5030','Machinery','EXPENSE','MACHINERY'),
    ('5040','Irrigation','EXPENSE','IRRIGATION'),
    ('5050','Electricity','EXPENSE','ELECTRICITY'),
    ('5060','Transport','EXPENSE','TRANSPORT'),
    ('5070','Rent / Lease','EXPENSE','RENT'),
    ('5080','Animal Feed','EXPENSE','ANIMAL_FEED'),
    ('5090','Other Farm Expenses','EXPENSE','OTHER_EXPENSE')
)
INSERT INTO accounts (farmer_id, account_code, name, account_type, system_key, is_system)
SELECT f.id, seed.account_code, seed.name, seed.account_type, seed.system_key, 1
FROM farmers f CROSS JOIN seed;
