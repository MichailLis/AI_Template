BEGIN;

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "citext";

-- CreateEnum
CREATE TYPE "PlatformRole" AS ENUM ('USER', 'ADMIN', 'SUPPORT');

-- CreateEnum
CREATE TYPE "TenantStatus" AS ENUM ('PENDING', 'ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "GroupOrClassValidationMode" AS ENUM ('NONE', 'HINT', 'STRICT');

-- CreateEnum
CREATE TYPE "MembershipRole" AS ENUM ('ADMIN', 'STAFF');

-- CreateEnum
CREATE TYPE "Permission" AS ENUM ('CREATE_TESTS', 'EDIT_TESTS', 'PUBLISH_TESTS', 'MANAGE_LINKS', 'VIEW_SUMMARIES', 'VIEW_RESULTS', 'EXPORT_REPORTS', 'RETRY_ANALYSIS');

-- CreateEnum
CREATE TYPE "InvitationKind" AS ENUM ('INITIAL_ADMIN', 'STAFF');

-- CreateEnum
CREATE TYPE "TestTopicVersionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "TestQuestionType" AS ENUM ('OPEN_TEXT', 'SINGLE_CHOICE', 'MULTI_CHOICE', 'SLIDER');

-- CreateEnum
CREATE TYPE "TestScoringKind" AS ENUM ('DEFAULT', 'PROF_ORIENTATION_V3_PLUS', 'VISUAL_V1');

-- CreateEnum
CREATE TYPE "TestEntryProfileMode" AS ENUM ('DEMOGRAPHIC', 'ANONYMOUS', 'EDUCATION', 'EDUCATION_DEMOGRAPHIC');

-- CreateEnum
CREATE TYPE "TestPublicTemplate" AS ENUM ('STANDARD', 'POLUS');

-- CreateEnum
CREATE TYPE "TestStudentAttemptStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "TestStudentGender" AS ENUM ('MALE', 'FEMALE');

-- CreateEnum
CREATE TYPE "TestStudentEducationLevel" AS ENUM ('BASIC_GENERAL', 'SECONDARY_GENERAL', 'SECONDARY_SPECIAL', 'INCOMPLETE_HIGHER_FROM_YEAR_3', 'HIGHER');

-- CreateEnum
CREATE TYPE "TestStudentAnalysisStatus" AS ENUM ('PENDING', 'READY', 'FAILED');

-- CreateEnum
CREATE TYPE "TestStudentAnalysisProviderMode" AS ENUM ('STUB', 'LLM', 'ALGORITHM', 'ALGORITHM_LLM');

-- CreateEnum
CREATE TYPE "JobKind" AS ENUM ('STUDENT_ANALYSIS', 'PROF_ORIENTATION_ENRICHMENT', 'TEST_GENERATION', 'ATTEMPT_PDF', 'LINK_XLSX');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "FileKind" AS ENUM ('PDF', 'XLSX', 'TEMP');

-- CreateEnum
CREATE TYPE "UsageStatus" AS ENUM ('RESERVED', 'CHARGED', 'RELEASED', 'RECONCILIATION_REQUIRED');

-- CreateEnum
CREATE TYPE "AiUsageStatus" AS ENUM ('SUCCESS', 'FAILED');

-- CreateEnum
CREATE TYPE "PlatformAiPurpose" AS ENUM ('PROMPT_SIMULATION', 'CONNECTION_CHECK');

-- CreateTable
CREATE TABLE "saas_installation" (
    "id" TEXT NOT NULL,

    CONSTRAINT "saas_installation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" SERIAL NOT NULL,
    "email" CITEXT NOT NULL,
    "name" TEXT,
    "password" TEXT NOT NULL,
    "role" "PlatformRole" NOT NULL DEFAULT 'USER',
    "emailVerifiedAt" TIMESTAMP(3),
    "deactivatedAt" TIMESTAMP(3),
    "sessionsRevokedAt" TIMESTAMP(3),
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_sessions" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "hashedRefreshToken" TEXT NOT NULL,
    "rememberDevice" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "tenants" (
    "id" SERIAL NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "TenantStatus" NOT NULL DEFAULT 'PENDING',
    "activatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tenants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_settings" (
    "tenantId" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tenant_settings_pkey" PRIMARY KEY ("tenantId","key")
);

-- CreateTable
CREATE TABLE "education_organizations" (
    "tenantId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "fullName" TEXT,
    "shortName" TEXT,
    "inn" TEXT,
    "ogrn" TEXT,
    "legalAddress" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "privacyPolicyUrl" TEXT,
    "consentDocumentUrl" TEXT,
    "logoUrl" TEXT,
    "groupValidationMode" "GroupOrClassValidationMode" NOT NULL DEFAULT 'NONE',
    "groupValidationPattern" TEXT,
    "groupValidationExample" TEXT,
    "groupValidationHint" TEXT,
    "branding" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "education_organizations_pkey" PRIMARY KEY ("tenantId")
);

-- CreateTable
CREATE TABLE "invitations" (
    "tenantId" INTEGER NOT NULL,
    "id" SERIAL NOT NULL,
    "kind" "InvitationKind" NOT NULL,
    "email" CITEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "invitedByMembershipId" INTEGER,
    "acceptedByMembershipId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "invitations_pkey" PRIMARY KEY ("tenantId","id")
);

-- CreateTable
CREATE TABLE "invitation_permissions" (
    "tenantId" INTEGER NOT NULL,
    "invitationId" INTEGER NOT NULL,
    "permission" "Permission" NOT NULL,

    CONSTRAINT "invitation_permissions_pkey" PRIMARY KEY ("tenantId","invitationId","permission")
);

-- CreateTable
CREATE TABLE "invitation_topics" (
    "tenantId" INTEGER NOT NULL,
    "invitationId" INTEGER NOT NULL,
    "topicId" INTEGER NOT NULL,

    CONSTRAINT "invitation_topics_pkey" PRIMARY KEY ("tenantId","invitationId","topicId")
);

-- CreateTable
CREATE TABLE "invitation_links" (
    "tenantId" INTEGER NOT NULL,
    "invitationId" INTEGER NOT NULL,
    "linkId" INTEGER NOT NULL,

    CONSTRAINT "invitation_links_pkey" PRIMARY KEY ("tenantId","invitationId","linkId")
);

-- CreateTable
CREATE TABLE "memberships" (
    "tenantId" INTEGER NOT NULL,
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "role" "MembershipRole" NOT NULL DEFAULT 'STAFF',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "memberships_pkey" PRIMARY KEY ("tenantId","id")
);

-- CreateTable
CREATE TABLE "membership_permissions" (
    "tenantId" INTEGER NOT NULL,
    "membershipId" INTEGER NOT NULL,
    "permission" "Permission" NOT NULL,

    CONSTRAINT "membership_permissions_pkey" PRIMARY KEY ("tenantId","membershipId","permission")
);

-- CreateTable
CREATE TABLE "topic_assignments" (
    "tenantId" INTEGER NOT NULL,
    "membershipId" INTEGER NOT NULL,
    "topicId" INTEGER NOT NULL,

    CONSTRAINT "topic_assignments_pkey" PRIMARY KEY ("tenantId","membershipId","topicId")
);

-- CreateTable
CREATE TABLE "link_assignments" (
    "tenantId" INTEGER NOT NULL,
    "membershipId" INTEGER NOT NULL,
    "linkId" INTEGER NOT NULL,

    CONSTRAINT "link_assignments_pkey" PRIMARY KEY ("tenantId","membershipId","linkId")
);

-- CreateTable
CREATE TABLE "catalog_templates" (
    "id" SERIAL NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "draft" JSONB,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "catalog_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog_template_versions" (
    "id" SERIAL NOT NULL,
    "templateId" INTEGER NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "content" JSONB NOT NULL,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "copyAllowed" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "catalog_template_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analysis_prompts" (
    "id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "draft" JSONB,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "analysis_prompts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analysis_prompt_versions" (
    "id" SERIAL NOT NULL,
    "promptId" INTEGER NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "modelId" INTEGER NOT NULL,
    "temperature" DOUBLE PRECISION NOT NULL DEFAULT 0.2,
    "prompt" TEXT NOT NULL,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "analysis_prompt_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "test_topics" (
    "tenantId" INTEGER NOT NULL,
    "id" SERIAL NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "createdByMembershipId" INTEGER,
    "sourceTemplateVersionId" INTEGER,
    "draftVersionId" INTEGER,
    "publishedVersionId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "test_topics_pkey" PRIMARY KEY ("tenantId","id")
);

-- CreateTable
CREATE TABLE "test_topic_versions" (
    "tenantId" INTEGER NOT NULL,
    "id" SERIAL NOT NULL,
    "topicId" INTEGER NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "status" "TestTopicVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "analysisPromptVersionId" INTEGER,
    "scoringKind" "TestScoringKind" NOT NULL DEFAULT 'DEFAULT',
    "scoringConfig" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),

    CONSTRAINT "test_topic_versions_pkey" PRIMARY KEY ("tenantId","id")
);

-- CreateTable
CREATE TABLE "test_questions" (
    "tenantId" INTEGER NOT NULL,
    "id" SERIAL NOT NULL,
    "versionId" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "type" "TestQuestionType" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "required" BOOLEAN NOT NULL DEFAULT true,
    "order" INTEGER NOT NULL,
    "settings" JSONB,

    CONSTRAINT "test_questions_pkey" PRIMARY KEY ("tenantId","id")
);

-- CreateTable
CREATE TABLE "test_question_options" (
    "tenantId" INTEGER NOT NULL,
    "id" SERIAL NOT NULL,
    "versionId" INTEGER NOT NULL,
    "questionId" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "weight" INTEGER NOT NULL DEFAULT 0,
    "order" INTEGER NOT NULL,

    CONSTRAINT "test_question_options_pkey" PRIMARY KEY ("tenantId","id")
);

-- CreateTable
CREATE TABLE "test_question_slider_bands" (
    "tenantId" INTEGER NOT NULL,
    "id" SERIAL NOT NULL,
    "versionId" INTEGER NOT NULL,
    "questionId" INTEGER NOT NULL,
    "minValue" INTEGER NOT NULL,
    "maxValue" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "weight" INTEGER NOT NULL DEFAULT 0,
    "order" INTEGER NOT NULL,

    CONSTRAINT "test_question_slider_bands_pkey" PRIMARY KEY ("tenantId","id")
);

-- CreateTable
CREATE TABLE "test_public_links" (
    "tenantId" INTEGER NOT NULL,
    "id" SERIAL NOT NULL,
    "topicId" INTEGER NOT NULL,
    "currentVersionId" INTEGER NOT NULL,
    "shortCode" TEXT NOT NULL,
    "createdByMembershipId" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "maxAttemptsPerStudent" INTEGER NOT NULL DEFAULT 1,
    "timeLimitMinutes" INTEGER,
    "allowResume" BOOLEAN NOT NULL DEFAULT true,
    "entryProfileMode" "TestEntryProfileMode" NOT NULL DEFAULT 'EDUCATION',
    "publicTemplate" "TestPublicTemplate" NOT NULL DEFAULT 'STANDARD',
    "publicBranding" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "test_public_links_pkey" PRIMARY KEY ("tenantId","id")
);

-- CreateTable
CREATE TABLE "test_student_attempts" (
    "tenantId" INTEGER NOT NULL,
    "id" SERIAL NOT NULL,
    "topicId" INTEGER NOT NULL,
    "linkId" INTEGER NOT NULL,
    "versionId" INTEGER NOT NULL,
    "attemptNumber" INTEGER NOT NULL,
    "status" "TestStudentAttemptStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "studentName" TEXT,
    "studentLastInitial" TEXT,
    "studentMiddleInitial" TEXT,
    "groupOrClass" TEXT,
    "studentGender" "TestStudentGender",
    "studentAge" INTEGER,
    "studentResidence" TEXT,
    "studentEducationLevel" "TestStudentEducationLevel",
    "studentKeyHash" TEXT NOT NULL,
    "consentAcceptedAt" TIMESTAMP(3) NOT NULL,
    "consentVersion" TEXT NOT NULL,
    "consentTextSnapshot" TEXT NOT NULL,
    "operatorSnapshot" JSONB NOT NULL,
    "policyVersionSnapshot" TEXT,
    "policyPublishedAtSnapshot" TIMESTAMP(3),
    "resumeToken" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "anonymizedAt" TIMESTAMP(3),

    CONSTRAINT "test_student_attempts_pkey" PRIMARY KEY ("tenantId","id")
);

-- CreateTable
CREATE TABLE "test_student_answers" (
    "tenantId" INTEGER NOT NULL,
    "attemptId" INTEGER NOT NULL,
    "versionId" INTEGER NOT NULL,
    "questionId" INTEGER NOT NULL,
    "questionTypeSnapshot" "TestQuestionType" NOT NULL,
    "questionTitleSnapshot" TEXT NOT NULL,
    "answerPayload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "test_student_answers_pkey" PRIMARY KEY ("tenantId","attemptId","questionId")
);

-- CreateTable
CREATE TABLE "test_student_analyses" (
    "tenantId" INTEGER NOT NULL,
    "attemptId" INTEGER NOT NULL,
    "promptVersionId" INTEGER,
    "providerMode" "TestStudentAnalysisProviderMode" NOT NULL DEFAULT 'STUB',
    "status" "TestStudentAnalysisStatus" NOT NULL DEFAULT 'PENDING',
    "summary" JSONB,
    "rawText" TEXT,
    "errorMessage" TEXT,
    "generatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "test_student_analyses_pkey" PRIMARY KEY ("tenantId","attemptId")
);

-- CreateTable
CREATE TABLE "support_grants" (
    "tenantId" INTEGER NOT NULL,
    "id" SERIAL NOT NULL,
    "attemptId" INTEGER NOT NULL,
    "supportUserId" INTEGER NOT NULL,
    "grantedByMembershipId" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "showResult" BOOLEAN NOT NULL DEFAULT false,
    "showAnalysisStatus" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "support_grants_pkey" PRIMARY KEY ("tenantId","id")
);

-- CreateTable
CREATE TABLE "platform_audit_events" (
    "id" SERIAL NOT NULL,
    "actorUserId" INTEGER,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "changes" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_audit_events" (
    "tenantId" INTEGER NOT NULL,
    "id" SERIAL NOT NULL,
    "actorUserId" INTEGER,
    "actorMembershipId" INTEGER,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "changes" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tenant_audit_events_pkey" PRIMARY KEY ("tenantId","id")
);

-- CreateTable
CREATE TABLE "jobs" (
    "tenantId" INTEGER NOT NULL,
    "id" SERIAL NOT NULL,
    "operationId" TEXT NOT NULL,
    "kind" "JobKind" NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'QUEUED',
    "requestedByMembershipId" INTEGER,
    "attemptId" INTEGER,
    "topicId" INTEGER,
    "linkId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "jobs_pkey" PRIMARY KEY ("tenantId","id")
);

-- CreateTable
CREATE TABLE "tenant_files" (
    "tenantId" INTEGER NOT NULL,
    "id" SERIAL NOT NULL,
    "jobId" INTEGER NOT NULL,
    "storageKey" TEXT NOT NULL,
    "kind" "FileKind" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),

    CONSTRAINT "tenant_files_pkey" PRIMARY KEY ("tenantId","id")
);

-- CreateTable
CREATE TABLE "tariffs" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "staffLimit" INTEGER NOT NULL,
    "attemptLimit" INTEGER NOT NULL,
    "aiLimit" INTEGER NOT NULL,
    "concurrentJobLimit" INTEGER NOT NULL,

    CONSTRAINT "tariffs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_models" (
    "id" SERIAL NOT NULL,
    "provider" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ai_models_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tariff_models" (
    "tariffId" INTEGER NOT NULL,
    "modelId" INTEGER NOT NULL,

    CONSTRAINT "tariff_models_pkey" PRIMARY KEY ("tariffId","modelId")
);

-- CreateTable
CREATE TABLE "tenant_subscriptions" (
    "tenantId" INTEGER NOT NULL,
    "tariffId" INTEGER NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "confirmedAt" TIMESTAMP(3),

    CONSTRAINT "tenant_subscriptions_pkey" PRIMARY KEY ("tenantId")
);

-- CreateTable
CREATE TABLE "usage_operations" (
    "tenantId" INTEGER NOT NULL,
    "operationId" TEXT NOT NULL,
    "jobId" INTEGER NOT NULL,
    "modelId" INTEGER NOT NULL,
    "status" "UsageStatus" NOT NULL DEFAULT 'RESERVED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usage_operations_pkey" PRIMARY KEY ("tenantId","operationId")
);

-- CreateTable
CREATE TABLE "platform_ai_usage_events" (
    "id" SERIAL NOT NULL,
    "actorUserId" INTEGER,
    "purpose" "PlatformAiPurpose" NOT NULL,
    "provider" TEXT NOT NULL,
    "requestedModel" TEXT NOT NULL,
    "actualModel" TEXT,
    "status" "AiUsageStatus" NOT NULL,
    "promptTokens" INTEGER,
    "completionTokens" INTEGER,
    "totalTokens" INTEGER,
    "cost" DECIMAL(18,8),
    "durationMs" INTEGER NOT NULL,
    "failureReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_ai_usage_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_ai_usage_events" (
    "tenantId" INTEGER NOT NULL,
    "id" SERIAL NOT NULL,
    "operationId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "requestedModel" TEXT NOT NULL,
    "actualModel" TEXT,
    "status" "AiUsageStatus" NOT NULL,
    "promptTokens" INTEGER,
    "completionTokens" INTEGER,
    "totalTokens" INTEGER,
    "cost" DECIMAL(18,8),
    "durationMs" INTEGER NOT NULL,
    "failureReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tenant_ai_usage_events_pkey" PRIMARY KEY ("tenantId","id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "auth_sessions_userId_idx" ON "auth_sessions"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "tenants_slug_key" ON "tenants"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "invitations_tokenHash_key" ON "invitations"("tokenHash");

-- CreateIndex
CREATE INDEX "invitations_tenantId_email_idx" ON "invitations"("tenantId", "email");

-- CreateIndex
CREATE INDEX "memberships_userId_revokedAt_idx" ON "memberships"("userId", "revokedAt");

-- CreateIndex
CREATE UNIQUE INDEX "memberships_tenantId_userId_key" ON "memberships"("tenantId", "userId");

-- CreateIndex
CREATE INDEX "topic_assignments_tenantId_topicId_idx" ON "topic_assignments"("tenantId", "topicId");

-- CreateIndex
CREATE INDEX "link_assignments_tenantId_linkId_idx" ON "link_assignments"("tenantId", "linkId");

-- CreateIndex
CREATE UNIQUE INDEX "catalog_templates_slug_key" ON "catalog_templates"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "catalog_template_versions_templateId_versionNumber_key" ON "catalog_template_versions"("templateId", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "analysis_prompt_versions_promptId_versionNumber_key" ON "analysis_prompt_versions"("promptId", "versionNumber");

-- CreateIndex
CREATE INDEX "test_topics_tenantId_archivedAt_createdAt_idx" ON "test_topics"("tenantId", "archivedAt", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "test_topics_tenantId_slug_key" ON "test_topics"("tenantId", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "test_topic_versions_tenantId_topicId_id_key" ON "test_topic_versions"("tenantId", "topicId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "test_topic_versions_tenantId_topicId_versionNumber_key" ON "test_topic_versions"("tenantId", "topicId", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "test_questions_tenantId_versionId_id_key" ON "test_questions"("tenantId", "versionId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "test_questions_tenantId_versionId_key_key" ON "test_questions"("tenantId", "versionId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "test_questions_tenantId_versionId_order_key" ON "test_questions"("tenantId", "versionId", "order");

-- CreateIndex
CREATE UNIQUE INDEX "test_question_options_tenantId_versionId_questionId_key_key" ON "test_question_options"("tenantId", "versionId", "questionId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "test_question_options_tenantId_versionId_questionId_order_key" ON "test_question_options"("tenantId", "versionId", "questionId", "order");

-- CreateIndex
CREATE UNIQUE INDEX "test_question_slider_bands_tenantId_versionId_questionId_or_key" ON "test_question_slider_bands"("tenantId", "versionId", "questionId", "order");

-- CreateIndex
CREATE UNIQUE INDEX "test_public_links_shortCode_key" ON "test_public_links"("shortCode");

-- CreateIndex
CREATE INDEX "test_public_links_tenantId_archivedAt_createdAt_idx" ON "test_public_links"("tenantId", "archivedAt", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "test_public_links_tenantId_topicId_id_key" ON "test_public_links"("tenantId", "topicId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "test_student_attempts_resumeToken_key" ON "test_student_attempts"("resumeToken");

-- CreateIndex
CREATE INDEX "test_student_attempts_tenantId_linkId_startedAt_idx" ON "test_student_attempts"("tenantId", "linkId", "startedAt");

-- CreateIndex
CREATE INDEX "test_student_attempts_tenantId_status_startedAt_idx" ON "test_student_attempts"("tenantId", "status", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "test_student_attempts_tenantId_versionId_id_key" ON "test_student_attempts"("tenantId", "versionId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "test_student_attempts_tenantId_linkId_studentKeyHash_attemp_key" ON "test_student_attempts"("tenantId", "linkId", "studentKeyHash", "attemptNumber");

-- CreateIndex
CREATE INDEX "test_student_analyses_tenantId_status_generatedAt_idx" ON "test_student_analyses"("tenantId", "status", "generatedAt");

-- CreateIndex
CREATE INDEX "support_grants_tenantId_supportUserId_expiresAt_idx" ON "support_grants"("tenantId", "supportUserId", "expiresAt");

-- CreateIndex
CREATE INDEX "platform_audit_events_createdAt_idx" ON "platform_audit_events"("createdAt");

-- CreateIndex
CREATE INDEX "tenant_audit_events_tenantId_createdAt_idx" ON "tenant_audit_events"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "tenant_audit_events_tenantId_entityType_entityId_createdAt_idx" ON "tenant_audit_events"("tenantId", "entityType", "entityId", "createdAt");

-- CreateIndex
CREATE INDEX "jobs_tenantId_status_createdAt_idx" ON "jobs"("tenantId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "jobs_tenantId_operationId_key" ON "jobs"("tenantId", "operationId");

-- CreateIndex
CREATE UNIQUE INDEX "jobs_tenantId_id_operationId_key" ON "jobs"("tenantId", "id", "operationId");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_files_storageKey_key" ON "tenant_files"("storageKey");

-- CreateIndex
CREATE INDEX "tenant_files_tenantId_jobId_idx" ON "tenant_files"("tenantId", "jobId");

-- CreateIndex
CREATE UNIQUE INDEX "ai_models_provider_name_key" ON "ai_models"("provider", "name");

-- CreateIndex
CREATE INDEX "usage_operations_tenantId_createdAt_status_idx" ON "usage_operations"("tenantId", "createdAt", "status");

-- CreateIndex
CREATE UNIQUE INDEX "usage_operations_tenantId_jobId_operationId_key" ON "usage_operations"("tenantId", "jobId", "operationId");

-- CreateIndex
CREATE INDEX "platform_ai_usage_events_createdAt_idx" ON "platform_ai_usage_events"("createdAt");

-- CreateIndex
CREATE INDEX "tenant_ai_usage_events_tenantId_operationId_idx" ON "tenant_ai_usage_events"("tenantId", "operationId");

-- CreateIndex
CREATE INDEX "tenant_ai_usage_events_tenantId_createdAt_idx" ON "tenant_ai_usage_events"("tenantId", "createdAt");

-- AddForeignKey
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_settings" ADD CONSTRAINT "tenant_settings_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "education_organizations" ADD CONSTRAINT "education_organizations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_tenantId_invitedByMembershipId_fkey" FOREIGN KEY ("tenantId", "invitedByMembershipId") REFERENCES "memberships"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_tenantId_acceptedByMembershipId_fkey" FOREIGN KEY ("tenantId", "acceptedByMembershipId") REFERENCES "memberships"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "invitation_permissions" ADD CONSTRAINT "invitation_permissions_tenantId_invitationId_fkey" FOREIGN KEY ("tenantId", "invitationId") REFERENCES "invitations"("tenantId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "invitation_topics" ADD CONSTRAINT "invitation_topics_tenantId_invitationId_fkey" FOREIGN KEY ("tenantId", "invitationId") REFERENCES "invitations"("tenantId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "invitation_topics" ADD CONSTRAINT "invitation_topics_tenantId_topicId_fkey" FOREIGN KEY ("tenantId", "topicId") REFERENCES "test_topics"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "invitation_links" ADD CONSTRAINT "invitation_links_tenantId_invitationId_fkey" FOREIGN KEY ("tenantId", "invitationId") REFERENCES "invitations"("tenantId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "invitation_links" ADD CONSTRAINT "invitation_links_tenantId_linkId_fkey" FOREIGN KEY ("tenantId", "linkId") REFERENCES "test_public_links"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_permissions" ADD CONSTRAINT "membership_permissions_tenantId_membershipId_fkey" FOREIGN KEY ("tenantId", "membershipId") REFERENCES "memberships"("tenantId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "topic_assignments" ADD CONSTRAINT "topic_assignments_tenantId_membershipId_fkey" FOREIGN KEY ("tenantId", "membershipId") REFERENCES "memberships"("tenantId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "topic_assignments" ADD CONSTRAINT "topic_assignments_tenantId_topicId_fkey" FOREIGN KEY ("tenantId", "topicId") REFERENCES "test_topics"("tenantId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "link_assignments" ADD CONSTRAINT "link_assignments_tenantId_membershipId_fkey" FOREIGN KEY ("tenantId", "membershipId") REFERENCES "memberships"("tenantId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "link_assignments" ADD CONSTRAINT "link_assignments_tenantId_linkId_fkey" FOREIGN KEY ("tenantId", "linkId") REFERENCES "test_public_links"("tenantId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "catalog_template_versions" ADD CONSTRAINT "catalog_template_versions_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "catalog_templates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analysis_prompt_versions" ADD CONSTRAINT "analysis_prompt_versions_promptId_fkey" FOREIGN KEY ("promptId") REFERENCES "analysis_prompts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analysis_prompt_versions" ADD CONSTRAINT "analysis_prompt_versions_modelId_fkey" FOREIGN KEY ("modelId") REFERENCES "ai_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_topics" ADD CONSTRAINT "test_topics_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "test_topics" ADD CONSTRAINT "test_topics_tenantId_createdByMembershipId_fkey" FOREIGN KEY ("tenantId", "createdByMembershipId") REFERENCES "memberships"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "test_topics" ADD CONSTRAINT "test_topics_sourceTemplateVersionId_fkey" FOREIGN KEY ("sourceTemplateVersionId") REFERENCES "catalog_template_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_topics" ADD CONSTRAINT "test_topics_tenantId_id_draftVersionId_fkey" FOREIGN KEY ("tenantId", "id", "draftVersionId") REFERENCES "test_topic_versions"("tenantId", "topicId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "test_topics" ADD CONSTRAINT "test_topics_tenantId_id_publishedVersionId_fkey" FOREIGN KEY ("tenantId", "id", "publishedVersionId") REFERENCES "test_topic_versions"("tenantId", "topicId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "test_topic_versions" ADD CONSTRAINT "test_topic_versions_tenantId_topicId_fkey" FOREIGN KEY ("tenantId", "topicId") REFERENCES "test_topics"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "test_topic_versions" ADD CONSTRAINT "test_topic_versions_analysisPromptVersionId_fkey" FOREIGN KEY ("analysisPromptVersionId") REFERENCES "analysis_prompt_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_questions" ADD CONSTRAINT "test_questions_tenantId_versionId_fkey" FOREIGN KEY ("tenantId", "versionId") REFERENCES "test_topic_versions"("tenantId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "test_question_options" ADD CONSTRAINT "test_question_options_tenantId_versionId_questionId_fkey" FOREIGN KEY ("tenantId", "versionId", "questionId") REFERENCES "test_questions"("tenantId", "versionId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "test_question_slider_bands" ADD CONSTRAINT "test_question_slider_bands_tenantId_versionId_questionId_fkey" FOREIGN KEY ("tenantId", "versionId", "questionId") REFERENCES "test_questions"("tenantId", "versionId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "test_public_links" ADD CONSTRAINT "test_public_links_tenantId_topicId_currentVersionId_fkey" FOREIGN KEY ("tenantId", "topicId", "currentVersionId") REFERENCES "test_topic_versions"("tenantId", "topicId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "test_public_links" ADD CONSTRAINT "test_public_links_tenantId_createdByMembershipId_fkey" FOREIGN KEY ("tenantId", "createdByMembershipId") REFERENCES "memberships"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "test_student_attempts" ADD CONSTRAINT "test_student_attempts_tenantId_topicId_linkId_fkey" FOREIGN KEY ("tenantId", "topicId", "linkId") REFERENCES "test_public_links"("tenantId", "topicId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "test_student_attempts" ADD CONSTRAINT "test_student_attempts_tenantId_topicId_versionId_fkey" FOREIGN KEY ("tenantId", "topicId", "versionId") REFERENCES "test_topic_versions"("tenantId", "topicId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "test_student_answers" ADD CONSTRAINT "test_student_answers_tenantId_versionId_attemptId_fkey" FOREIGN KEY ("tenantId", "versionId", "attemptId") REFERENCES "test_student_attempts"("tenantId", "versionId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "test_student_answers" ADD CONSTRAINT "test_student_answers_tenantId_versionId_questionId_fkey" FOREIGN KEY ("tenantId", "versionId", "questionId") REFERENCES "test_questions"("tenantId", "versionId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "test_student_analyses" ADD CONSTRAINT "test_student_analyses_tenantId_attemptId_fkey" FOREIGN KEY ("tenantId", "attemptId") REFERENCES "test_student_attempts"("tenantId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "test_student_analyses" ADD CONSTRAINT "test_student_analyses_promptVersionId_fkey" FOREIGN KEY ("promptVersionId") REFERENCES "analysis_prompt_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_grants" ADD CONSTRAINT "support_grants_tenantId_attemptId_fkey" FOREIGN KEY ("tenantId", "attemptId") REFERENCES "test_student_attempts"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "support_grants" ADD CONSTRAINT "support_grants_supportUserId_fkey" FOREIGN KEY ("supportUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_grants" ADD CONSTRAINT "support_grants_tenantId_grantedByMembershipId_fkey" FOREIGN KEY ("tenantId", "grantedByMembershipId") REFERENCES "memberships"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "platform_audit_events" ADD CONSTRAINT "platform_audit_events_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_audit_events" ADD CONSTRAINT "tenant_audit_events_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "tenant_audit_events" ADD CONSTRAINT "tenant_audit_events_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_audit_events" ADD CONSTRAINT "tenant_audit_events_tenantId_actorMembershipId_fkey" FOREIGN KEY ("tenantId", "actorMembershipId") REFERENCES "memberships"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_tenantId_requestedByMembershipId_fkey" FOREIGN KEY ("tenantId", "requestedByMembershipId") REFERENCES "memberships"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_tenantId_attemptId_fkey" FOREIGN KEY ("tenantId", "attemptId") REFERENCES "test_student_attempts"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_tenantId_topicId_fkey" FOREIGN KEY ("tenantId", "topicId") REFERENCES "test_topics"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_tenantId_linkId_fkey" FOREIGN KEY ("tenantId", "linkId") REFERENCES "test_public_links"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "tenant_files" ADD CONSTRAINT "tenant_files_tenantId_jobId_fkey" FOREIGN KEY ("tenantId", "jobId") REFERENCES "jobs"("tenantId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "tariff_models" ADD CONSTRAINT "tariff_models_tariffId_fkey" FOREIGN KEY ("tariffId") REFERENCES "tariffs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tariff_models" ADD CONSTRAINT "tariff_models_modelId_fkey" FOREIGN KEY ("modelId") REFERENCES "ai_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_subscriptions" ADD CONSTRAINT "tenant_subscriptions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "tenant_subscriptions" ADD CONSTRAINT "tenant_subscriptions_tariffId_fkey" FOREIGN KEY ("tariffId") REFERENCES "tariffs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_operations" ADD CONSTRAINT "usage_operations_tenantId_jobId_operationId_fkey" FOREIGN KEY ("tenantId", "jobId", "operationId") REFERENCES "jobs"("tenantId", "id", "operationId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "usage_operations" ADD CONSTRAINT "usage_operations_modelId_fkey" FOREIGN KEY ("modelId") REFERENCES "ai_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_ai_usage_events" ADD CONSTRAINT "platform_ai_usage_events_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_ai_usage_events" ADD CONSTRAINT "tenant_ai_usage_events_tenantId_operationId_fkey" FOREIGN KEY ("tenantId", "operationId") REFERENCES "usage_operations"("tenantId", "operationId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- PostgreSQL constraints beyond the Prisma data model.
-- Reissuing an expired invitation explicitly revokes the outstanding one.
CREATE UNIQUE INDEX "invitations_pending_initial_admin"
    ON "invitations" ("tenantId")
    WHERE "kind" = 'INITIAL_ADMIN' AND "acceptedAt" IS NULL AND "revokedAt" IS NULL;

ALTER TABLE "invitations"
    ADD CONSTRAINT "invitations_sender" CHECK (
        ("kind" = 'INITIAL_ADMIN') = ("invitedByMembershipId" IS NULL)
    ),
    ADD CONSTRAINT "invitations_acceptance" CHECK (
        ("acceptedAt" IS NULL) = ("acceptedByMembershipId" IS NULL)
        AND ("acceptedAt" IS NULL OR "revokedAt" IS NULL)
    );

-- Optional FKs use MATCH SIMPLE. Require precisely one source, determined by kind.
ALTER TABLE "jobs"
    ADD CONSTRAINT "jobs_resource" CHECK (
        num_nonnulls("attemptId", "topicId", "linkId") = 1
        AND CASE "kind"
            WHEN 'STUDENT_ANALYSIS' THEN "attemptId" IS NOT NULL
            WHEN 'PROF_ORIENTATION_ENRICHMENT' THEN "attemptId" IS NOT NULL
            WHEN 'ATTEMPT_PDF' THEN "attemptId" IS NOT NULL
            WHEN 'TEST_GENERATION' THEN "topicId" IS NOT NULL
            WHEN 'LINK_XLSX' THEN "linkId" IS NOT NULL
            ELSE false
        END
    ),
    ADD CONSTRAINT "jobs_requester" CHECK (
        "requestedByMembershipId" IS NOT NULL
        OR "kind" IN ('STUDENT_ANALYSIS', 'PROF_ORIENTATION_ENRICHMENT')
    );

ALTER TABLE "saas_installation"
    ADD CONSTRAINT "saas_installation_identity" CHECK ("id" = 'ai-template-saas-v1');
INSERT INTO "saas_installation" ("id") VALUES ('ai-template-saas-v1');

COMMIT;
