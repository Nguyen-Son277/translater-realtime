ALTER TABLE users ADD COLUMN is_guest BOOLEAN DEFAULT 0 NOT NULL;
UPDATE alembic_version SET version_num='0003' WHERE alembic_version.version_num = '0002';
