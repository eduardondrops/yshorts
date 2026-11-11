CREATE TABLE IF NOT EXISTS consent_receipts (
 id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, funnel_id TEXT NOT NULL,
 publication_version INTEGER NOT NULL CHECK(publication_version>0), document_set_id TEXT NOT NULL,
 notice_version TEXT NOT NULL, subject_token_hash TEXT NOT NULL, hostname TEXT NOT NULL,
 action TEXT NOT NULL CHECK(action IN ('accept','reject','customize','withdraw')),
 analytics INTEGER NOT NULL CHECK(analytics IN (0,1)), marketing INTEGER NOT NULL CHECK(marketing IN (0,1)),
 previous_receipt_id TEXT, created_at INTEGER NOT NULL DEFAULT (unixepoch()), expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS consent_receipts_subject_idx ON consent_receipts(workspace_id,funnel_id,subject_token_hash,created_at);
CREATE INDEX IF NOT EXISTS consent_receipts_expiry_idx ON consent_receipts(expires_at);
