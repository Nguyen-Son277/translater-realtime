ALTER TABLE users ADD COLUMN is_active BOOLEAN DEFAULT 1 NOT NULL;
ALTER TABLE users ADD COLUMN must_change_password BOOLEAN DEFAULT 0 NOT NULL;
UPDATE alembic_version SET version_num='0004' WHERE alembic_version.version_num = '0003';
