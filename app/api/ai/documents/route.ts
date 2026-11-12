
import { NextRequest, NextResponse } from "next/server";

const AI_SERVICE_URL = (
  process.env.AI_SERVICE_URL || "http://localhost:4003"
).replace(/\/$/, "");

export async function GET(request: NextRequest) {
  try {
    const cookie = request.headers.get("cookie");

    if (!cookie) {
      return NextResponse.json(
        { detail: "Authentication required." },
        { status: 401 }
      );
    }

    const upstream = await fetch(
      `${AI_SERVICE_URL}/api/documents/`,
      {
        method: "GET",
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
    console.error("Document listing failed:", error);

    return NextResponse.json(
      { detail: "Could not retrieve documents." },
      { status: 502 }
    );
  }
}


export async function POST(request: NextRequest) {
  try {
    const cookie = request.headers.get("cookie");

    if (!cookie) {
      return NextResponse.json(
        { detail: "Authentication required." },
        { status: 401 }
      );
    }

    const formData = await request.formData();

    const upstream = await fetch(
      `${AI_SERVICE_URL}/api/documents/upload`,
      {
        method: "POST",
        headers: {
          Cookie: cookie,
        },
        body: formData,
        cache: "no-store",
        signal: AbortSignal.timeout(120000),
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
    console.error("Document upload failed:", error);

    return NextResponse.json(
      { detail: "Could not upload document." },
      { status: 502 }
    );
  }
}
