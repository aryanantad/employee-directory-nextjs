
import os

import requests
from dotenv import load_dotenv
from fastapi import HTTPException, Request


load_dotenv()

AUTH_SERVICE_URL = os.getenv(
    "AUTH_SERVICE_URL",
    "http://localhost:4001",
).rstrip("/")

AUTH_COOKIE_NAME = "auth_session"

VALID_ROLES = {"employee", "manager", "hr"}


def get_current_user(request: Request) -> dict:
    """
    Validate the user's session through the Auth Service.
    Never trust a role supplied by the client.
    """

    session_token = request.cookies.get(AUTH_COOKIE_NAME)

    if not session_token:
        raise HTTPException(
            status_code=401,
            detail="Authentication required.",
        )

    try:
        response = requests.get(
            f"{AUTH_SERVICE_URL}/api/auth/me",
            cookies={AUTH_COOKIE_NAME: session_token},
            timeout=5,
        )

    except requests.RequestException:
        raise HTTPException(
            status_code=503,
            detail="Authentication service is unavailable.",
        )

    if response.status_code == 401:
        raise HTTPException(
            status_code=401,
            detail="Session is invalid or expired.",
        )

    if response.status_code != 200:
        raise HTTPException(
            status_code=502,
            detail="Could not verify authentication.",
        )

    try:
        data = response.json()
        user = data.get("user", {})

        email = user.get("email")
        role = user.get("role")

    except (ValueError, AttributeError):
        raise HTTPException(
            status_code=502,
            detail="Invalid authentication response.",
        )

    if (
        data.get("authenticated") is not True
        or not isinstance(email, str)
        or not isinstance(role, str)
        or role not in VALID_ROLES
    ):
        raise HTTPException(
            status_code=401,
            detail="Invalid authentication information.",
        )

    return {
        "email": email,
        "role": role,
    }
