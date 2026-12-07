CREATE UNIQUE INDEX idx_accounts_farmer_name_unique ON accounts(farmer_id, name COLLATE NOCASE);

CREATE TRIGGER farmers_create_default_accounts
AFTER INSERT ON farmers
BEGIN
  INSERT INTO accounts (farmer_id, account_code, name, account_type, system_key, is_system)
  VALUES
    (NEW.id,'1000','Cash','ASSET','CASH',1),
    (NEW.id,'1100','Bank','ASSET','BANK',1),
    (NEW.id,'1200','Customer Receivables','ASSET','CUSTOMER_RECEIVABLE',1),
    (NEW.id,'2000','Vendor Payables','LIABILITY','VENDOR_PAYABLE',1),
    (NEW.id,'3000','Owner Capital','EQUITY','OWNER_CAPITAL',1),
    (NEW.id,'3100','Drawings','EQUITY','DRAWINGS',1),
    (NEW.id,'4000','Crop Sales','INCOME','CROP_SALES',1),
    (NEW.id,'4100','Other Farm Income','INCOME','OTHER_INCOME',1),
    (NEW.id,'5000','Seeds','EXPENSE','SEEDS',1),
    (NEW.id,'5010','Fertilizers','EXPENSE','FERTILIZERS',1),
    (NEW.id,'5020','Labour','EXPENSE','LABOUR',1),
    (NEW.id,'5030','Machinery','EXPENSE','MACHINERY',1),
    (NEW.id,'5040','Irrigation','EXPENSE','IRRIGATION',1),
    (NEW.id,'5050','Electricity','EXPENSE','ELECTRICITY',1),
    (NEW.id,'5060','Transport','EXPENSE','TRANSPORT',1),
    (NEW.id,'5070','Rent / Lease','EXPENSE','RENT',1),
    (NEW.id,'5080','Animal Feed','EXPENSE','ANIMAL_FEED',1),
    (NEW.id,'5090','Other Farm Expenses','EXPENSE','OTHER_EXPENSE',1);
END;
