
import { NextRequest, NextResponse } from "next/server";

const AI_SERVICE_URL = (
  process.env.AI_SERVICE_URL || "http://localhost:4003"
).replace(/\/$/, "");

export async function POST(request: NextRequest) {
  try {
    const cookie = request.headers.get("cookie");

    if (!cookie) {
      return NextResponse.json(
        { detail: "Authentication required." },
        { status: 401 }
      );
    }

    const body = await request.json();

    const upstream = await fetch(
      `${AI_SERVICE_URL}/api/chat/`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookie,
        },
        body: JSON.stringify({
          question: body.question,
        }),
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
    console.error("AI chat request failed:", error);

    return NextResponse.json(
      { detail: "Could not connect to the AI Assistant." },
      { status: 502 }
    );
  }
}
