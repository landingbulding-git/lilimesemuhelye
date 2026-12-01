-- Answers given after signing up. NULL means not answered.
ALTER TABLE residents ADD COLUMN answers_token_hash TEXT;
ALTER TABLE residents ADD COLUMN smartphone TEXT;
ALTER TABLE residents ADD COLUMN days TEXT;
ALTER TABLE residents ADD COLUMN times TEXT;
ALTER TABLE residents ADD COLUMN stay TEXT;
ALTER TABLE residents ADD COLUMN declaration_accepted_at TEXT; -- UTC
ALTER TABLE residents ADD COLUMN declaration_version TEXT;
CREATE INDEX residents_answers_token ON residents (answers_token_hash);
