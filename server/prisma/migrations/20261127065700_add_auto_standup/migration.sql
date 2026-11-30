-- CreateTable
CREATE TABLE "auto_standup_configs" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "timezone" VARCHAR(64) NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
    "run_time" VARCHAR(5) NOT NULL DEFAULT '20:00',
    "weekdays" INTEGER[] DEFAULT ARRAY[1, 2, 3, 4, 5]::INTEGER[],
    "report_platform" VARCHAR(32) NOT NULL DEFAULT 'PARABOL',
    "parabol_connection_id" TEXT,
    "parabol_meeting_id" VARCHAR(160),
    "parabol_meeting_name" VARCHAR(200),
    "parabol_prompt_id" VARCHAR(160),
    "share_immediately" BOOLEAN NOT NULL DEFAULT false,
    "last_run_at" TIMESTAMP(3),
    "last_status" VARCHAR(32),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "auto_standup_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auto_standup_runs" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "run_date" VARCHAR(10) NOT NULL,
    "status" VARCHAR(32) NOT NULL,
    "source" VARCHAR(16) NOT NULL DEFAULT 'CRON',
    "pr_count" INTEGER NOT NULL DEFAULT 0,
    "commit_count" INTEGER NOT NULL DEFAULT 0,
    "summary_preview" TEXT,
    "report_history_id" TEXT,
    "parabol_meeting_id" VARCHAR(160),
    "parabol_meeting_name" VARCHAR(200),
    "parabol_meeting_url" VARCHAR(500),
    "parabol_response_id" VARCHAR(160),
    "parabol_shared" BOOLEAN NOT NULL DEFAULT false,
    "error_code" VARCHAR(64),
    "error_message" TEXT,
    "duration_ms" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "auto_standup_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "auto_standup_configs_user_id_key" ON "auto_standup_configs"("user_id");

-- CreateIndex
CREATE INDEX "auto_standup_runs_user_id_created_at_idx" ON "auto_standup_runs"("user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "auto_standup_runs_user_id_run_date_key" ON "auto_standup_runs"("user_id", "run_date");

-- AddForeignKey
ALTER TABLE "auto_standup_configs" ADD CONSTRAINT "auto_standup_configs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auto_standup_runs" ADD CONSTRAINT "auto_standup_runs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
