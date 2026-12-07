CREATE TABLE feedback (
	id VARCHAR(36) NOT NULL, 
	author_id VARCHAR(36) NOT NULL, 
	author_name VARCHAR(100) NOT NULL, 
	content TEXT NOT NULL, 
	client_request_id VARCHAR(100) NOT NULL, 
	is_hidden BOOLEAN DEFAULT 0 NOT NULL, 
	created_at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE (author_id, client_request_id), 
	FOREIGN KEY(author_id) REFERENCES users (id) ON DELETE CASCADE
);
CREATE INDEX ix_feedback_visibility_created ON feedback (is_hidden, created_at, id);
CREATE INDEX ix_feedback_author_created ON feedback (author_id, created_at);
CREATE TABLE support_settings (
	id INTEGER NOT NULL, 
	content TEXT NOT NULL, 
	qr_image BLOB, 
	qr_media_type VARCHAR(32), 
	revision INTEGER DEFAULT '0' NOT NULL, 
	updated_at DATETIME NOT NULL, 
	PRIMARY KEY (id)
);
UPDATE alembic_version SET version_num='0007' WHERE alembic_version.version_num = '0006';
