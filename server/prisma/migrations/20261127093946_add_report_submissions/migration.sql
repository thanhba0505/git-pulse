-- CreateTable
CREATE TABLE "report_submissions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "platform" VARCHAR(32) NOT NULL DEFAULT 'PARABOL',
    "source" VARCHAR(24) NOT NULL DEFAULT 'MANUAL',
    "status" VARCHAR(32) NOT NULL,
    "account_label" VARCHAR(120),
    "meeting_id" VARCHAR(160),
    "meeting_name" VARCHAR(200),
    "meeting_url" VARCHAR(500),
    "response_id" VARCHAR(160),
    "shared" BOOLEAN NOT NULL DEFAULT false,
    "pr_count" INTEGER,
    "commit_count" INTEGER,
    "content_preview" TEXT,
    "error_code" VARCHAR(64),
    "error_message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "report_submissions_user_id_created_at_idx" ON "report_submissions"("user_id", "created_at");

-- AddForeignKey
ALTER TABLE "report_submissions" ADD CONSTRAINT "report_submissions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
