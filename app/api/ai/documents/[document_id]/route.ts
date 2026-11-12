
import { NextRequest, NextResponse } from "next/server";

const AI_SERVICE_URL = (
  process.env.AI_SERVICE_URL || "http://localhost:4003"
).replace(/\/$/, "");

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ document_id: string }> }
) {
  try {
    const cookie = request.headers.get("cookie");

    if (!cookie) {
      return NextResponse.json(
        { detail: "Authentication required." },
        { status: 401 }
      );
    }

    const { document_id } = await params;

    if (!/^[1-9]\d*$/.test(document_id)) {
      return NextResponse.json(
        { detail: "Invalid document ID." },
        { status: 400 }
      );
    }

    const upstream = await fetch(
      `${AI_SERVICE_URL}/api/documents/${document_id}`,
      {
        method: "DELETE",
        headers: {
          Cookie: cookie,
        },
        cache: "no-store",
        signal: AbortSignal.timeout(30000),
      }
    );

    const data = await upstream.json().catch(() => ({
      detail: "Invalid response from AI Service.",
    }));

    return NextResponse.json(data, {
      status: upstream.status,
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Document deletion failed:", error);

    return NextResponse.json(
      { detail: "Could not deactivate document." },
      { status: 502 }
    );
  }
}
