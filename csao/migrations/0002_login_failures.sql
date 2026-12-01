-- Failed /admin sign-ins, kept only to slow down password guessing.
CREATE TABLE login_failures (
  ip TEXT NOT NULL,
  at INTEGER NOT NULL -- unix seconds
);
CREATE INDEX login_failures_ip_at ON login_failures (ip, at);
