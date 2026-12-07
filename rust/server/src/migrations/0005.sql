ALTER TABLE users ADD COLUMN is_admin BOOLEAN DEFAULT 0 NOT NULL;
CREATE TABLE translation_settings (
	id INTEGER NOT NULL, 
	base_url VARCHAR(2048) DEFAULT '' NOT NULL, 
	model VARCHAR(200) DEFAULT '' NOT NULL, 
	api_key_encrypted TEXT, 
	revision INTEGER DEFAULT '0' NOT NULL, 
	PRIMARY KEY (id)
);
UPDATE alembic_version SET version_num='0005' WHERE alembic_version.version_num = '0004';
