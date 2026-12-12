PRAGMA foreign_keys = ON;

INSERT INTO accounts(farmer_id,account_code,name,account_type,system_key,is_system)
SELECT id,'4200','Dairy Sales','INCOME','DAIRY_SALES',1 FROM farmers WHERE 1
ON CONFLICT(farmer_id,system_key) DO NOTHING;

CREATE TRIGGER farmers_create_dairy_sales_account
AFTER INSERT ON farmers
BEGIN
  INSERT INTO accounts(farmer_id,account_code,name,account_type,system_key,is_system)
  VALUES(NEW.id,'4200','Dairy Sales','INCOME','DAIRY_SALES',1);
END;

PRAGMA foreign_keys = ON;
