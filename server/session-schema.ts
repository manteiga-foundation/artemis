// The session database's schema (server/session-store.ts creates it), on its own so code that
// only needs to describe the database (server/agent-soul.ts, read by Artemis's agent) imports
// nothing else.
export const SESSION_SCHEMA = `
CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY,
  target TEXT NOT NULL,
  scope_host TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  schema_version INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS visits (
  id INTEGER PRIMARY KEY,
  t_start INTEGER NOT NULL,
  url TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT,
  status INTEGER,
  via_action_id INTEGER
);
CREATE TABLE IF NOT EXISTS actions (
  id INTEGER PRIMARY KEY,
  visit_id INTEGER,
  t INTEGER NOT NULL,
  actor TEXT NOT NULL,
  kind TEXT NOT NULL,
  page_url TEXT,
  tag TEXT,
  role TEXT,
  name TEXT,
  selector TEXT,
  href TEXT,
  field_name TEXT,
  field_type TEXT,
  value TEXT,
  sensitive INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS requests (
  id INTEGER PRIMARY KEY,
  visit_id INTEGER,
  action_id INTEGER,
  t_start INTEGER NOT NULL,
  t_end INTEGER,
  method TEXT NOT NULL,
  url TEXT NOT NULL,
  host TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  is_navigation INTEGER NOT NULL,
  main_document INTEGER NOT NULL DEFAULT 0,
  frame_url TEXT,
  redirected_from INTEGER,
  req_headers TEXT,
  req_body_hash TEXT,
  status INTEGER,
  mime TEXT,
  res_headers TEXT,
  res_body_hash TEXT,
  res_body_size INTEGER,
  res_body_note TEXT,
  timing TEXT,
  failure TEXT,
  status_text TEXT,
  http_version TEXT,
  sizes TEXT
);
CREATE TABLE IF NOT EXISTS bodies (
  hash TEXT PRIMARY KEY,
  size INTEGER NOT NULL,
  data BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS artifacts (
  kind TEXT NOT NULL,
  file TEXT NOT NULL,
  started_at INTEGER
);
CREATE INDEX IF NOT EXISTS visits_t ON visits (t_start);
CREATE INDEX IF NOT EXISTS actions_visit_t ON actions (visit_id, t);
CREATE INDEX IF NOT EXISTS requests_visit_t ON requests (visit_id, t_start);
`;
