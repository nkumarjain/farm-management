PRAGMA foreign_keys = ON;
CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_farmer_id_id ON accounts(farmer_id,id);

INSERT INTO accounts(farmer_id,account_code,name,account_type,system_key,is_system)
SELECT f.id,'2010','Employee Wages Payable','LIABILITY','EMPLOYEE_WAGE_PAYABLE',1
FROM farmers f WHERE NOT EXISTS(SELECT 1 FROM accounts a WHERE a.farmer_id=f.id AND a.system_key='EMPLOYEE_WAGE_PAYABLE');
INSERT INTO accounts(farmer_id,account_code,name,account_type,system_key,is_system)
SELECT f.id,'1210','Employee Advances','ASSET','EMPLOYEE_ADVANCES',1
FROM farmers f WHERE NOT EXISTS(SELECT 1 FROM accounts a WHERE a.farmer_id=f.id AND a.system_key='EMPLOYEE_ADVANCES');

CREATE TRIGGER farmers_create_employee_wage_accounts
AFTER INSERT ON farmers
BEGIN
  INSERT INTO accounts(farmer_id,account_code,name,account_type,system_key,is_system)
  VALUES(NEW.id,'2010','Employee Wages Payable','LIABILITY','EMPLOYEE_WAGE_PAYABLE',1),
        (NEW.id,'1210','Employee Advances','ASSET','EMPLOYEE_ADVANCES',1);
END;

