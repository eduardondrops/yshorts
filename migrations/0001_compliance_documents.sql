CREATE TABLE IF NOT EXISTS publication_document_sets (
 id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, funnel_id TEXT NOT NULL,
 publication_version INTEGER NOT NULL CHECK(publication_version>0), template_version TEXT NOT NULL,
 profile_hash TEXT NOT NULL, content_hash TEXT NOT NULL,
 documents_json TEXT NOT NULL CHECK(json_valid(documents_json)),
 created_at INTEGER NOT NULL DEFAULT (unixepoch()),
 UNIQUE(workspace_id,funnel_id,publication_version)
);
