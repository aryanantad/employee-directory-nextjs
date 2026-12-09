-- Add OCR metadata to onboarding documents.
ALTER TABLE "OnboardingDocument"
ADD COLUMN "ocrStatus" TEXT NOT NULL DEFAULT 'pending',
ADD COLUMN "ocrText" TEXT,
ADD COLUMN "ocrError" TEXT,
ADD COLUMN "ocrCompletedAt" TIMESTAMP(3);
