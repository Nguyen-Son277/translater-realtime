CREATE TABLE speech_settings (
	id INTEGER NOT NULL, 
	silence_ms INTEGER NOT NULL, 
	max_segment_ms INTEGER NOT NULL, 
	preview_ms INTEGER NOT NULL, 
	revision INTEGER DEFAULT '0' NOT NULL, 
	PRIMARY KEY (id)
);
UPDATE alembic_version SET version_num='0006' WHERE alembic_version.version_num = '0005';
