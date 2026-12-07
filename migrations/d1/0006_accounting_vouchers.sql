PRAGMA foreign_keys = ON;

-- Preserve the working income/expense store and its IDs for the existing ledger UI.
ALTER TABLE transactions RENAME TO legacy_transactions;

CREATE TABLE transactions (
  id TEXT PRIMARY KEY,
  farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE RESTRICT,
  transaction_number TEXT NOT NULL,
  transaction_date TEXT NOT NULL CHECK(transaction_date GLOB '????-??-??'),
  transaction_type TEXT NOT NULL CHECK(transaction_type IN ('PURCHASE','SALES','PAYMENT','RECEIPT','OPENING_BALANCE','JOURNAL','REVERSAL')),
  party_type TEXT CHECK(party_type IN ('CUSTOMER','VENDOR','OTHER')),
  party_id INTEGER REFERENCES parties(id) ON DELETE RESTRICT,
  crop_department_id INTEGER REFERENCES crops_departments(id) ON DELETE RESTRICT,
  description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 1000),
  reference_number TEXT NOT NULL DEFAULT '' CHECK(length(reference_number) <= 120),
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','POSTED','CANCELLED')),
  created_by_employee_id INTEGER NOT NULL,
  created_by_employee_name TEXT NOT NULL CHECK(length(created_by_employee_name) BETWEEN 1 AND 120),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_by_employee_id INTEGER NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(farmer_id,transaction_number),
  UNIQUE(farmer_id,id),
  FOREIGN KEY(farmer_id,created_by_employee_id) REFERENCES employees(farmer_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(farmer_id,updated_by_employee_id) REFERENCES employees(farmer_id,id) ON DELETE RESTRICT
);
CREATE INDEX idx_vouchers_farmer_date ON transactions(farmer_id,transaction_date DESC,id);
CREATE INDEX idx_vouchers_farmer_type_status ON transactions(farmer_id,transaction_type,status,transaction_date);
CREATE INDEX idx_vouchers_farmer_party ON transactions(farmer_id,party_id,transaction_date);
CREATE INDEX idx_vouchers_farmer_crop ON transactions(farmer_id,crop_department_id,transaction_date);
CREATE INDEX idx_vouchers_created_by ON transactions(farmer_id,created_by_employee_id,created_at);

CREATE TABLE transaction_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE RESTRICT,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  transaction_type TEXT NOT NULL CHECK(transaction_type IN ('DR','CR')),
  amount INTEGER NOT NULL CHECK(amount > 0),
  description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 500),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_transaction_entries_transaction ON transaction_entries(transaction_id,id);
CREATE INDEX idx_transaction_entries_account ON transaction_entries(account_id,transaction_id);

CREATE TABLE transaction_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE RESTRICT,
  transaction_id TEXT NOT NULL,
  line_number INTEGER NOT NULL CHECK(line_number > 0),
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  item_description TEXT NOT NULL CHECK(length(trim(item_description)) BETWEEN 1 AND 240),
  quantity_milli INTEGER NOT NULL CHECK(quantity_milli > 0),
  unit TEXT NOT NULL CHECK(length(trim(unit)) BETWEEN 1 AND 24),
  rate_paise INTEGER NOT NULL CHECK(rate_paise > 0),
  line_total_paise INTEGER NOT NULL CHECK(line_total_paise > 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(transaction_id,line_number),
  FOREIGN KEY(farmer_id,transaction_id) REFERENCES transactions(farmer_id,id) ON DELETE RESTRICT
);
CREATE INDEX idx_transaction_items_transaction ON transaction_items(farmer_id,transaction_id,line_number);

CREATE TABLE payment_allocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE RESTRICT,
  payment_transaction_id TEXT NOT NULL,
  purchase_transaction_id TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount > 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(farmer_id,payment_transaction_id,purchase_transaction_id),
  FOREIGN KEY(farmer_id,payment_transaction_id) REFERENCES transactions(farmer_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(farmer_id,purchase_transaction_id) REFERENCES transactions(farmer_id,id) ON DELETE RESTRICT
);
CREATE INDEX idx_payment_allocations_purchase ON payment_allocations(farmer_id,purchase_transaction_id);
CREATE TABLE receipt_allocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE RESTRICT,
  receipt_transaction_id TEXT NOT NULL,
  sales_transaction_id TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount > 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(farmer_id,receipt_transaction_id,sales_transaction_id),
  FOREIGN KEY(farmer_id,receipt_transaction_id) REFERENCES transactions(farmer_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(farmer_id,sales_transaction_id) REFERENCES transactions(farmer_id,id) ON DELETE RESTRICT
);
CREATE INDEX idx_receipt_allocations_sales ON receipt_allocations(farmer_id,sales_transaction_id);

