-- Schema D1 de produção (yshorts), exportado somente-leitura em 2026-11-11.
-- Referência para migrations; NÃO executar.

CREATE TRIGGER media_storage_capacity_insert
BEFORE INSERT ON media
BEGIN
 SELECT CASE WHEN NEW.size_bytes<=0 OR typeof(NEW.size_bytes)!='integer' THEN RAISE(ABORT,'R2_INVALID_SIZE') END;
 SELECT CASE WHEN COALESCE((SELECT SUM(size_bytes) FROM media),0)+NEW.size_bytes>10000000000 THEN RAISE(ABORT,'R2_STORAGE_LIMIT') END;
END;

CREATE TRIGGER media_storage_capacity_update
BEFORE UPDATE OF size_bytes ON media
BEGIN
 SELECT CASE WHEN NEW.size_bytes<=0 OR typeof(NEW.size_bytes)!='integer' THEN RAISE(ABORT,'R2_INVALID_SIZE') END;
 SELECT CASE WHEN COALESCE((SELECT SUM(size_bytes) FROM media),0)-OLD.size_bytes+NEW.size_bytes>10000000000 THEN RAISE(ABORT,'R2_STORAGE_LIMIT') END;
END;

CREATE TABLE account_workspaces(id TEXT PRIMARY KEY,revision INTEGER NOT NULL CHECK(revision>0),data TEXT NOT NULL CHECK(json_valid(data)),updated_at INTEGER NOT NULL DEFAULT(unixepoch()));

CREATE TABLE admin_auth(id TEXT PRIMARY KEY CHECK(id='owner'), salt TEXT NOT NULL, password_hash TEXT NOT NULL);

CREATE TABLE admin_email_accounts (
  email TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  verified_at INTEGER,
  last_request_at INTEGER CHECK(last_request_at IS NULL OR last_request_at>=0)
);

CREATE TABLE admin_sessions(token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL, user_id TEXT REFERENCES user_accounts(id));

CREATE TABLE deleted_funnels(
 workspace_id TEXT NOT NULL,
 funnel_id TEXT NOT NULL,
 data TEXT NOT NULL CHECK(json_valid(data)),
 deleted_at INTEGER NOT NULL DEFAULT(unixepoch()),
 PRIMARY KEY(workspace_id,funnel_id)
);

CREATE TABLE deleted_products(
 workspace_id TEXT NOT NULL,
 product_id TEXT NOT NULL,
 data TEXT NOT NULL CHECK(json_valid(data)),
 deleted_at INTEGER NOT NULL DEFAULT(unixepoch()),
 PRIMARY KEY(workspace_id,product_id)
);

CREATE TABLE domain_visits(hostname TEXT PRIMARY KEY,last_seen INTEGER NOT NULL);

CREATE TABLE email_auth_limits (
  key_hash TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  attempts INTEGER NOT NULL CHECK(attempts>0)
);

CREATE TABLE email_login_challenges (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL REFERENCES admin_email_accounts(email),
  origin TEXT NOT NULL,
  browser_hash TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
  consumed_at INTEGER CHECK(consumed_at IS NULL OR consumed_at>=0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sent','failed')),
  provider_message_id TEXT,
  CHECK(expires_at>created_at)
);

CREATE TABLE events(id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES visitor_sessions(id), funnel_id TEXT NOT NULL, step_id TEXT, type TEXT NOT NULL, utm TEXT NOT NULL DEFAULT '{}', received_at INTEGER NOT NULL DEFAULT(unixepoch()));

CREATE TABLE funnel_imports(
 workspace_id TEXT NOT NULL,request_id TEXT NOT NULL,manifest_hash TEXT NOT NULL,funnel_id TEXT NOT NULL,
 created_at INTEGER NOT NULL DEFAULT(unixepoch()),PRIMARY KEY(workspace_id,request_id)
);

CREATE TABLE linked_media(
 id TEXT PRIMARY KEY,workspace_id TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('video','image')),
 name TEXT NOT NULL,src TEXT NOT NULL,poster TEXT,duration REAL NOT NULL DEFAULT 0,
 video_start REAL NOT NULL DEFAULT 0,video_end REAL,created_at INTEGER NOT NULL DEFAULT(unixepoch())
);

CREATE TABLE login_attempts(ip_hash TEXT PRIMARY KEY, window_start INTEGER NOT NULL, attempts INTEGER NOT NULL);

CREATE TABLE media(id TEXT PRIMARY KEY, object_key TEXT NOT NULL UNIQUE, kind TEXT NOT NULL CHECK(kind IN ('video','image')), name TEXT NOT NULL, mime_type TEXT NOT NULL, size_bytes INTEGER NOT NULL, duration REAL, status TEXT NOT NULL CHECK(status IN ('uploading','ready')), is_public INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL DEFAULT(unixepoch()), workspace_id TEXT NOT NULL DEFAULT 'main');

CREATE TABLE publications(funnel_id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, version INTEGER NOT NULL, snapshot TEXT NOT NULL CHECK(json_valid(snapshot)), enabled INTEGER NOT NULL DEFAULT 1, published_at INTEGER NOT NULL DEFAULT(unixepoch()), workspace_id TEXT NOT NULL DEFAULT 'main');

CREATE TABLE signup_challenges(
 id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES user_accounts(id),credential_version TEXT NOT NULL,
 origin TEXT NOT NULL,browser_hash TEXT NOT NULL,code_hash TEXT NOT NULL,created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),consumed_at INTEGER CHECK(consumed_at IS NULL OR consumed_at>=0),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sent','failed')),provider_message_id TEXT,CHECK(expires_at>created_at)
);

CREATE TABLE user_accounts(
 id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE,salt TEXT NOT NULL,password_hash TEXT NOT NULL,
 workspace_id TEXT NOT NULL,role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('owner','member')),
 status TEXT NOT NULL DEFAULT 'pending_email' CHECK(status IN ('pending_email','active','disabled')),
 credential_version TEXT NOT NULL,email_verified_at INTEGER,created_at INTEGER NOT NULL DEFAULT(unixepoch())
);

CREATE TABLE visitor_sessions(id TEXT PRIMARY KEY, funnel_id TEXT NOT NULL, version INTEGER NOT NULL, snapshot TEXT NOT NULL CHECK(json_valid(snapshot)), token_hash TEXT NOT NULL, started_at INTEGER NOT NULL DEFAULT(unixepoch()), expires_at INTEGER NOT NULL, workspace_id TEXT NOT NULL DEFAULT 'main');

CREATE TABLE workspace(id TEXT PRIMARY KEY CHECK(id='main'), revision INTEGER NOT NULL CHECK(revision>0), data TEXT NOT NULL CHECK(json_valid(data)), updated_at INTEGER NOT NULL DEFAULT(unixepoch()));

CREATE INDEX idx_deleted_funnels_workspace ON deleted_funnels(workspace_id,deleted_at);

CREATE INDEX idx_deleted_products_workspace ON deleted_products(workspace_id,deleted_at);

CREATE INDEX idx_email_login_email ON email_login_challenges(email,created_at);

CREATE INDEX idx_email_login_expiry ON email_login_challenges(expires_at);

CREATE INDEX idx_events_funnel ON events(funnel_id,received_at);

CREATE INDEX idx_linked_media_workspace ON linked_media(workspace_id);

CREATE INDEX idx_media_workspace ON media(workspace_id,status);

CREATE INDEX idx_sessions_expires ON visitor_sessions(expires_at);

CREATE INDEX idx_signup_user ON signup_challenges(user_id,created_at);

CREATE INDEX idx_visitor_workspace ON visitor_sessions(workspace_id,funnel_id);
