PRAGMA foreign_keys = ON;

-- Append-only links release invoice allocations when their settlement is reversed.
CREATE TABLE payment_allocation_reversals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE RESTRICT,
  allocation_id INTEGER NOT NULL REFERENCES payment_allocations(id) ON DELETE RESTRICT,
  reversal_transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE RESTRICT,
  amount INTEGER NOT NULL CHECK(amount > 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(farmer_id,allocation_id,reversal_transaction_id),
  FOREIGN KEY(farmer_id,reversal_transaction_id) REFERENCES transactions(farmer_id,id) ON DELETE RESTRICT
);
CREATE INDEX idx_payment_allocation_reversals_allocation ON payment_allocation_reversals(farmer_id,allocation_id);
CREATE TABLE receipt_allocation_reversals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE RESTRICT,
  allocation_id INTEGER NOT NULL REFERENCES receipt_allocations(id) ON DELETE RESTRICT,
  reversal_transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE RESTRICT,
  amount INTEGER NOT NULL CHECK(amount > 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(farmer_id,allocation_id,reversal_transaction_id),
  FOREIGN KEY(farmer_id,reversal_transaction_id) REFERENCES transactions(farmer_id,id) ON DELETE RESTRICT
);
CREATE INDEX idx_receipt_allocation_reversals_allocation ON receipt_allocation_reversals(farmer_id,allocation_id);

CREATE TRIGGER payment_allocation_reversals_validate
BEFORE INSERT ON payment_allocation_reversals
WHEN NOT EXISTS (
 SELECT 1 FROM payment_allocations a JOIN transactions p ON p.id=a.payment_transaction_id AND p.farmer_id=a.farmer_id
 JOIN transactions r ON r.id=NEW.reversal_transaction_id AND r.farmer_id=NEW.farmer_id
 WHERE a.id=NEW.allocation_id AND a.farmer_id=NEW.farmer_id AND p.status='CANCELLED'
 AND p.reversed_by_transaction_id=r.id AND r.status='POSTED' AND r.transaction_type='REVERSAL' AND r.reversal_of_transaction_id=p.id
 AND NEW.amount<=a.amount-(SELECT COALESCE(SUM(x.amount),0) FROM payment_allocation_reversals x WHERE x.farmer_id=a.farmer_id AND x.allocation_id=a.id)
)
BEGIN SELECT RAISE(ABORT,'payment allocation reversal is invalid'); END;
CREATE TRIGGER receipt_allocation_reversals_validate
BEFORE INSERT ON receipt_allocation_reversals
WHEN NOT EXISTS (
 SELECT 1 FROM receipt_allocations a JOIN transactions p ON p.id=a.receipt_transaction_id AND p.farmer_id=a.farmer_id
 JOIN transactions r ON r.id=NEW.reversal_transaction_id AND r.farmer_id=NEW.farmer_id
 WHERE a.id=NEW.allocation_id AND a.farmer_id=NEW.farmer_id AND p.status='CANCELLED'
 AND p.reversed_by_transaction_id=r.id AND r.status='POSTED' AND r.transaction_type='REVERSAL' AND r.reversal_of_transaction_id=p.id
 AND NEW.amount<=a.amount-(SELECT COALESCE(SUM(x.amount),0) FROM receipt_allocation_reversals x WHERE x.farmer_id=a.farmer_id AND x.allocation_id=a.id)
)
BEGIN SELECT RAISE(ABORT,'receipt allocation reversal is invalid'); END;
CREATE TRIGGER payment_allocation_reversals_immutable_update BEFORE UPDATE ON payment_allocation_reversals
BEGIN SELECT RAISE(ABORT,'payment allocation reversal history is immutable'); END;
CREATE TRIGGER payment_allocation_reversals_immutable_delete BEFORE DELETE ON payment_allocation_reversals
BEGIN SELECT RAISE(ABORT,'payment allocation reversal history is immutable'); END;
CREATE TRIGGER receipt_allocation_reversals_immutable_update BEFORE UPDATE ON receipt_allocation_reversals
BEGIN SELECT RAISE(ABORT,'receipt allocation reversal history is immutable'); END;
CREATE TRIGGER receipt_allocation_reversals_immutable_delete BEFORE DELETE ON receipt_allocation_reversals
BEGIN SELECT RAISE(ABORT,'receipt allocation reversal history is immutable'); END;

