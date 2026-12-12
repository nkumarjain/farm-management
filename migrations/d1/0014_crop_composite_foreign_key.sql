-- The attendance records use a farmer-scoped crop foreign key. SQLite requires
-- the referenced column pair to have an explicit unique index.
CREATE UNIQUE INDEX IF NOT EXISTS idx_crops_farmer_id_id ON crops_departments(farmer_id,id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_parties_farmer_id_id ON parties(farmer_id,id);
