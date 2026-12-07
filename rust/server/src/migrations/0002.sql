ALTER TABLE users ADD COLUMN name VARCHAR(100) DEFAULT '' NOT NULL;
ALTER TABLE users ADD COLUMN email VARCHAR(254);
UPDATE users SET name = username;
CREATE UNIQUE INDEX ix_users_email ON users (email);
UPDATE alembic_version SET version_num='0002' WHERE alembic_version.version_num = '0001';
