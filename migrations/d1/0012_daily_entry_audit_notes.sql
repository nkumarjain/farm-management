ALTER TABLE attendance_audit ADD COLUMN old_notes TEXT NOT NULL DEFAULT '';
ALTER TABLE attendance_audit ADD COLUMN new_notes TEXT NOT NULL DEFAULT '';
ALTER TABLE milk_delivery_audit ADD COLUMN old_notes TEXT NOT NULL DEFAULT '';
ALTER TABLE milk_delivery_audit ADD COLUMN new_notes TEXT NOT NULL DEFAULT '';