CREATE TRIGGER transactions_validate_party_insert
BEFORE INSERT ON transactions
WHEN NEW.party_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM parties p WHERE p.id=NEW.party_id AND p.farmer_id=NEW.farmer_id AND p.status='ACTIVE'
    AND ((NEW.party_type='VENDOR' AND p.party_type IN ('VENDOR','BOTH')) OR (NEW.party_type='CUSTOMER' AND p.party_type IN ('CUSTOMER','BOTH')) OR NEW.party_type='OTHER')
)
BEGIN SELECT RAISE(ABORT,'party does not belong to farmer or has incompatible type'); END;
CREATE TRIGGER transactions_validate_crop_insert
BEFORE INSERT ON transactions
WHEN NEW.crop_department_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM crops_departments c WHERE c.id=NEW.crop_department_id AND c.farmer_id=NEW.farmer_id AND c.status='ACTIVE')
BEGIN SELECT RAISE(ABORT,'crop or department does not belong to farmer or is inactive'); END;
CREATE TRIGGER transactions_validate_party_update
BEFORE UPDATE OF farmer_id,party_type,party_id ON transactions
WHEN NEW.party_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM parties p WHERE p.id=NEW.party_id AND p.farmer_id=NEW.farmer_id AND p.status='ACTIVE'
    AND ((NEW.party_type='VENDOR' AND p.party_type IN ('VENDOR','BOTH')) OR (NEW.party_type='CUSTOMER' AND p.party_type IN ('CUSTOMER','BOTH')) OR NEW.party_type='OTHER')
)
BEGIN SELECT RAISE(ABORT,'party does not belong to farmer or has incompatible type'); END;
CREATE TRIGGER transactions_validate_crop_update
BEFORE UPDATE OF farmer_id,crop_department_id ON transactions
WHEN NEW.crop_department_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM crops_departments c WHERE c.id=NEW.crop_department_id AND c.farmer_id=NEW.farmer_id AND c.status='ACTIVE')
BEGIN SELECT RAISE(ABORT,'crop or department does not belong to farmer or is inactive'); END;

CREATE TRIGGER entries_validate_ownership_insert
BEFORE INSERT ON transaction_entries
WHEN NOT EXISTS (
  SELECT 1 FROM transactions t JOIN accounts a ON a.id=NEW.account_id
  WHERE t.id=NEW.transaction_id AND t.farmer_id=a.farmer_id
)
BEGIN SELECT RAISE(ABORT,'transaction and account must belong to the same farmer'); END;
CREATE TRIGGER entries_validate_ownership_update
BEFORE UPDATE OF transaction_id,account_id ON transaction_entries
WHEN NOT EXISTS (
  SELECT 1 FROM transactions t JOIN accounts a ON a.id=NEW.account_id
  WHERE t.id=NEW.transaction_id AND t.farmer_id=a.farmer_id
)
BEGIN SELECT RAISE(ABORT,'transaction and account must belong to the same farmer'); END;
CREATE TRIGGER entries_require_draft_insert
BEFORE INSERT ON transaction_entries
WHEN (SELECT status FROM transactions WHERE id=NEW.transaction_id)!='DRAFT'
BEGIN SELECT RAISE(ABORT,'entries can only be added to draft transactions'); END;
CREATE TRIGGER entries_protect_posted_update
BEFORE UPDATE ON transaction_entries
WHEN (SELECT status FROM transactions WHERE id=OLD.transaction_id)!='DRAFT'
BEGIN SELECT RAISE(ABORT,'posted transaction entries are immutable'); END;
CREATE TRIGGER entries_protect_posted_delete
BEFORE DELETE ON transaction_entries
WHEN (SELECT status FROM transactions WHERE id=OLD.transaction_id)!='DRAFT'
BEGIN SELECT RAISE(ABORT,'posted transaction entries are immutable'); END;
CREATE TRIGGER transactions_validate_post
BEFORE UPDATE OF status ON transactions
WHEN NEW.status='POSTED' AND OLD.status='DRAFT' AND (
  (SELECT COALESCE(SUM(amount),0) FROM transaction_entries WHERE transaction_id=NEW.id AND transaction_type='DR')=0 OR
  (SELECT COALESCE(SUM(amount),0) FROM transaction_entries WHERE transaction_id=NEW.id AND transaction_type='DR') !=
  (SELECT COALESCE(SUM(amount),0) FROM transaction_entries WHERE transaction_id=NEW.id AND transaction_type='CR')
)
BEGIN SELECT RAISE(ABORT,'posted transaction must have equal positive DR and CR totals'); END;
CREATE TRIGGER transactions_protect_posted_delete
BEFORE DELETE ON transactions
WHEN OLD.status!='DRAFT'
BEGIN SELECT RAISE(ABORT,'posted transactions cannot be deleted'); END;

