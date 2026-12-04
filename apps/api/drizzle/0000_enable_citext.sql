-- Case-insensitive text, used for unique email addresses (docs/DATA_MODEL.md).
-- citext is a trusted extension, so the database owner (migrator role) can create it.
CREATE EXTENSION IF NOT EXISTS citext;
