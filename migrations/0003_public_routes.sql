CREATE TABLE IF NOT EXISTS public_routes (
 hostname TEXT NOT NULL, base_path TEXT NOT NULL, workspace_id TEXT NOT NULL,
 publication_id TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
 PRIMARY KEY(hostname,base_path)
);
