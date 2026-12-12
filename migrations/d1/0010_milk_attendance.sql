PRAGMA foreign_keys = ON;

ALTER TABLE parties ADD COLUMN default_milk_rate_paise INTEGER NOT NULL DEFAULT 0 CHECK(default_milk_rate_paise >= 0);
ALTER TABLE employees ADD COLUMN daily_wage_rate_paise INTEGER NOT NULL DEFAULT 0 CHECK(daily_wage_rate_paise >= 0);

CREATE TABLE work_activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 100),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','INACTIVE')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(farmer_id,name COLLATE NOCASE),
  UNIQUE(farmer_id,id)
);
CREATE INDEX idx_work_activities_farmer_status ON work_activities(farmer_id,status,name);

CREATE TABLE employee_activity_rates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
  employee_id INTEGER NOT NULL,
  activity_id INTEGER NOT NULL,
  rate_paise INTEGER NOT NULL CHECK(rate_paise > 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(farmer_id,employee_id,activity_id),
  FOREIGN KEY(farmer_id,employee_id) REFERENCES employees(farmer_id,id) ON DELETE CASCADE,
  FOREIGN KEY(farmer_id,activity_id) REFERENCES work_activities(farmer_id,id) ON DELETE RESTRICT
);

CREATE TABLE attendance_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
  employee_id INTEGER NOT NULL,
  attendance_date TEXT NOT NULL CHECK(attendance_date GLOB '????-??-??'),
  attendance_status TEXT NOT NULL CHECK(attendance_status IN ('PRESENT','HALF_DAY','ABSENT')),
  activity_id INTEGER,
  crop_department_id INTEGER,
  wage_rate_paise INTEGER NOT NULL DEFAULT 0 CHECK(wage_rate_paise >= 0),
  wage_method TEXT NOT NULL CHECK(wage_method IN ('PERSON','WORK','NONE')),
  wage_amount_paise INTEGER NOT NULL DEFAULT 0 CHECK(wage_amount_paise >= 0),
  notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 500),
  created_by_employee_id INTEGER NOT NULL,
  created_by_employee_name TEXT NOT NULL CHECK(length(trim(created_by_employee_name)) BETWEEN 1 AND 120),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_by_employee_id INTEGER NOT NULL,
  updated_by_employee_name TEXT NOT NULL CHECK(length(trim(updated_by_employee_name)) BETWEEN 1 AND 120),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(farmer_id,employee_id,attendance_date),
  UNIQUE(farmer_id,id),
  FOREIGN KEY(farmer_id,employee_id) REFERENCES employees(farmer_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(farmer_id,activity_id) REFERENCES work_activities(farmer_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(farmer_id,crop_department_id) REFERENCES crops_departments(farmer_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(farmer_id,created_by_employee_id) REFERENCES employees(farmer_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(farmer_id,updated_by_employee_id) REFERENCES employees(farmer_id,id) ON DELETE RESTRICT
);
CREATE INDEX idx_attendance_farmer_date ON attendance_records(farmer_id,attendance_date,employee_id);
CREATE INDEX idx_attendance_farmer_crop ON attendance_records(farmer_id,crop_department_id,attendance_date);

CREATE TABLE attendance_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE RESTRICT,
  attendance_id INTEGER NOT NULL,
  employee_id INTEGER NOT NULL,
  attendance_date TEXT NOT NULL,
  old_status TEXT NOT NULL,
  new_status TEXT NOT NULL,
  old_activity_id INTEGER,
  new_activity_id INTEGER,
  old_crop_department_id INTEGER,
  new_crop_department_id INTEGER,
  old_rate_paise INTEGER NOT NULL,
  new_rate_paise INTEGER NOT NULL,
  old_amount_paise INTEGER NOT NULL,
  new_amount_paise INTEGER NOT NULL,
  changed_by_employee_id INTEGER NOT NULL,
  changed_by_employee_name TEXT NOT NULL,
  changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(farmer_id,attendance_id) REFERENCES attendance_records(farmer_id,id) ON DELETE RESTRICT
);
CREATE INDEX idx_attendance_audit_record ON attendance_audit(farmer_id,attendance_id,changed_at);

CREATE TABLE milk_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
  party_id INTEGER NOT NULL,
  delivery_date TEXT NOT NULL CHECK(delivery_date GLOB '????-??-??'),
  morning_milli_litres INTEGER NOT NULL DEFAULT 0 CHECK(morning_milli_litres >= 0),
  evening_milli_litres INTEGER NOT NULL DEFAULT 0 CHECK(evening_milli_litres >= 0),
  rate_paise_per_litre INTEGER NOT NULL CHECK(rate_paise_per_litre >= 0),
  value_paise INTEGER NOT NULL CHECK(value_paise >= 0),
  notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 500),
  created_by_employee_id INTEGER NOT NULL,
  created_by_employee_name TEXT NOT NULL CHECK(length(trim(created_by_employee_name)) BETWEEN 1 AND 120),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_by_employee_id INTEGER NOT NULL,
  updated_by_employee_name TEXT NOT NULL CHECK(length(trim(updated_by_employee_name)) BETWEEN 1 AND 120),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(farmer_id,party_id,delivery_date),
  UNIQUE(farmer_id,id),
  FOREIGN KEY(farmer_id,party_id) REFERENCES parties(farmer_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(farmer_id,created_by_employee_id) REFERENCES employees(farmer_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(farmer_id,updated_by_employee_id) REFERENCES employees(farmer_id,id) ON DELETE RESTRICT
);
CREATE INDEX idx_milk_deliveries_farmer_date ON milk_deliveries(farmer_id,delivery_date,party_id);
CREATE INDEX idx_milk_deliveries_farmer_party ON milk_deliveries(farmer_id,party_id,delivery_date);

CREATE TABLE milk_delivery_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE RESTRICT,
  delivery_id INTEGER NOT NULL,
  party_id INTEGER NOT NULL,
  delivery_date TEXT NOT NULL,
  old_morning_milli_litres INTEGER NOT NULL,
  new_morning_milli_litres INTEGER NOT NULL,
  old_evening_milli_litres INTEGER NOT NULL,
  new_evening_milli_litres INTEGER NOT NULL,
  old_rate_paise_per_litre INTEGER NOT NULL,
  new_rate_paise_per_litre INTEGER NOT NULL,
  old_value_paise INTEGER NOT NULL,
  new_value_paise INTEGER NOT NULL,
  changed_by_employee_id INTEGER NOT NULL,
  changed_by_employee_name TEXT NOT NULL,
  changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(farmer_id,delivery_id) REFERENCES milk_deliveries(farmer_id,id) ON DELETE RESTRICT
);
CREATE INDEX idx_milk_delivery_audit_record ON milk_delivery_audit(farmer_id,delivery_id,changed_at);

CREATE TABLE milk_delivery_invoice_links (
  farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE RESTRICT,
  delivery_id INTEGER NOT NULL,
  transaction_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(farmer_id,delivery_id),
  FOREIGN KEY(farmer_id,delivery_id) REFERENCES milk_deliveries(farmer_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(farmer_id,transaction_id) REFERENCES transactions(farmer_id,id) ON DELETE RESTRICT
);
CREATE INDEX idx_milk_invoice_links_transaction ON milk_delivery_invoice_links(farmer_id,transaction_id);

CREATE TRIGGER milk_delivery_party_guard_insert
BEFORE INSERT ON milk_deliveries
WHEN NOT EXISTS (SELECT 1 FROM parties p WHERE p.id=NEW.party_id AND p.farmer_id=NEW.farmer_id AND p.status='ACTIVE' AND p.party_type IN ('CUSTOMER','BOTH'))
BEGIN SELECT RAISE(ABORT,'milk customer is invalid'); END;
CREATE TRIGGER milk_delivery_party_guard_update
BEFORE UPDATE OF farmer_id,party_id,delivery_date ON milk_deliveries
WHEN NOT EXISTS (SELECT 1 FROM parties p WHERE p.id=NEW.party_id AND p.farmer_id=NEW.farmer_id AND p.status='ACTIVE' AND p.party_type IN ('CUSTOMER','BOTH'))
BEGIN SELECT RAISE(ABORT,'milk customer is invalid'); END;
CREATE TRIGGER milk_delivery_billed_immutable
BEFORE UPDATE ON milk_deliveries
WHEN EXISTS (SELECT 1 FROM milk_delivery_invoice_links l WHERE l.farmer_id=OLD.farmer_id AND l.delivery_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'billed milk delivery cannot be edited'); END;
CREATE TRIGGER milk_invoice_link_guard
BEFORE INSERT ON milk_delivery_invoice_links
WHEN NOT EXISTS (
  SELECT 1 FROM milk_deliveries d JOIN transactions t ON t.id=NEW.transaction_id AND t.farmer_id=NEW.farmer_id
  WHERE d.id=NEW.delivery_id AND d.farmer_id=NEW.farmer_id AND t.transaction_type='SALES' AND t.status='POSTED'
    AND t.party_id=d.party_id AND t.crop_department_id IS NULL
)
BEGIN SELECT RAISE(ABORT,'milk delivery invoice link is invalid'); END;

CREATE TABLE work_activity_seeds (
  farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
  activity_name TEXT NOT NULL,
  PRIMARY KEY(farmer_id,activity_name)
);
INSERT INTO work_activity_seeds(farmer_id,activity_name)
SELECT f.id,n.name FROM farmers f JOIN (SELECT 'खरपतवार निकालना' AS name UNION ALL SELECT 'कटाई' UNION ALL SELECT 'बुवाई' UNION ALL SELECT 'सिंचाई' UNION ALL SELECT 'अन्य काम') n;
INSERT INTO work_activities(farmer_id,name)
SELECT farmer_id,activity_name FROM work_activity_seeds;
DROP TABLE work_activity_seeds;

PRAGMA foreign_keys = ON;