CREATE TRIGGER items_validate_ownership_insert
BEFORE INSERT ON transaction_items
WHEN NOT EXISTS (
  SELECT 1 FROM transactions t JOIN accounts a ON a.id=NEW.account_id
  WHERE t.id=NEW.transaction_id AND t.farmer_id=NEW.farmer_id AND t.farmer_id=a.farmer_id AND t.status='DRAFT'
)
BEGIN SELECT RAISE(ABORT,'items, accounts, and transaction must belong to the same farmer and transaction must be draft'); END;
CREATE TRIGGER payment_allocations_validate_insert
BEFORE INSERT ON payment_allocations
WHEN NOT EXISTS (
  SELECT 1 FROM transactions p JOIN transactions i ON i.id=NEW.purchase_transaction_id AND i.farmer_id=p.farmer_id
  JOIN accounts a ON a.farmer_id=p.farmer_id AND a.system_key='VENDOR_PAYABLE'
  WHERE p.id=NEW.payment_transaction_id AND p.farmer_id=NEW.farmer_id AND p.transaction_type='PAYMENT' AND p.status='POSTED'
    AND i.transaction_type='PURCHASE' AND i.status='POSTED' AND p.party_id=i.party_id
    AND (SELECT COALESCE(SUM(e.amount),0) FROM transaction_entries e WHERE e.transaction_id=p.id AND e.account_id=a.id AND e.transaction_type='DR') >=
        (SELECT COALESCE(SUM(x.amount),0) FROM payment_allocations x WHERE x.payment_transaction_id=p.id) + NEW.amount
    AND NEW.amount <= (SELECT COALESCE(SUM(e.amount),0) FROM transaction_entries e WHERE e.transaction_id=i.id AND e.account_id=a.id AND e.transaction_type='CR') -
        (SELECT COALESCE(SUM(x.amount),0) FROM payment_allocations x WHERE x.purchase_transaction_id=i.id)
)
BEGIN SELECT RAISE(ABORT,'payment allocation is invalid or exceeds the invoice balance'); END;
CREATE TRIGGER receipt_allocations_validate_insert
BEFORE INSERT ON receipt_allocations
WHEN NOT EXISTS (
  SELECT 1 FROM transactions r JOIN transactions i ON i.id=NEW.sales_transaction_id AND i.farmer_id=r.farmer_id
  JOIN accounts a ON a.farmer_id=r.farmer_id AND a.system_key='CUSTOMER_RECEIVABLE'
  WHERE r.id=NEW.receipt_transaction_id AND r.farmer_id=NEW.farmer_id AND r.transaction_type='RECEIPT' AND r.status='POSTED'
    AND i.transaction_type='SALES' AND i.status='POSTED' AND r.party_id=i.party_id
    AND (SELECT COALESCE(SUM(e.amount),0) FROM transaction_entries e WHERE e.transaction_id=r.id AND e.account_id=a.id AND e.transaction_type='CR') >=
        (SELECT COALESCE(SUM(x.amount),0) FROM receipt_allocations x WHERE x.receipt_transaction_id=r.id) + NEW.amount
    AND NEW.amount <= (SELECT COALESCE(SUM(e.amount),0) FROM transaction_entries e WHERE e.transaction_id=i.id AND e.account_id=a.id AND e.transaction_type='DR') -
        (SELECT COALESCE(SUM(x.amount),0) FROM receipt_allocations x WHERE x.sales_transaction_id=i.id)
)
BEGIN SELECT RAISE(ABORT,'receipt allocation is invalid or exceeds the invoice balance'); END;

-- Import legacy rows as balanced posted journals, preserving the source table and its details.
INSERT INTO transactions(id,farmer_id,transaction_number,transaction_date,transaction_type,description,reference_number,status,created_by_employee_id,created_by_employee_name,created_at,updated_by_employee_id,updated_at)
SELECT 'LEGACY-'||l.id,l.farmer_id,'LEGACY-'||l.id,l.date,'JOURNAL',
       'Imported legacy '||l.type||': '||l.category||' / '||l.crop||' / '||l.notes,
       COALESCE(l.legacy_id,''),'DRAFT',e.id,e.name,l.created_at,e.id,l.updated_at
FROM legacy_transactions l JOIN employees e ON e.farmer_id=l.farmer_id AND e.is_owner=1;

INSERT INTO transaction_entries(transaction_id,account_id,transaction_type,amount,description,created_at)
SELECT t.id,a.id,
       CASE WHEN l.type='expense' THEN 'DR' ELSE 'CR' END,
       l.amount_cents,'Legacy '||l.category||' · '||l.crop,l.created_at
FROM legacy_transactions l JOIN transactions t ON t.transaction_number='LEGACY-'||l.id AND t.farmer_id=l.farmer_id
JOIN accounts a ON a.farmer_id=l.farmer_id AND a.system_key=CASE WHEN l.type='expense' THEN 'OTHER_EXPENSE' ELSE 'CROP_SALES' END
UNION ALL
SELECT t.id,a.id,
       CASE WHEN l.type='expense' THEN 'CR' ELSE 'DR' END,
       l.amount_cents,'Legacy cash counterpart',l.created_at
FROM legacy_transactions l JOIN transactions t ON t.transaction_number='LEGACY-'||l.id AND t.farmer_id=l.farmer_id
JOIN accounts a ON a.farmer_id=l.farmer_id AND a.system_key='CASH';

UPDATE transactions SET status='POSTED' WHERE transaction_type='JOURNAL' AND transaction_number LIKE 'LEGACY-%';
