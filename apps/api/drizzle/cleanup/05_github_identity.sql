-- DM44 cleanup 5 of 5 (gated): `github_identity`, replaced by `github_connection` (DM36). The sealed tokens stay in
-- `secret` (name `github`), which `github_connection.secret_name` points at; nothing sealed is touched here.
DROP TABLE IF EXISTS "github_identity";
