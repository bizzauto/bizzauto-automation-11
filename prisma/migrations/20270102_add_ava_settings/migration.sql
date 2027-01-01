-- AlterTable
ALTER TABLE "Business" ADD COLUMN "avaSettings" JSONB;

-- AlterTable
ALTER TABLE "Business" ADD COLUMN "aiAutoReplyEnabled" BOOLEAN NOT NULL DEFAULT false;
