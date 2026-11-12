
import logging

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.auth import get_current_user
from app.services.rag_service import answer_policy_question


logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/api/chat",
    tags=["AI Chat"],
)


class ChatRequest(BaseModel):
    question: str = Field(
        min_length=1,
        max_length=1000,
    )


@router.post("/")
def chat(
    request: ChatRequest,
    authenticated_user: dict = Depends(get_current_user),
):
    try:
        result = answer_policy_question(
            question=request.question,
            user_role=authenticated_user["role"],
        )

        return result

    except ValueError as error:
        raise HTTPException(
            status_code=400,
            detail=str(error),
        )

    except Exception:
        logger.exception(
            "Unexpected error while processing AI chat request."
        )

        raise HTTPException(
            status_code=500,
            detail="AI assistant encountered an internal error.",
        )
