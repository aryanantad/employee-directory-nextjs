import { createWorker } from "tesseract.js";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import { createCanvas } from "@napi-rs/canvas";

const MAX_PDF_PAGES = 10;
const MAX_OCR_TEXT_LENGTH = 100000;
const PDF_RENDER_SCALE = 2;

export interface OnboardingOCRResult {
  status: "completed" | "failed";
  text: string | null;
  error: string | null;
  completedAt: Date;
}

async function extractImageText(
  buffer: Buffer,
  worker: Awaited<ReturnType<typeof createWorker>>,
): Promise<string> {
  const result = await worker.recognize(buffer);
  return result.data.text.trim();
}

async function extractPdfText(
  buffer: Buffer,
  worker: Awaited<ReturnType<typeof createWorker>>,
): Promise<string> {
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
  });

  const pdf = await loadingTask.promise;

  try {
    if (pdf.numPages > MAX_PDF_PAGES) {
      throw new Error(
        `PDF contains ${pdf.numPages} pages. OCR is limited to ${MAX_PDF_PAGES} pages.`,
      );
    }

    const extractedPages: string[] = [];

    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({
        scale: PDF_RENDER_SCALE,
      });

      const width = Math.ceil(viewport.width);
      const height = Math.ceil(viewport.height);

      const canvas = createCanvas(width, height);
      const context = canvas.getContext("2d");

      await page.render({
        canvas: canvas as unknown as HTMLCanvasElement,
        canvasContext: context as unknown as CanvasRenderingContext2D,
        viewport,
      }).promise;

      const imageBuffer = canvas.toBuffer("image/png");
      const result = await worker.recognize(imageBuffer);

      extractedPages.push(
        `Page ${pageNumber}:\n${result.data.text.trim()}`,
      );

      page.cleanup();
    }

    return extractedPages.join("\n\n").trim();
  } finally {
    await loadingTask.destroy();
  }
}

export async function extractOnboardingText(
  buffer: Buffer,
  mimeType: string,
): Promise<OnboardingOCRResult> {
  let worker: Awaited<ReturnType<typeof createWorker>> | null = null;

  try {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      throw new Error("The uploaded document is empty.");
    }

    if (
      mimeType !== "application/pdf" &&
      mimeType !== "image/jpeg" &&
      mimeType !== "image/png"
    ) {
      throw new Error("Unsupported document format for OCR.");
    }

    worker = await createWorker("eng");

    let text: string;

    if (mimeType === "application/pdf") {
      text = await extractPdfText(buffer, worker);
    } else {
      text = await extractImageText(buffer, worker);
    }

    return {
      status: "completed",
      text: text.slice(0, MAX_OCR_TEXT_LENGTH) || null,
      error: null,
      completedAt: new Date(),
    };
  } catch (error) {
    console.error("Onboarding OCR failed:", error);

    return {
      status: "failed",
      text: null,
      error:
        error instanceof Error
          ? error.message.slice(0, 1000)
          : "OCR processing failed.",
      completedAt: new Date(),
    };
  } finally {
    if (worker) {
      await worker.terminate().catch((error: unknown) => {
        console.error("Could not terminate OCR worker:", error);
      });
    }
  }
}
