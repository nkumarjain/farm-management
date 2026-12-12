-- Add the requested counted-sold unit without changing existing unit IDs or vouchers.
INSERT INTO farm_units(farmer_id,unit_code,name,symbol,unit_kind,conversion_numerator,conversion_denominator,is_standard)
SELECT f.id,'HUNDRED_PIECES','100 नग','100pcs','COUNT',100,1,1
FROM farmers f
WHERE NOT EXISTS(SELECT 1 FROM farm_units u WHERE u.farmer_id=f.id AND u.unit_code='HUNDRED_PIECES');

CREATE TRIGGER farmers_create_hundred_piece_unit
AFTER INSERT ON farmers
BEGIN
  INSERT INTO farm_units(farmer_id,unit_code,name,symbol,unit_kind,conversion_numerator,conversion_denominator,is_standard)
  VALUES(NEW.id,'HUNDRED_PIECES','100 नग','100pcs','COUNT',100,1,1);
END;
