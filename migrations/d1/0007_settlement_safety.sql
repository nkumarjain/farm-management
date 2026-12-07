PRAGMA foreign_keys = ON;

-- Allow a payment/receipt to allocate more than once to the same invoice over time.
DROP TRIGGER payment_allocations_validate_insert;
DROP TRIGGER receipt_allocations_validate_insert;
CREATE TABLE payment_allocations_rebuild (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE RESTRICT,
  payment_transaction_id TEXT NOT NULL,
  purchase_transaction_id TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount > 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(farmer_id,payment_transaction_id) REFERENCES transactions(farmer_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(farmer_id,purchase_transaction_id) REFERENCES transactions(farmer_id,id) ON DELETE RESTRICT
);
INSERT INTO payment_allocations_rebuild(id,farmer_id,payment_transaction_id,purchase_transaction_id,amount,created_at)
SELECT id,farmer_id,payment_transaction_id,purchase_transaction_id,amount,created_at FROM payment_allocations;
DROP TABLE payment_allocations;
ALTER TABLE payment_allocations_rebuild RENAME TO payment_allocations;
CREATE INDEX idx_payment_allocations_purchase ON payment_allocations(farmer_id,purchase_transaction_id);
CREATE INDEX idx_payment_allocations_voucher ON payment_allocations(farmer_id,payment_transaction_id);
ALTER TABLE payment_allocations ADD COLUMN idempotency_key TEXT;
CREATE UNIQUE INDEX idx_payment_allocations_idempotency ON payment_allocations(farmer_id,idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE TABLE receipt_allocations_rebuild (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE RESTRICT,
  receipt_transaction_id TEXT NOT NULL,
  sales_transaction_id TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount > 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(farmer_id,receipt_transaction_id) REFERENCES transactions(farmer_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(farmer_id,sales_transaction_id) REFERENCES transactions(farmer_id,id) ON DELETE RESTRICT
);
INSERT INTO receipt_allocations_rebuild(id,farmer_id,receipt_transaction_id,sales_transaction_id,amount,created_at)
SELECT id,farmer_id,receipt_transaction_id,sales_transaction_id,amount,created_at FROM receipt_allocations;
DROP TABLE receipt_allocations;
ALTER TABLE receipt_allocations_rebuild RENAME TO receipt_allocations;
CREATE INDEX idx_receipt_allocations_sales ON receipt_allocations(farmer_id,sales_transaction_id);
CREATE INDEX idx_receipt_allocations_voucher ON receipt_allocations(farmer_id,receipt_transaction_id);
ALTER TABLE receipt_allocations ADD COLUMN idempotency_key TEXT;
CREATE UNIQUE INDEX idx_receipt_allocations_idempotency ON receipt_allocations(farmer_id,idempotency_key) WHERE idempotency_key IS NOT NULL;

-- Allocation history is append-only. Reversals/adjustments use new transactions and rows.
CREATE TRIGGER payment_allocations_protect_update
BEFORE UPDATE ON payment_allocations
BEGIN SELECT RAISE(ABORT,'payment allocation history is immutable'); END;
CREATE TRIGGER payment_allocations_protect_delete
BEFORE DELETE ON payment_allocations
BEGIN SELECT RAISE(ABORT,'payment allocation history is immutable'); END;
CREATE TRIGGER receipt_allocations_protect_update
BEFORE UPDATE ON receipt_allocations
BEGIN SELECT RAISE(ABORT,'receipt allocation history is immutable'); END;
CREATE TRIGGER receipt_allocations_protect_delete
BEFORE DELETE ON receipt_allocations
BEGIN SELECT RAISE(ABORT,'receipt allocation history is immutable'); END;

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

ALTER TABLE transactions ADD COLUMN idempotency_key TEXT;
CREATE UNIQUE INDEX idx_transactions_idempotency ON transactions(farmer_id,idempotency_key) WHERE idempotency_key IS NOT NULL;
