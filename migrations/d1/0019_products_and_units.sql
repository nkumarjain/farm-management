PRAGMA foreign_keys = ON;

CREATE TABLE farm_units (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
  unit_code TEXT NOT NULL,
  name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 60),
  symbol TEXT NOT NULL CHECK(length(trim(symbol)) BETWEEN 1 AND 16),
  unit_kind TEXT NOT NULL CHECK(unit_kind IN ('MASS','VOLUME','COUNT','PACKAGE','CUSTOM')),
  conversion_numerator INTEGER NOT NULL DEFAULT 1 CHECK(conversion_numerator > 0),
  conversion_denominator INTEGER NOT NULL DEFAULT 1 CHECK(conversion_denominator > 0),
  is_standard INTEGER NOT NULL DEFAULT 0 CHECK(is_standard IN (0,1)),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','INACTIVE')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(farmer_id,unit_code),
  UNIQUE(farmer_id,id),
  UNIQUE(farmer_id,name COLLATE NOCASE)
);
CREATE INDEX idx_farm_units_farmer_status ON farm_units(farmer_id,status,name COLLATE NOCASE);

CREATE TABLE farm_products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
  product_code TEXT NOT NULL,
  name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
  category TEXT NOT NULL CHECK(category IN ('MILK','VEGETABLE','FRUIT','GRAIN','FLOWER','OTHER')),
  default_unit_id INTEGER NOT NULL,
  default_purchase_rate_paise INTEGER NOT NULL DEFAULT 0 CHECK(default_purchase_rate_paise >= 0),
  default_selling_rate_paise INTEGER NOT NULL DEFAULT 0 CHECK(default_selling_rate_paise >= 0),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','INACTIVE')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(farmer_id,product_code),
  UNIQUE(farmer_id,id),
  UNIQUE(farmer_id,name COLLATE NOCASE),
  FOREIGN KEY(farmer_id,default_unit_id) REFERENCES farm_units(farmer_id,id) ON DELETE RESTRICT
);
CREATE INDEX idx_farm_products_farmer_category_status ON farm_products(farmer_id,category,status,name COLLATE NOCASE);

WITH standard_units(code,name,symbol,kind,numerator,denominator) AS (VALUES
  ('GRAM','ग्राम','g','MASS',1,1),
  ('KG','किलो','kg','MASS',1000,1),
  ('QUINTAL','क्विंटल','q','MASS',100000,1),
  ('TONNE','टन','t','MASS',1000000,1),
  ('PIECE','नग','पीस','COUNT',1,1),
  ('DOZEN','दर्जन','दर्जन','COUNT',12,1),
  ('LITRE','लीटर','L','VOLUME',1000,1),
  ('BAG','बोरी','बोरी','PACKAGE',1,1),
  ('CRATE','क्रेट','क्रेट','PACKAGE',1,1),
  ('BUNDLE','गट्ठर','गट्ठर','PACKAGE',1,1),
  ('CUSTOM-UNIT','अन्य इकाई','इकाई','CUSTOM',1,1)
)
INSERT INTO farm_units(farmer_id,unit_code,name,symbol,unit_kind,conversion_numerator,conversion_denominator,is_standard)
SELECT f.id,u.code,u.name,u.symbol,u.kind,u.numerator,u.denominator,1 FROM farmers f CROSS JOIN standard_units u;

CREATE TRIGGER farmers_create_standard_units
AFTER INSERT ON farmers
BEGIN
  INSERT INTO farm_units(farmer_id,unit_code,name,symbol,unit_kind,conversion_numerator,conversion_denominator,is_standard)
  VALUES
    (NEW.id,'GRAM','ग्राम','g','MASS',1,1,1),
    (NEW.id,'KG','किलो','kg','MASS',1000,1,1),
    (NEW.id,'QUINTAL','क्विंटल','q','MASS',100000,1,1),
    (NEW.id,'TONNE','टन','t','MASS',1000000,1,1),
    (NEW.id,'PIECE','नग','पीस','COUNT',1,1,1),
    (NEW.id,'DOZEN','दर्जन','दर्जन','COUNT',12,1,1),
    (NEW.id,'LITRE','लीटर','L','VOLUME',1000,1,1),
    (NEW.id,'BAG','बोरी','बोरी','PACKAGE',1,1,1),
    (NEW.id,'CRATE','क्रेट','क्रेट','PACKAGE',1,1,1),
    (NEW.id,'BUNDLE','गट्ठर','गट्ठर','PACKAGE',1,1,1),
    (NEW.id,'CUSTOM-UNIT','अन्य इकाई','इकाई','CUSTOM',1,1,1);
END;

ALTER TABLE transaction_items ADD COLUMN product_id INTEGER REFERENCES farm_products(id) ON DELETE SET NULL;
CREATE INDEX idx_transaction_items_farmer_product ON transaction_items(farmer_id,product_id,transaction_id);

CREATE TRIGGER transaction_items_validate_product_insert
BEFORE INSERT ON transaction_items
WHEN NEW.product_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM farm_products p WHERE p.id=NEW.product_id AND p.farmer_id=NEW.farmer_id AND p.status='ACTIVE'
)
BEGIN SELECT RAISE(ABORT,'product must be active and belong to the transaction farmer'); END;

CREATE TRIGGER transaction_items_validate_product_update
BEFORE UPDATE OF farmer_id,product_id ON transaction_items
WHEN NEW.product_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM farm_products p WHERE p.id=NEW.product_id AND p.farmer_id=NEW.farmer_id AND p.status='ACTIVE'
)
BEGIN SELECT RAISE(ABORT,'product must be active and belong to the transaction farmer'); END;
