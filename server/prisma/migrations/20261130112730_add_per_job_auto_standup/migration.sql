-- DropIndex
DROP INDEX "auto_standup_configs_user_id_key";

-- DropIndex
DROP INDEX "auto_standup_runs_user_id_run_date_key";

-- AlterTable
ALTER TABLE "auto_standup_configs" ADD COLUMN     "cron_job_id" VARCHAR(64),
ADD COLUMN     "cron_job_key" VARCHAR(80),
ADD COLUMN     "name" VARCHAR(100) NOT NULL DEFAULT 'Daily Standup';

-- Backfill cron_job_key for existing configs
UPDATE "auto_standup_configs"
SET "cron_job_key" = 'standup-' || "id"
WHERE "cron_job_key" IS NULL;

-- AlterTable: add config_id nullable first so existing runs can be backfilled safely
ALTER TABLE "auto_standup_runs" ADD COLUMN     "config_id" TEXT;

-- Backfill config_id from existing user's AutoStandupConfig
UPDATE "auto_standup_runs" r
SET "config_id" = c."id"
FROM "auto_standup_configs" c
WHERE r."user_id" = c."user_id" AND r."config_id" IS NULL;

-- Remove any orphan runs that have no matching config (if any)
DELETE FROM "auto_standup_runs" WHERE "config_id" IS NULL;

ALTER TABLE "auto_standup_runs" ALTER COLUMN "config_id" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "auto_standup_configs_cron_job_key_key" ON "auto_standup_configs"("cron_job_key");

-- CreateIndex
CREATE INDEX "auto_standup_configs_user_id_created_at_idx" ON "auto_standup_configs"("user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "auto_standup_runs_config_id_run_date_key" ON "auto_standup_runs"("config_id", "run_date");

-- AddForeignKey
ALTER TABLE "auto_standup_runs" ADD CONSTRAINT "auto_standup_runs_config_id_fkey" FOREIGN KEY ("config_id") REFERENCES "auto_standup_configs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
