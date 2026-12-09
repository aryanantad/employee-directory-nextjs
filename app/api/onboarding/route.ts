
import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";

const EMPLOYEE_SERVICE_URL =
  process.env.EMPLOYEE_SERVICE_URL || "http://localhost:4002";

const AUTH_SERVICE_URL =
  process.env.AUTH_SERVICE_URL || "http://localhost:4001";

type OnboardingMethod = "GET" | "PATCH";

function readCookie(cookieHeader: string, name: string): string | null {
  for (const part of cookieHeader.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;

    if (part.slice(0, separator).trim() === name) {
      try {
        return decodeURIComponent(part.slice(separator + 1).trim());
      } catch {
        return null;
      }
    }
  }

  return null;
}

function cookieValueFromSetCookie(
  setCookie: string,
  name: string,
): string | null {
  const firstPart = setCookie.split(";", 1)[0];
  const separator = firstPart.indexOf("=");

  if (separator < 0 || firstPart.slice(0, separator) !== name) {
    return null;
  }

  const value = firstPart.slice(separator + 1);

  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function replaceCookie(
  cookieHeader: string,
  name: string,
  value: string,
): string {
  const parts = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .filter((part) => {
      const separator = part.indexOf("=");
      return separator < 0 || part.slice(0, separator) !== name;
    });

  parts.push(`${name}=${encodeURIComponent(value)}`);
  return parts.join("; ");
}

async function forwardOnboardingRequest(
  request: Request,
  method: OnboardingMethod,
) {
  const user = await getAuthenticatedUser();

  if (!user) {
    return NextResponse.json(
      { message: "Please sign in first." },
      { status: 401 },
    );
  }

  try {
    let requestBody: string | undefined;
    let targetUrl = new URL(`${EMPLOYEE_SERVICE_URL}/api/onboarding`);

    if (method === "PATCH") {
      requestBody = await request.text();

      let data: { taskId?: unknown };

      try {
        data = JSON.parse(requestBody);
      } catch {
        return NextResponse.json(
          { message: "Invalid request body." },
          { status: 400 },
        );
      }

      if (typeof data.taskId !== "string" || !data.taskId.trim()) {
        return NextResponse.json(
          { message: "A valid taskId is required." },
          { status: 400 },
        );
      }

      targetUrl.pathname += `/tasks/${encodeURIComponent(data.taskId)}`;
    }

    let cookieHeader = request.headers.get("cookie") ?? "";
    let accessToken = readCookie(cookieHeader, "access_token");

    const headers = new Headers({
      "Content-Type": "application/json",
    });

    if (cookieHeader) {
      headers.set("cookie", cookieHeader);
    }

    if (accessToken) {
      headers.set("Authorization", `Bearer ${accessToken}`);
    }

    const options: RequestInit = {
      method,
      headers,
      cache: "no-store",
    };

    if (requestBody !== undefined) {
      options.body = requestBody;
    }

    let employeeResponse = await fetch(targetUrl.toString(), options);
    let refreshedCookies: string[] = [];

    if (employeeResponse.status === 401 && cookieHeader) {
      const refreshResponse = await fetch(
        `${AUTH_SERVICE_URL}/api/auth/refresh`,
        {
          method: "POST",
          headers: { cookie: cookieHeader },
          cache: "no-store",
        },
      );

      refreshedCookies = refreshResponse.headers.getSetCookie();

      if (!refreshResponse.ok) {
        const response = NextResponse.json(
          { message: "Your session has expired. Please sign in again." },
          { status: 401 },
        );

        for (const cookie of refreshedCookies) {
          response.headers.append("Set-Cookie", cookie);
        }

        return response;
      }

      let newAccessToken: string | null = null;

      for (const cookie of refreshedCookies) {
        const newAccessTokenValue = cookieValueFromSetCookie(
          cookie,
          "access_token",
        );

        if (newAccessTokenValue !== null) {
          newAccessToken = newAccessTokenValue;
        }

        const newRefreshToken = cookieValueFromSetCookie(
          cookie,
          "refresh_token",
        );

        if (newRefreshToken !== null) {
          cookieHeader = replaceCookie(
            cookieHeader,
            "refresh_token",
            newRefreshToken,
          );
        }
      }

      if (!newAccessToken) {
        return NextResponse.json(
          { message: "Token refresh did not return a new access token." },
          { status: 502 },
        );
      }

      accessToken = newAccessToken;

      cookieHeader = replaceCookie(
        cookieHeader,
        "access_token",
        newAccessToken,
      );

      const retryHeaders = new Headers(options.headers);
      retryHeaders.set("cookie", cookieHeader);
      retryHeaders.set("Authorization", `Bearer ${accessToken}`);

      employeeResponse = await fetch(targetUrl.toString(), {
        ...options,
        headers: retryHeaders,
      });
    }

    const responseBody = await employeeResponse.text();

    const response = new Response(responseBody, {
      status: employeeResponse.status,
      headers: {
        "Content-Type":
          employeeResponse.headers.get("content-type") ||
          "application/json",
      },
    });

    for (const cookie of refreshedCookies) {
      response.headers.append("Set-Cookie", cookie);
    }

    return response;
  } catch (error) {
    console.error("Onboarding Service request failed:", error);

    return NextResponse.json(
      { message: "Employee Service is unavailable. Please try again." },
      { status: 503 },
    );
  }
}

export async function GET(request: Request) {
  return forwardOnboardingRequest(request, "GET");
}

export async function PATCH(request: Request) {
  return forwardOnboardingRequest(request, "PATCH");
}
