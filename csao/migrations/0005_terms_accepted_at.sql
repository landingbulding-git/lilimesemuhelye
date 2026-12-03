-- Set when someone signs up again and accepts a newer version. NULL means accepted at created_at.
ALTER TABLE organisations ADD COLUMN terms_accepted_at TEXT; -- UTC
ALTER TABLE residents ADD COLUMN terms_accepted_at TEXT; -- UTC
