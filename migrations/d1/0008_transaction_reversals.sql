PRAGMA foreign_keys = ON;

-- Add explicit links without rewriting or deleting historical transactions.
ALTER TABLE transactions ADD COLUMN reversal_of_transaction_id TEXT REFERENCES transactions(id) ON DELETE RESTRICT;
ALTER TABLE transactions ADD COLUMN reversed_by_transaction_id TEXT REFERENCES transactions(id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX idx_transactions_reversal_of ON transactions(farmer_id,reversal_of_transaction_id) WHERE reversal_of_transaction_id IS NOT NULL;
CREATE UNIQUE INDEX idx_transactions_reversed_by ON transactions(farmer_id,reversed_by_transaction_id) WHERE reversed_by_transaction_id IS NOT NULL;

-- A reversal must remain linkable even when its original party or crop was later made inactive.
DROP TRIGGER transactions_validate_party_insert;
CREATE TRIGGER transactions_validate_party_insert
BEFORE INSERT ON transactions
WHEN NEW.party_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM parties p WHERE p.id=NEW.party_id AND p.farmer_id=NEW.farmer_id AND (
    (NEW.transaction_type='REVERSAL' AND EXISTS (SELECT 1 FROM transactions original WHERE original.id=NEW.reversal_of_transaction_id AND original.farmer_id=NEW.farmer_id AND original.party_id=NEW.party_id AND original.party_type=NEW.party_type))
    OR (NEW.transaction_type!='REVERSAL' AND p.status='ACTIVE' AND ((NEW.party_type='VENDOR' AND p.party_type IN ('VENDOR','BOTH')) OR (NEW.party_type='CUSTOMER' AND p.party_type IN ('CUSTOMER','BOTH')) OR NEW.party_type='OTHER'))
  )
)
BEGIN SELECT RAISE(ABORT,'party does not belong to farmer or has incompatible type'); END;

DROP TRIGGER transactions_validate_crop_insert;
CREATE TRIGGER transactions_validate_crop_insert
BEFORE INSERT ON transactions
WHEN NEW.crop_department_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM crops_departments c WHERE c.id=NEW.crop_department_id AND c.farmer_id=NEW.farmer_id AND (
    (NEW.transaction_type='REVERSAL' AND EXISTS (SELECT 1 FROM transactions original WHERE original.id=NEW.reversal_of_transaction_id AND original.farmer_id=NEW.farmer_id AND original.crop_department_id=NEW.crop_department_id))
    OR (NEW.transaction_type!='REVERSAL' AND c.status='ACTIVE')
  )
)
BEGIN SELECT RAISE(ABORT,'crop or department does not belong to farmer or is inactive'); END;

CREATE TRIGGER transactions_validate_reversal_post
BEFORE UPDATE OF status ON transactions
WHEN NEW.status='POSTED' AND OLD.status='DRAFT' AND NEW.transaction_type='REVERSAL' AND (
  NEW.reversal_of_transaction_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM transactions original
    WHERE original.id=NEW.reversal_of_transaction_id AND original.farmer_id=NEW.farmer_id
      AND original.status='POSTED' AND original.transaction_type!='REVERSAL'
      AND NOT EXISTS (
        SELECT 1 FROM (SELECT purchase_transaction_id AS invoice_id FROM payment_allocations WHERE farmer_id=original.farmer_id
          UNION ALL SELECT sales_transaction_id FROM receipt_allocations WHERE farmer_id=original.farmer_id) allocated
        WHERE allocated.invoice_id=original.id
      )
      AND NOT EXISTS (SELECT 1 FROM payment_allocations WHERE farmer_id=original.farmer_id AND payment_transaction_id=original.id)
      AND NOT EXISTS (SELECT 1 FROM receipt_allocations WHERE farmer_id=original.farmer_id AND receipt_transaction_id=original.id)
  ) OR EXISTS (
    SELECT 1 FROM (
      SELECT account_id,SUM(CASE WHEN transaction_type='DR' THEN amount ELSE 0 END) AS dr,SUM(CASE WHEN transaction_type='CR' THEN amount ELSE 0 END) AS cr
      FROM transaction_entries WHERE transaction_id=NEW.reversal_of_transaction_id GROUP BY account_id
    ) old_entries LEFT JOIN (
      SELECT account_id,SUM(CASE WHEN transaction_type='DR' THEN amount ELSE 0 END) AS dr,SUM(CASE WHEN transaction_type='CR' THEN amount ELSE 0 END) AS cr
      FROM transaction_entries WHERE transaction_id=NEW.id GROUP BY account_id
    ) reverse_entries ON reverse_entries.account_id=old_entries.account_id
    WHERE old_entries.dr!=COALESCE(reverse_entries.cr,0) OR old_entries.cr!=COALESCE(reverse_entries.dr,0)
  ) OR EXISTS (
    SELECT 1 FROM (
      SELECT account_id FROM transaction_entries WHERE transaction_id=NEW.id GROUP BY account_id
    ) reverse_entries LEFT JOIN (
      SELECT account_id FROM transaction_entries WHERE transaction_id=NEW.reversal_of_transaction_id GROUP BY account_id
    ) old_entries ON old_entries.account_id=reverse_entries.account_id
    WHERE old_entries.account_id IS NULL
  )
)
BEGIN SELECT RAISE(ABORT,'reversal must exactly reverse an eligible posted transaction'); END;

CREATE TRIGGER transactions_validate_cancellation
BEFORE UPDATE OF status ON transactions
WHEN NEW.status='CANCELLED' AND OLD.status='POSTED' AND (
  NEW.reversed_by_transaction_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM transactions reversal WHERE reversal.id=NEW.reversed_by_transaction_id
      AND reversal.farmer_id=OLD.farmer_id AND reversal.transaction_type='REVERSAL'
      AND reversal.reversal_of_transaction_id=OLD.id AND reversal.status='POSTED'
  )
)
BEGIN SELECT RAISE(ABORT,'posted transaction must have a linked posted reversal before cancellation'); END;

CREATE TRIGGER transactions_preserve_reversal_link
BEFORE UPDATE OF reversal_of_transaction_id,reversed_by_transaction_id ON transactions
WHEN (OLD.reversal_of_transaction_id IS NOT NULL AND NEW.reversal_of_transaction_id IS NOT OLD.reversal_of_transaction_id)
  OR (OLD.reversed_by_transaction_id IS NOT NULL AND NEW.reversed_by_transaction_id IS NOT OLD.reversed_by_transaction_id)
BEGIN SELECT RAISE(ABORT,'reversal links are immutable'); END;
