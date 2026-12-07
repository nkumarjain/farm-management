PRAGMA foreign_keys = ON;

CREATE TABLE employees (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
  employee_code TEXT NOT NULL,
  name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 2 AND 120),
  mobile TEXT NOT NULL DEFAULT '' CHECK(length(mobile) <= 30),
  login_email TEXT,
  password_salt TEXT,
  password_hash TEXT,
  role TEXT NOT NULL CHECK(role IN ('OWNER_ADMIN','MANAGER','DATA_ENTRY_OPERATOR','VIEWER')),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','INACTIVE')),
  joined_on TEXT NOT NULL CHECK(joined_on GLOB '????-??-??'),
  is_owner INTEGER NOT NULL DEFAULT 0 CHECK(is_owner IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(farmer_id,employee_code),
  UNIQUE(farmer_id,id),
  CHECK((login_email IS NULL AND password_salt IS NULL AND password_hash IS NULL) OR (login_email IS NOT NULL AND password_salt IS NOT NULL AND password_hash IS NOT NULL))
);
CREATE UNIQUE INDEX idx_employees_one_owner ON employees(farmer_id) WHERE is_owner=1;
CREATE UNIQUE INDEX idx_employees_login_email ON employees(login_email COLLATE NOCASE) WHERE login_email IS NOT NULL;
CREATE INDEX idx_employees_farmer_status ON employees(farmer_id,status,role);

CREATE TABLE employee_permissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
  employee_id INTEGER NOT NULL,
  module TEXT NOT NULL CHECK(module IN ('PURCHASE','SALES','PAYMENT','RECEIPT','PARTIES','EMPLOYEES','REPORTS','ACCOUNTS','CROPS','SETTINGS')),
  can_view INTEGER NOT NULL DEFAULT 0 CHECK(can_view IN (0,1)),
  can_create INTEGER NOT NULL DEFAULT 0 CHECK(can_create IN (0,1)),
  can_edit INTEGER NOT NULL DEFAULT 0 CHECK(can_edit IN (0,1)),
  can_approve INTEGER NOT NULL DEFAULT 0 CHECK(can_approve IN (0,1)),
  can_delete INTEGER NOT NULL DEFAULT 0 CHECK(can_delete IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(farmer_id,employee_id,module),
  FOREIGN KEY(farmer_id,employee_id) REFERENCES employees(farmer_id,id) ON DELETE CASCADE
);
CREATE INDEX idx_employee_permissions_lookup ON employee_permissions(farmer_id,employee_id,module);