CREATE TABLE employee_wage_sheets (
  transaction_id TEXT PRIMARY KEY,
  farmer_id INTEGER NOT NULL,
  employee_id INTEGER NOT NULL,
  period_start TEXT NOT NULL CHECK(period_start GLOB '????-??-??'),
  period_end TEXT NOT NULL CHECK(period_end GLOB '????-??-??' AND period_end>=period_start),
  earned_paise INTEGER NOT NULL CHECK(earned_paise>0),
  advance_applied_paise INTEGER NOT NULL DEFAULT 0 CHECK(advance_applied_paise>=0 AND advance_applied_paise<=earned_paise),
  payable_paise INTEGER NOT NULL CHECK(payable_paise=earned_paise-advance_applied_paise),
  created_by_employee_id INTEGER NOT NULL,
  created_by_employee_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(farmer_id,employee_id,period_start,period_end),
  UNIQUE(farmer_id,transaction_id),
  FOREIGN KEY(farmer_id,transaction_id) REFERENCES transactions(farmer_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(farmer_id,employee_id) REFERENCES employees(farmer_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(farmer_id,created_by_employee_id) REFERENCES employees(farmer_id,id) ON DELETE RESTRICT
);
CREATE INDEX idx_employee_wage_sheets_period ON employee_wage_sheets(farmer_id,period_start,period_end,employee_id);

CREATE TABLE attendance_wage_links (
  farmer_id INTEGER NOT NULL,
  attendance_id INTEGER NOT NULL,
  wage_sheet_transaction_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(farmer_id,attendance_id),
  FOREIGN KEY(farmer_id,attendance_id) REFERENCES attendance_records(farmer_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(farmer_id,wage_sheet_transaction_id) REFERENCES employee_wage_sheets(farmer_id,transaction_id) ON DELETE RESTRICT
);
CREATE INDEX idx_attendance_wage_sheet ON attendance_wage_links(farmer_id,wage_sheet_transaction_id);

CREATE TABLE employee_wage_payments (
  transaction_id TEXT PRIMARY KEY,
  farmer_id INTEGER NOT NULL,
  employee_id INTEGER NOT NULL,
  amount_paise INTEGER NOT NULL CHECK(amount_paise>0),
  cash_account_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(farmer_id,transaction_id),
  FOREIGN KEY(farmer_id,transaction_id) REFERENCES transactions(farmer_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(farmer_id,employee_id) REFERENCES employees(farmer_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(farmer_id,cash_account_id) REFERENCES accounts(farmer_id,id) ON DELETE RESTRICT
);
CREATE INDEX idx_employee_wage_payments_employee ON employee_wage_payments(farmer_id,employee_id,created_at);

CREATE TABLE employee_wage_allocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id INTEGER NOT NULL,
  employee_id INTEGER NOT NULL,
  payment_transaction_id TEXT NOT NULL,
  wage_sheet_transaction_id TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK(amount_paise>0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(farmer_id,payment_transaction_id,wage_sheet_transaction_id),
  FOREIGN KEY(farmer_id,employee_id) REFERENCES employees(farmer_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(farmer_id,payment_transaction_id) REFERENCES employee_wage_payments(farmer_id,transaction_id) ON DELETE RESTRICT,
  FOREIGN KEY(farmer_id,wage_sheet_transaction_id) REFERENCES employee_wage_sheets(farmer_id,transaction_id) ON DELETE RESTRICT
);
CREATE INDEX idx_employee_wage_allocations_sheet ON employee_wage_allocations(farmer_id,wage_sheet_transaction_id);

CREATE TABLE employee_wage_advances (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id INTEGER NOT NULL,
  employee_id INTEGER NOT NULL,
  payment_transaction_id TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK(amount_paise>0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(farmer_id,payment_transaction_id),
  FOREIGN KEY(farmer_id,employee_id) REFERENCES employees(farmer_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(farmer_id,payment_transaction_id) REFERENCES employee_wage_payments(farmer_id,transaction_id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX idx_employee_wage_advances_farmer_id_id ON employee_wage_advances(farmer_id,id);
CREATE INDEX idx_employee_wage_advances_employee ON employee_wage_advances(farmer_id,employee_id,id);

CREATE TABLE employee_wage_advance_uses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id INTEGER NOT NULL,
  employee_id INTEGER NOT NULL,
  advance_id INTEGER NOT NULL,
  wage_sheet_transaction_id TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK(amount_paise>0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(farmer_id,advance_id,wage_sheet_transaction_id),
  FOREIGN KEY(farmer_id,employee_id) REFERENCES employees(farmer_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(farmer_id,advance_id) REFERENCES employee_wage_advances(farmer_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(farmer_id,wage_sheet_transaction_id) REFERENCES employee_wage_sheets(farmer_id,transaction_id) ON DELETE RESTRICT
);
CREATE INDEX idx_employee_wage_advance_uses_sheet ON employee_wage_advance_uses(farmer_id,wage_sheet_transaction_id);

CREATE TRIGGER attendance_link_blocks_edit
BEFORE UPDATE ON attendance_records
WHEN EXISTS(SELECT 1 FROM attendance_wage_links l WHERE l.farmer_id=OLD.farmer_id AND l.attendance_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'attendance is included in a posted wage sheet'); END;

CREATE TRIGGER employee_wage_sheet_guard
BEFORE INSERT ON employee_wage_sheets
WHEN NOT EXISTS(SELECT 1 FROM transactions t WHERE t.id=NEW.transaction_id AND t.farmer_id=NEW.farmer_id AND t.transaction_type='JOURNAL' AND t.status='POSTED')
BEGIN SELECT RAISE(ABORT,'wage sheet must reference a posted journal'); END;

CREATE TRIGGER employee_wage_payment_guard
BEFORE INSERT ON employee_wage_payments
WHEN NOT EXISTS(SELECT 1 FROM transactions t WHERE t.id=NEW.transaction_id AND t.farmer_id=NEW.farmer_id AND t.transaction_type='PAYMENT' AND t.status='POSTED')
BEGIN SELECT RAISE(ABORT,'wage payment must reference a posted payment'); END;

CREATE TRIGGER employee_wage_allocation_guard
BEFORE INSERT ON employee_wage_allocations
WHEN NOT EXISTS(
 SELECT 1 FROM employee_wage_payments p JOIN employee_wage_sheets s ON s.transaction_id=NEW.wage_sheet_transaction_id AND s.farmer_id=NEW.farmer_id
 JOIN accounts a ON a.farmer_id=NEW.farmer_id AND a.system_key='EMPLOYEE_WAGE_PAYABLE'
 WHERE p.transaction_id=NEW.payment_transaction_id AND p.farmer_id=NEW.farmer_id AND p.employee_id=NEW.employee_id AND s.employee_id=NEW.employee_id
 AND NEW.amount_paise<=s.payable_paise-COALESCE((SELECT SUM(x.amount_paise) FROM employee_wage_allocations x WHERE x.farmer_id=NEW.farmer_id AND x.wage_sheet_transaction_id=NEW.wage_sheet_transaction_id),0)
 AND NEW.amount_paise<=(SELECT COALESCE(SUM(e.amount),0) FROM transaction_entries e WHERE e.transaction_id=p.transaction_id AND e.account_id=a.id AND e.transaction_type='DR')-COALESCE((SELECT SUM(x.amount_paise) FROM employee_wage_allocations x WHERE x.farmer_id=NEW.farmer_id AND x.payment_transaction_id=NEW.payment_transaction_id),0)
)
BEGIN SELECT RAISE(ABORT,'employee wage allocation exceeds the remaining balance'); END;

CREATE TRIGGER employee_wage_advance_use_guard
BEFORE INSERT ON employee_wage_advance_uses
WHEN NOT EXISTS(
 SELECT 1 FROM employee_wage_advances a JOIN employee_wage_sheets s ON s.transaction_id=NEW.wage_sheet_transaction_id AND s.farmer_id=NEW.farmer_id
 WHERE a.id=NEW.advance_id AND a.farmer_id=NEW.farmer_id AND a.employee_id=NEW.employee_id AND s.employee_id=NEW.employee_id
 AND NEW.amount_paise<=a.amount_paise-COALESCE((SELECT SUM(x.amount_paise) FROM employee_wage_advance_uses x WHERE x.farmer_id=NEW.farmer_id AND x.advance_id=NEW.advance_id),0)
 AND NEW.amount_paise<=s.earned_paise-COALESCE((SELECT SUM(x.amount_paise) FROM employee_wage_advance_uses x WHERE x.farmer_id=NEW.farmer_id AND x.wage_sheet_transaction_id=NEW.wage_sheet_transaction_id),0)
)
BEGIN SELECT RAISE(ABORT,'employee advance exceeds the remaining balance'); END;

PRAGMA foreign_keys = ON;
