-- AlterTable
ALTER TABLE "auto_standup_configs"
ADD COLUMN     "ai_connection_id" TEXT,
ADD COLUMN     "ai_engine" VARCHAR(32),
ADD COLUMN     "ai_fallback_models" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "ai_model" VARCHAR(120),
ADD COLUMN     "include_personal" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "included_orgs" TEXT[] DEFAULT ARRAY[]::TEXT[];
