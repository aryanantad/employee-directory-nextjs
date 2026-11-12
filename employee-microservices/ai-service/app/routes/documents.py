from pathlib import Path
from tempfile import NamedTemporaryFile

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

from app.auth import get_current_user
from app.services.ingestion import ingest_document
from app.services.document_management import (
    list_documents,
    deactivate_document,
)


router = APIRouter(
    prefix="/api/documents",
    tags=["HR Document Management"],
)


UPLOAD_DIR = Path("documents/uploads")
ALLOWED_EXTENSIONS = {".pdf", ".txt"}
MAX_FILE_SIZE = 10 * 1024 * 1024  # 10 MB


def require_hr(authenticated_user: dict = Depends(get_current_user)):
    if authenticated_user["role"] != "hr":
        raise HTTPException(
            status_code=403,
            detail="Only HR users can manage policy documents.",
        )

    return authenticated_user


@router.post("/upload")
async def upload_document(
    file: UploadFile = File(...),
    title: str = Form(..., min_length=1, max_length=200),
    allowed_roles: list[str] = Form(...),
    authenticated_user: dict = Depends(require_hr),
):
    extension = Path(file.filename or "").suffix.lower()

    if extension not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail="Only PDF and TXT files are supported.",
        )

    valid_roles = {"employee", "manager", "hr"}

    if (
        not allowed_roles
        or len(allowed_roles) != len(set(allowed_roles))
        or not set(allowed_roles).issubset(valid_roles)
    ):
        raise HTTPException(
            status_code=400,
            detail="Invalid document access roles.",
        )

    clean_title = title.strip()

    if not clean_title:
        raise HTTPException(
            status_code=400,
            detail="Document title cannot be empty.",
        )

    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

    temporary_path = None

    try:
        with NamedTemporaryFile(
            mode="wb",
            suffix=extension,
            dir=UPLOAD_DIR,
            delete=False,
        ) as temporary_file:

            temporary_path = Path(temporary_file.name)

            total_size = 0

            while True:
                content = await file.read(1024 * 1024)

                if not content:
                    break

                total_size += len(content)

                if total_size > MAX_FILE_SIZE:
                    raise HTTPException(
                        status_code=413,
                        detail="File size cannot exceed 10 MB.",
                    )

                temporary_file.write(content)

        if total_size == 0:
            raise HTTPException(
                status_code=400,
                detail="Uploaded file is empty.",
            )

        document_id = ingest_document(
            file_path=str(temporary_path),
            title=clean_title,
            uploaded_by=authenticated_user["email"],
            allowed_roles=allowed_roles,
        )

        return {
            "message": "Document uploaded and indexed successfully.",
            "document_id": document_id,
            "title": clean_title,
            "allowed_roles": allowed_roles,
        }

    except HTTPException:
        raise

    except ValueError as error:
        raise HTTPException(
            status_code=400,
            detail=str(error),
        )

    except Exception:
        raise HTTPException(
            status_code=500,
            detail="Document processing failed.",
        )

    finally:
        await file.close()

        if temporary_path and temporary_path.exists():
            temporary_path.unlink()


@router.get("/")
def get_documents(
    authenticated_user: dict = Depends(require_hr),
):
    try:
        return list_documents()

    except Exception:
        raise HTTPException(
            status_code=500,
            detail="Could not retrieve documents.",
        )


@router.delete("/{document_id}")
def delete_document(
    document_id: int,
    authenticated_user: dict = Depends(require_hr),
):
    try:
        deactivated = deactivate_document(document_id)

        if not deactivated:
            raise HTTPException(
                status_code=404,
                detail="Document not found or already inactive.",
            )

        return {
            "message": "Document deactivated successfully.",
            "document_id": document_id,
        }

    except HTTPException:
        raise

    except Exception:
        raise HTTPException(
            status_code=500,
            detail="Could not deactivate document.",
        )