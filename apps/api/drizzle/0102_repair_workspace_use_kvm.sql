-- 0101's journal timestamp is older than 0100's, so databases already at 0100 skipped it. Re-apply it idempotently.
ALTER TABLE "workspace" ADD COLUMN IF NOT EXISTS "use_kvm" boolean DEFAULT false NOT NULL;
-- 0101's snapshot also missed 0100's "doc_share" table and "org"."allow_public_doc_links"; 0100 created them, so only the snapshot carries them here.
