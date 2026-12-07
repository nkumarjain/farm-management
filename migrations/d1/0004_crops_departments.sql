PRAGMA foreign_keys = ON;

CREATE TABLE crops_departments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
  kind TEXT NOT NULL CHECK(kind IN ('CROP','DEPARTMENT')),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','INACTIVE')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(farmer_id,code),
  UNIQUE(farmer_id,name)
);
CREATE INDEX idx_crops_farmer_kind_status ON crops_departments(farmer_id,kind,status);
CREATE UNIQUE INDEX idx_crops_farmer_name_unique ON crops_departments(farmer_id,name COLLATE NOCASE);

INSERT INTO crops_departments (farmer_id,code,name,kind)
SELECT id,'GENERAL','सामान्य खेती का खर्च','DEPARTMENT' FROM farmers;

CREATE TRIGGER farmers_create_general_department
AFTER INSERT ON farmers
BEGIN
  INSERT INTO crops_departments (farmer_id,code,name,kind)
  VALUES (NEW.id,'GENERAL','सामान्य खेती का खर्च','DEPARTMENT');
END;
