-- Milk delivery records reference parties within the owning farmer. Add the
-- explicit candidate key SQLite requires for that composite foreign key.
CREATE UNIQUE INDEX IF NOT EXISTS idx_parties_farmer_id_id ON parties(farmer_id,id);
