UPDATE "User" SET "role" = $$OWNER$$ WHERE "role" = $$USER$$;-- AlterEnum
BEGIN;
CREATE TYPE "Role_new" AS ENUM ('SUPER_ADMIN', 'OWNER', 'ADMIN', 'MEMBER', 'VIEWER');
ALTER TABLE "User" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "User" ALTER COLUMN "role" TYPE "Role_new" USING ("role"::text::"Role_new");
ALTER TYPE "Role" RENAME TO "Role_old";
ALTER TYPE "Role_new" RENAME TO "Role";
DROP TYPE "Role_old";
ALTER TABLE "User" ALTER COLUMN "role" SET DEFAULT 'OWNER';
COMMIT;

-- AlterTable
ALTER TABLE "ApiKey" ALTER COLUMN "name" SET DEFAULT 'API Key',
ALTER COLUMN "createdBy" SET DEFAULT 'system';

-- AlterTable
ALTER TABLE "Business"

ADD COLUMN     "dograhAgentUuid" TEXT,
ADD COLUMN     "gbpReviewUrl" TEXT,
ADD COLUMN     "imageCreditsLimit" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "imageCreditsPurchased" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "imageCreditsUsed" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "leadInboxConfig" JSONB,
ADD COLUMN     "twitterRefreshToken" TEXT,
ADD COLUMN     "youtubeRefreshToken" TEXT;

-- AlterTable
ALTER TABLE "FeatureFlag"
ALTER COLUMN "enabled" SET DEFAULT true;

-- AlterTable
ALTER TABLE "Lead"
ADD COLUMN     "contactId" TEXT,
ADD COLUMN     "metadata" JSONB,
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "score" INTEGER NOT NULL DEFAULT 0,
ALTER COLUMN "name" SET NOT NULL;

-- AlterTable
ALTER TABLE "Message" ADD COLUMN     "to" TEXT;

-- AlterTable
ALTER TABLE "MessageTemplate" ADD COLUMN     "content" TEXT,
ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "variables" TEXT[];

-- AlterTable
ALTER TABLE "ScheduledMessage" ADD COLUMN     "metadata" JSONB,
ADD COLUMN     "priority" TEXT NOT NULL DEFAULT 'normal',
ADD COLUMN     "scheduledFor" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "User" ALTER COLUMN "role" SET DEFAULT 'OWNER';

