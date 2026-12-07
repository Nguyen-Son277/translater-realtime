CREATE TABLE alembic_version (
	version_num VARCHAR(32) NOT NULL, 
	CONSTRAINT alembic_version_pkc PRIMARY KEY (version_num)
);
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
CREATE TABLE memberships (
	id VARCHAR(36) NOT NULL, 
	room_id VARCHAR(36) NOT NULL, 
	user_id VARCHAR(36) NOT NULL, 
	side VARCHAR(1) NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE (room_id, side), 
	UNIQUE (room_id, user_id), 
	FOREIGN KEY(room_id) REFERENCES rooms (id) ON DELETE CASCADE, 
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);
CREATE TABLE messages (
	sequence INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT, 
	id VARCHAR(36) NOT NULL, 
	room_id VARCHAR(36) NOT NULL, 
	author_id VARCHAR(36) NOT NULL, 
	client_message_id VARCHAR(100) NOT NULL, 
	source VARCHAR(10) NOT NULL, 
	speaker VARCHAR(1), 
	source_language VARCHAR(5), 
	target_language VARCHAR(5), 
	text TEXT NOT NULL, 
	translation TEXT, 
	status VARCHAR(20) NOT NULL, 
	error_code VARCHAR(40), 
	version INTEGER NOT NULL, 
	created_at DATETIME NOT NULL, 
	updated_at DATETIME NOT NULL, 
	UNIQUE (room_id, author_id, client_message_id), 
	UNIQUE (id), 
	FOREIGN KEY(room_id) REFERENCES rooms (id) ON DELETE CASCADE, 
	FOREIGN KEY(author_id) REFERENCES users (id) ON DELETE CASCADE
);
CREATE TABLE rooms (
	id VARCHAR(36) NOT NULL, 
	owner_id VARCHAR(36) NOT NULL, 
	title VARCHAR(100) NOT NULL, 
	mode VARCHAR(10) NOT NULL, 
	language_a VARCHAR(5) NOT NULL, 
	language_b VARCHAR(5) NOT NULL, 
	invite_digest VARCHAR(64), 
	invite_expires_at DATETIME, 
	created_at DATETIME NOT NULL, 
	updated_at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(owner_id) REFERENCES users (id) ON DELETE CASCADE, 
	UNIQUE (invite_digest)
);
CREATE TABLE sessions (
	digest VARCHAR(64) NOT NULL, 
	user_id VARCHAR(36) NOT NULL, 
	expires_at DATETIME NOT NULL, 
	PRIMARY KEY (digest), 
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);
CREATE TABLE speech_settings (
	id INTEGER NOT NULL, 
	silence_ms INTEGER NOT NULL, 
	max_segment_ms INTEGER NOT NULL, 
	preview_ms INTEGER NOT NULL, 
	revision INTEGER DEFAULT '0' NOT NULL, 
	PRIMARY KEY (id)
);
CREATE TABLE support_settings (
	id INTEGER NOT NULL, 
	content TEXT NOT NULL, 
	qr_image BLOB, 
	qr_media_type VARCHAR(32), 
	revision INTEGER DEFAULT '0' NOT NULL, 
	updated_at DATETIME NOT NULL, 
	PRIMARY KEY (id)
);
CREATE TABLE translation_settings (
	id INTEGER NOT NULL, 
	base_url VARCHAR(2048) DEFAULT '' NOT NULL, 
	model VARCHAR(200) DEFAULT '' NOT NULL, 
	api_key_encrypted TEXT, 
	revision INTEGER DEFAULT '0' NOT NULL, 
	PRIMARY KEY (id)
);
CREATE TABLE users (
	id VARCHAR(36) NOT NULL, 
	username VARCHAR(32) NOT NULL, 
	password_hash VARCHAR(256) NOT NULL, 
	created_at DATETIME NOT NULL, name VARCHAR(100) DEFAULT '' NOT NULL, email VARCHAR(254), is_guest BOOLEAN DEFAULT 0 NOT NULL, is_active BOOLEAN DEFAULT 1 NOT NULL, must_change_password BOOLEAN DEFAULT 0 NOT NULL, is_admin BOOLEAN DEFAULT 0 NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE (username)
);
CREATE INDEX ix_feedback_author_created ON feedback (author_id, created_at);
CREATE INDEX ix_feedback_visibility_created ON feedback (is_hidden, created_at, id);
CREATE INDEX ix_memberships_room_id ON memberships (room_id);
CREATE INDEX ix_memberships_user_id ON memberships (user_id);
CREATE INDEX ix_messages_room_sequence ON messages (room_id, sequence);
CREATE INDEX ix_rooms_updated_at ON rooms (updated_at);
CREATE INDEX ix_sessions_expires_at ON sessions (expires_at);
CREATE INDEX ix_sessions_user_id ON sessions (user_id);
CREATE UNIQUE INDEX ix_users_email ON users (email);
INSERT INTO alembic_version(version_num) VALUES ('0008');