DROP TRIGGER transactions_validate_reversal_post;
CREATE TRIGGER transactions_validate_reversal_post
BEFORE UPDATE OF status ON transactions
WHEN NEW.status='POSTED' AND OLD.status='DRAFT' AND NEW.transaction_type='REVERSAL' AND (
 NEW.reversal_of_transaction_id IS NULL OR NOT EXISTS (
  SELECT 1 FROM transactions original WHERE original.id=NEW.reversal_of_transaction_id AND original.farmer_id=NEW.farmer_id
   AND original.status='POSTED' AND original.transaction_type!='REVERSAL'
   AND (original.transaction_type IN ('PAYMENT','RECEIPT') OR (
    NOT EXISTS(SELECT 1 FROM payment_allocations a WHERE a.farmer_id=original.farmer_id AND a.purchase_transaction_id=original.id
      AND a.amount>COALESCE((SELECT SUM(x.amount) FROM payment_allocation_reversals x WHERE x.farmer_id=a.farmer_id AND x.allocation_id=a.id),0))
    AND NOT EXISTS(SELECT 1 FROM receipt_allocations a WHERE a.farmer_id=original.farmer_id AND a.sales_transaction_id=original.id
      AND a.amount>COALESCE((SELECT SUM(x.amount) FROM receipt_allocation_reversals x WHERE x.farmer_id=a.farmer_id AND x.allocation_id=a.id),0))
   ))
 ) OR EXISTS (
  SELECT 1 FROM (SELECT account_id,SUM(CASE WHEN transaction_type='DR' THEN amount ELSE 0 END) dr,SUM(CASE WHEN transaction_type='CR' THEN amount ELSE 0 END) cr FROM transaction_entries WHERE transaction_id=NEW.reversal_of_transaction_id GROUP BY account_id) o
  LEFT JOIN (SELECT account_id,SUM(CASE WHEN transaction_type='DR' THEN amount ELSE 0 END) dr,SUM(CASE WHEN transaction_type='CR' THEN amount ELSE 0 END) cr FROM transaction_entries WHERE transaction_id=NEW.id GROUP BY account_id) r ON r.account_id=o.account_id
  WHERE o.dr!=COALESCE(r.cr,0) OR o.cr!=COALESCE(r.dr,0)
 ) OR EXISTS (SELECT 1 FROM transaction_entries r WHERE r.transaction_id=NEW.id AND NOT EXISTS(SELECT 1 FROM transaction_entries o WHERE o.transaction_id=NEW.reversal_of_transaction_id AND o.account_id=r.account_id))
)
BEGIN SELECT RAISE(ABORT,'reversal must exactly reverse an eligible posted transaction'); END;

DROP TRIGGER payment_allocations_validate_insert;
CREATE TRIGGER payment_allocations_validate_insert BEFORE INSERT ON payment_allocations
WHEN NOT EXISTS (
 SELECT 1 FROM transactions p JOIN transactions i ON i.id=NEW.purchase_transaction_id AND i.farmer_id=p.farmer_id JOIN accounts a ON a.farmer_id=p.farmer_id AND a.system_key='VENDOR_PAYABLE'
 WHERE p.id=NEW.payment_transaction_id AND p.farmer_id=NEW.farmer_id AND p.transaction_type='PAYMENT' AND p.status='POSTED' AND i.transaction_type='PURCHASE' AND i.status='POSTED' AND p.party_id=i.party_id
 AND (SELECT COALESCE(SUM(e.amount),0) FROM transaction_entries e WHERE e.transaction_id=p.id AND e.account_id=a.id AND e.transaction_type='DR') >= (SELECT COALESCE(SUM(x.amount),0) FROM payment_allocations x WHERE x.payment_transaction_id=p.id)-(SELECT COALESCE(SUM(z.amount),0) FROM payment_allocation_reversals z JOIN payment_allocations x ON x.id=z.allocation_id WHERE x.payment_transaction_id=p.id)+NEW.amount
 AND NEW.amount <= (SELECT COALESCE(SUM(e.amount),0) FROM transaction_entries e WHERE e.transaction_id=i.id AND e.account_id=a.id AND e.transaction_type='CR')-(SELECT COALESCE(SUM(x.amount),0) FROM payment_allocations x WHERE x.purchase_transaction_id=i.id)+(SELECT COALESCE(SUM(z.amount),0) FROM payment_allocation_reversals z JOIN payment_allocations x ON x.id=z.allocation_id WHERE x.purchase_transaction_id=i.id)
)
BEGIN SELECT RAISE(ABORT,'payment allocation is invalid or exceeds the invoice balance'); END;
DROP TRIGGER receipt_allocations_validate_insert;
CREATE TRIGGER receipt_allocations_validate_insert BEFORE INSERT ON receipt_allocations
WHEN NOT EXISTS (
 SELECT 1 FROM transactions r JOIN transactions i ON i.id=NEW.sales_transaction_id AND i.farmer_id=r.farmer_id JOIN accounts a ON a.farmer_id=r.farmer_id AND a.system_key='CUSTOMER_RECEIVABLE'
 WHERE r.id=NEW.receipt_transaction_id AND r.farmer_id=NEW.farmer_id AND r.transaction_type='RECEIPT' AND r.status='POSTED' AND i.transaction_type='SALES' AND i.status='POSTED' AND r.party_id=i.party_id
 AND (SELECT COALESCE(SUM(e.amount),0) FROM transaction_entries e WHERE e.transaction_id=r.id AND e.account_id=a.id AND e.transaction_type='CR') >= (SELECT COALESCE(SUM(x.amount),0) FROM receipt_allocations x WHERE x.receipt_transaction_id=r.id)-(SELECT COALESCE(SUM(z.amount),0) FROM receipt_allocation_reversals z JOIN receipt_allocations x ON x.id=z.allocation_id WHERE x.receipt_transaction_id=r.id)+NEW.amount
 AND NEW.amount <= (SELECT COALESCE(SUM(e.amount),0) FROM transaction_entries e WHERE e.transaction_id=i.id AND e.account_id=a.id AND e.transaction_type='DR')-(SELECT COALESCE(SUM(x.amount),0) FROM receipt_allocations x WHERE x.sales_transaction_id=i.id)+(SELECT COALESCE(SUM(z.amount),0) FROM receipt_allocation_reversals z JOIN receipt_allocations x ON x.id=z.allocation_id WHERE x.sales_transaction_id=i.id)
)
BEGIN SELECT RAISE(ABORT,'receipt allocation is invalid or exceeds the invoice balance'); END;