-- CreateTable
CREATE TABLE "WhatsAppFlow" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "trigger" JSONB NOT NULL,
    "graph" JSONB NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "reentryHours" INTEGER NOT NULL DEFAULT 24,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "createdBy" TEXT,
    "runCount" INTEGER NOT NULL DEFAULT 0,
    "lastRunAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppFlow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppFlowSession" (
    "id" TEXT NOT NULL,
    "flowId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "currentNodeId" TEXT,
    "variables" JSONB,
    "status" TEXT NOT NULL DEFAULT 'active',
    "enteredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastActivity" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "WhatsAppFlowSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExternalIntegration" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "apiKeyEncrypted" TEXT NOT NULL,
    "config" JSONB,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastTestedAt" TIMESTAMP(3),
    "lastTestStatus" TEXT,
    "lastTestError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExternalIntegration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiProviderKey" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "keyEncrypted" TEXT NOT NULL,
    "keyLast4" TEXT NOT NULL,
    "baseUrl" TEXT,
    "defaultModel" TEXT,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastUsedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "failCount" INTEGER NOT NULL DEFAULT 0,
    "totalRequests" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiProviderKey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NegativeFeedback" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "qrSlug" TEXT,
    "rating" INTEGER NOT NULL,
    "feedback" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NegativeFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Upload" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "userId" TEXT,
    "originalName" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "path" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'general',
    "entityType" TEXT,
    "entityId" TEXT,
    "width" INTEGER,
    "height" INTEGER,
    "thumbnailUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Upload_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VCard" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "title" TEXT,
    "company" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "website" TEXT,
    "address" TEXT,
    "template" TEXT NOT NULL DEFAULT 'professional',
    "color" TEXT NOT NULL DEFAULT '#2563eb',
    "views" INTEGER NOT NULL DEFAULT 0,
    "shares" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'active',
    "socialLinks" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VCard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomRole" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT 'bg-purple-100 text-purple-700',
    "permissions" JSONB NOT NULL DEFAULT '[]',
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FunnelPageView" (
    "id" TEXT NOT NULL,
    "pageId" TEXT NOT NULL,
    "funnelId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "visitorId" TEXT,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "referer" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FunnelPageView_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LandingPage" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "blocks" JSONB NOT NULL DEFAULT '[]',
    "content" TEXT,
    "html" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "views" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LandingPage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WlReseller" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "company" TEXT NOT NULL DEFAULT 'My Company',
    "phone" TEXT,
    "plan" TEXT NOT NULL DEFAULT 'STARTER',
    "domain" TEXT,
    "logo" TEXT,
    "primaryColor" TEXT NOT NULL DEFAULT '#6366f1',
    "revenue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WlReseller_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WlClient" (
    "id" TEXT NOT NULL,
    "resellerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "product" TEXT NOT NULL DEFAULT 'google-reviews',
    "plan" TEXT NOT NULL DEFAULT 'STARTER',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WlClient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DomainEvent" (
    "id" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "businessId" TEXT,
    "payload" JSONB NOT NULL,
    "idempotencyKey" TEXT,
    "status" TEXT NOT NULL DEFAULT 'processed',
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DomainEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiUsageLog" (
    "id" TEXT NOT NULL,
    "businessId" TEXT,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "task" TEXT NOT NULL,
    "tokensIn" INTEGER NOT NULL DEFAULT 0,
    "tokensOut" INTEGER NOT NULL DEFAULT 0,
    "costUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "latencyMs" INTEGER NOT NULL DEFAULT 0,
    "success" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiUsageLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeviceToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "businessId" TEXT,
    "token" TEXT NOT NULL,
    "platform" TEXT NOT NULL DEFAULT 'android',
    "appVersion" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeviceToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeatureFlagOverride" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "scope" TEXT NOT NULL DEFAULT 'GLOBAL',
    "plan" TEXT,
    "tenantId" TEXT,
    "userId" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeatureFlagOverride_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApprovalQueue" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "level" TEXT NOT NULL DEFAULT 'APPROVAL',
    "action" TEXT NOT NULL,
    "resourceType" TEXT,
    "resourceId" TEXT,
    "requestedBy" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "payload" JSONB NOT NULL,
    "reason" TEXT,
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApprovalQueue_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WhatsAppFlow_businessId_isActive_idx" ON "WhatsAppFlow"("businessId", "isActive");

-- CreateIndex
CREATE INDEX "WhatsAppFlowSession_businessId_status_idx" ON "WhatsAppFlowSession"("businessId", "status");

-- CreateIndex
CREATE INDEX "WhatsAppFlowSession_contactId_status_idx" ON "WhatsAppFlowSession"("contactId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppFlowSession_flowId_contactId_key" ON "WhatsAppFlowSession"("flowId", "contactId");

-- CreateIndex
CREATE INDEX "ExternalIntegration_businessId_provider_idx" ON "ExternalIntegration"("businessId", "provider");

-- CreateIndex
CREATE INDEX "ExternalIntegration_businessId_idx" ON "ExternalIntegration"("businessId");

-- CreateIndex
CREATE INDEX "AiProviderKey_businessId_isActive_priority_idx" ON "AiProviderKey"("businessId", "isActive", "priority");

-- CreateIndex
CREATE INDEX "AiProviderKey_businessId_idx" ON "AiProviderKey"("businessId");

-- CreateIndex
CREATE INDEX "NegativeFeedback_businessId_idx" ON "NegativeFeedback"("businessId");

-- CreateIndex
CREATE INDEX "NegativeFeedback_createdAt_idx" ON "NegativeFeedback"("createdAt");

-- CreateIndex
CREATE INDEX "Upload_businessId_category_idx" ON "Upload"("businessId", "category");

-- CreateIndex
CREATE INDEX "Upload_businessId_entityType_entityId_idx" ON "Upload"("businessId", "entityType", "entityId");

-- CreateIndex
CREATE INDEX "VCard_businessId_idx" ON "VCard"("businessId");

-- CreateIndex
CREATE INDEX "CustomRole_businessId_idx" ON "CustomRole"("businessId");

-- CreateIndex
CREATE UNIQUE INDEX "CustomRole_businessId_name_key" ON "CustomRole"("businessId", "name");

-- CreateIndex
CREATE INDEX "FunnelPageView_pageId_idx" ON "FunnelPageView"("pageId");

-- CreateIndex
CREATE INDEX "FunnelPageView_funnelId_idx" ON "FunnelPageView"("funnelId");

-- CreateIndex
CREATE INDEX "FunnelPageView_businessId_idx" ON "FunnelPageView"("businessId");

-- CreateIndex
CREATE INDEX "FunnelPageView_funnelId_createdAt_idx" ON "FunnelPageView"("funnelId", "createdAt");

-- CreateIndex
CREATE INDEX "FunnelPageView_businessId_createdAt_idx" ON "FunnelPageView"("businessId", "createdAt");

-- CreateIndex
CREATE INDEX "LandingPage_businessId_idx" ON "LandingPage"("businessId");

-- CreateIndex
CREATE INDEX "LandingPage_status_idx" ON "LandingPage"("status");

-- CreateIndex
CREATE UNIQUE INDEX "LandingPage_businessId_slug_key" ON "LandingPage"("businessId", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "WlReseller_email_key" ON "WlReseller"("email");

-- CreateIndex
CREATE INDEX "WlReseller_email_idx" ON "WlReseller"("email");

-- CreateIndex
CREATE INDEX "WlReseller_isActive_idx" ON "WlReseller"("isActive");

-- CreateIndex
CREATE INDEX "WlClient_resellerId_idx" ON "WlClient"("resellerId");

-- CreateIndex
CREATE INDEX "WlClient_status_idx" ON "WlClient"("status");

-- CreateIndex
CREATE INDEX "WlClient_email_idx" ON "WlClient"("email");

-- CreateIndex
CREATE UNIQUE INDEX "DomainEvent_idempotencyKey_key" ON "DomainEvent"("idempotencyKey");

-- CreateIndex
CREATE INDEX "DomainEvent_eventType_createdAt_idx" ON "DomainEvent"("eventType", "createdAt");

-- CreateIndex
CREATE INDEX "DomainEvent_businessId_createdAt_idx" ON "DomainEvent"("businessId", "createdAt");

-- CreateIndex
CREATE INDEX "AiUsageLog_businessId_createdAt_idx" ON "AiUsageLog"("businessId", "createdAt");

-- CreateIndex
CREATE INDEX "AiUsageLog_provider_createdAt_idx" ON "AiUsageLog"("provider", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "DeviceToken_token_key" ON "DeviceToken"("token");

-- CreateIndex
CREATE INDEX "DeviceToken_userId_idx" ON "DeviceToken"("userId");

-- CreateIndex
CREATE INDEX "DeviceToken_businessId_idx" ON "DeviceToken"("businessId");

-- CreateIndex
CREATE INDEX "FeatureFlagOverride_key_idx" ON "FeatureFlagOverride"("key");

-- CreateIndex
CREATE UNIQUE INDEX "FeatureFlagOverride_key_scope_plan_tenantId_userId_key" ON "FeatureFlagOverride"("key", "scope", "plan", "tenantId", "userId");

-- CreateIndex
CREATE INDEX "ApprovalQueue_businessId_status_idx" ON "ApprovalQueue"("businessId", "status");

-- CreateIndex
CREATE INDEX "ApprovalQueue_status_idx" ON "ApprovalQueue"("status");

-- CreateIndex
CREATE INDEX "CourseEnrollment_userId_idx" ON "CourseEnrollment"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "CourseEnrollment_courseId_userId_key" ON "CourseEnrollment"("courseId", "userId");

-- CreateIndex
CREATE INDEX "Lead_businessId_status_idx" ON "Lead"("businessId", "status");

-- CreateIndex
CREATE INDEX "Lead_businessId_source_idx" ON "Lead"("businessId", "source");

-- CreateIndex
CREATE INDEX "ScheduledMessage_scheduledFor_status_idx" ON "ScheduledMessage"("scheduledFor", "status");

-- AddForeignKey
ALTER TABLE "WhatsAppFlow" ADD CONSTRAINT "WhatsAppFlow_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppFlowSession" ADD CONSTRAINT "WhatsAppFlowSession_flowId_fkey" FOREIGN KEY ("flowId") REFERENCES "WhatsAppFlow"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppFlowSession" ADD CONSTRAINT "WhatsAppFlowSession_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalIntegration" ADD CONSTRAINT "ExternalIntegration_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiProviderKey" ADD CONSTRAINT "AiProviderKey_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseEnrollment" ADD CONSTRAINT "CourseEnrollment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NegativeFeedback" ADD CONSTRAINT "NegativeFeedback_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VCard" ADD CONSTRAINT "VCard_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomRole" ADD CONSTRAINT "CustomRole_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FunnelPageView" ADD CONSTRAINT "FunnelPageView_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LandingPage" ADD CONSTRAINT "LandingPage_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WlClient" ADD CONSTRAINT "WlClient_resellerId_fkey" FOREIGN KEY ("resellerId") REFERENCES "WlReseller"("id") ON DELETE CASCADE ON UPDATE CASCADE;

