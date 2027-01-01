-- AlterTable
ALTER TABLE "Business" ADD COLUMN "pipelineSettings" JSONB;

-- AlterTable
ALTER TABLE "OutreachLog" ADD COLUMN "scheduledAt" TIMESTAMP(3);
