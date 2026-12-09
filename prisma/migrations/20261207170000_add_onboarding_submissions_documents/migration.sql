-- CreateTable
CREATE TABLE "OnboardingSubmission" (
    "id" TEXT NOT NULL,
    "onboardingId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "category" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'submitted',
    "data" JSONB,
    "employeeComment" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OnboardingSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnboardingDocument" (
    "id" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "originalFilename" TEXT NOT NULL,
    "storedFilename" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'submitted',
    "hrComment" TEXT,
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OnboardingDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OnboardingSubmission_taskId_version_key"
ON "OnboardingSubmission"("taskId", "version");

-- CreateIndex
CREATE INDEX "OnboardingSubmission_employeeId_category_status_idx"
ON "OnboardingSubmission"("employeeId", "category", "status");

-- CreateIndex
CREATE INDEX "OnboardingSubmission_onboardingId_status_idx"
ON "OnboardingSubmission"("onboardingId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "OnboardingDocument_storedFilename_key"
ON "OnboardingDocument"("storedFilename");

-- CreateIndex
CREATE INDEX "OnboardingDocument_submissionId_status_idx"
ON "OnboardingDocument"("submissionId", "status");

-- AddForeignKey
ALTER TABLE "OnboardingSubmission"
ADD CONSTRAINT "OnboardingSubmission_onboardingId_fkey"
FOREIGN KEY ("onboardingId") REFERENCES "Onboarding"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnboardingSubmission"
ADD CONSTRAINT "OnboardingSubmission_taskId_fkey"
FOREIGN KEY ("taskId") REFERENCES "OnboardingTask"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnboardingSubmission"
ADD CONSTRAINT "OnboardingSubmission_employeeId_fkey"
FOREIGN KEY ("employeeId") REFERENCES "employee"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnboardingDocument"
ADD CONSTRAINT "OnboardingDocument_submissionId_fkey"
FOREIGN KEY ("submissionId") REFERENCES "OnboardingSubmission"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