CREATE TRIGGER employees_create_default_permissions
AFTER INSERT ON employees
BEGIN
  INSERT INTO employee_permissions(farmer_id,employee_id,module,can_view,can_create,can_edit,can_approve,can_delete)
  VALUES
    (NEW.farmer_id,NEW.id,'PURCHASE',1,CASE WHEN NEW.role IN ('OWNER_ADMIN','MANAGER','DATA_ENTRY_OPERATOR') THEN 1 ELSE 0 END,CASE WHEN NEW.role IN ('OWNER_ADMIN','MANAGER') THEN 1 ELSE 0 END,CASE WHEN NEW.role IN ('OWNER_ADMIN','MANAGER') THEN 1 ELSE 0 END,CASE WHEN NEW.role='OWNER_ADMIN' THEN 1 ELSE 0 END),
    (NEW.farmer_id,NEW.id,'SALES',1,CASE WHEN NEW.role IN ('OWNER_ADMIN','MANAGER','DATA_ENTRY_OPERATOR') THEN 1 ELSE 0 END,CASE WHEN NEW.role IN ('OWNER_ADMIN','MANAGER') THEN 1 ELSE 0 END,CASE WHEN NEW.role IN ('OWNER_ADMIN','MANAGER') THEN 1 ELSE 0 END,CASE WHEN NEW.role='OWNER_ADMIN' THEN 1 ELSE 0 END),
    (NEW.farmer_id,NEW.id,'PAYMENT',1,CASE WHEN NEW.role IN ('OWNER_ADMIN','MANAGER','DATA_ENTRY_OPERATOR') THEN 1 ELSE 0 END,CASE WHEN NEW.role IN ('OWNER_ADMIN','MANAGER') THEN 1 ELSE 0 END,CASE WHEN NEW.role IN ('OWNER_ADMIN','MANAGER') THEN 1 ELSE 0 END,CASE WHEN NEW.role='OWNER_ADMIN' THEN 1 ELSE 0 END),
    (NEW.farmer_id,NEW.id,'RECEIPT',1,CASE WHEN NEW.role IN ('OWNER_ADMIN','MANAGER','DATA_ENTRY_OPERATOR') THEN 1 ELSE 0 END,CASE WHEN NEW.role IN ('OWNER_ADMIN','MANAGER') THEN 1 ELSE 0 END,CASE WHEN NEW.role IN ('OWNER_ADMIN','MANAGER') THEN 1 ELSE 0 END,CASE WHEN NEW.role='OWNER_ADMIN' THEN 1 ELSE 0 END),
    (NEW.farmer_id,NEW.id,'PARTIES',1,CASE WHEN NEW.role IN ('OWNER_ADMIN','MANAGER') THEN 1 ELSE 0 END,CASE WHEN NEW.role IN ('OWNER_ADMIN','MANAGER') THEN 1 ELSE 0 END,CASE WHEN NEW.role IN ('OWNER_ADMIN','MANAGER') THEN 1 ELSE 0 END,CASE WHEN NEW.role='OWNER_ADMIN' THEN 1 ELSE 0 END),
    (NEW.farmer_id,NEW.id,'EMPLOYEES',CASE WHEN NEW.role='OWNER_ADMIN' THEN 1 ELSE 0 END,CASE WHEN NEW.role='OWNER_ADMIN' THEN 1 ELSE 0 END,CASE WHEN NEW.role='OWNER_ADMIN' THEN 1 ELSE 0 END,CASE WHEN NEW.role='OWNER_ADMIN' THEN 1 ELSE 0 END,CASE WHEN NEW.role='OWNER_ADMIN' THEN 1 ELSE 0 END),
    (NEW.farmer_id,NEW.id,'REPORTS',1,0,0,0,0),
    (NEW.farmer_id,NEW.id,'ACCOUNTS',1,CASE WHEN NEW.role IN ('OWNER_ADMIN','MANAGER') THEN 1 ELSE 0 END,CASE WHEN NEW.role IN ('OWNER_ADMIN','MANAGER') THEN 1 ELSE 0 END,CASE WHEN NEW.role IN ('OWNER_ADMIN','MANAGER') THEN 1 ELSE 0 END,CASE WHEN NEW.role='OWNER_ADMIN' THEN 1 ELSE 0 END),
    (NEW.farmer_id,NEW.id,'CROPS',1,CASE WHEN NEW.role IN ('OWNER_ADMIN','MANAGER') THEN 1 ELSE 0 END,CASE WHEN NEW.role IN ('OWNER_ADMIN','MANAGER') THEN 1 ELSE 0 END,CASE WHEN NEW.role IN ('OWNER_ADMIN','MANAGER') THEN 1 ELSE 0 END,CASE WHEN NEW.role='OWNER_ADMIN' THEN 1 ELSE 0 END),
    (NEW.farmer_id,NEW.id,'SETTINGS',CASE WHEN NEW.role='OWNER_ADMIN' THEN 1 ELSE 0 END,CASE WHEN NEW.role='OWNER_ADMIN' THEN 1 ELSE 0 END,CASE WHEN NEW.role='OWNER_ADMIN' THEN 1 ELSE 0 END,CASE WHEN NEW.role='OWNER_ADMIN' THEN 1 ELSE 0 END,CASE WHEN NEW.role='OWNER_ADMIN' THEN 1 ELSE 0 END);
END;

INSERT INTO employees(farmer_id,employee_code,name,role,status,joined_on,is_owner)
SELECT id,'OWNER',name,'OWNER_ADMIN','ACTIVE',date(created_at),1 FROM farmers;

ALTER TABLE sessions ADD COLUMN employee_id INTEGER REFERENCES employees(id);
UPDATE sessions SET employee_id=(SELECT e.id FROM employees e WHERE e.farmer_id=sessions.farmer_id AND e.is_owner=1);
CREATE INDEX idx_sessions_employee ON sessions(employee_id);

CREATE TRIGGER farmers_create_owner_employee
AFTER INSERT ON farmers
BEGIN
  INSERT INTO employees(farmer_id,employee_code,name,role,status,joined_on,is_owner)
  VALUES(NEW.id,'OWNER',NEW.name,'OWNER_ADMIN','ACTIVE',date(NEW.created_at),1);
END;
