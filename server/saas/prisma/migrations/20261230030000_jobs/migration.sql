BEGIN;

ALTER TABLE "jobs"
    ADD COLUMN "claimedBy" UUID,
    ADD COLUMN "summaryOnly" BOOLEAN NOT NULL DEFAULT false,
    ADD CONSTRAINT "jobs_summary_scope" CHECK (NOT "summaryOnly" OR "kind" = 'LINK_XLSX'),
    ADD CONSTRAINT "jobs_claim" CHECK (("status" = 'RUNNING') = ("claimedBy" IS NOT NULL));

-- Store pilot exports transactionally under the same row policy as their metadata.
ALTER TABLE "tenant_files" ADD COLUMN "content" BYTEA;

COMMIT;
