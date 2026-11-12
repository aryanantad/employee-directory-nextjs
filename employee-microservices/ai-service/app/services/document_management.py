import psycopg

from app.database import DATABASE_URL


def list_documents() -> list[dict]:
    """
    Return document metadata for the HR dashboard.
    Includes both active and inactive documents.
    """

    if not DATABASE_URL:
        raise RuntimeError("DATABASE_URL is missing.")

    with psycopg.connect(DATABASE_URL) as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                SELECT
                    id,
                    title,
                    original_filename,
                    uploaded_by,
                    allowed_roles,
                    is_active,
                    created_at
                FROM ai_documents
                ORDER BY created_at DESC;
                """
            )

            rows = cursor.fetchall()

    return [
        {
            "id": row[0],
            "title": row[1],
            "original_filename": row[2],
            "uploaded_by": row[3],
            "allowed_roles": row[4],
            "is_active": row[5],
            "created_at": row[6],
        }
        for row in rows
    ]


def deactivate_document(document_id: int) -> bool:
    """
    Soft-delete a document by marking it inactive.
    Returns False if it doesn't exist or is already inactive.
    """

    if not DATABASE_URL:
        raise RuntimeError("DATABASE_URL is missing.")

    if document_id < 1:
        raise ValueError("Invalid document ID.")

    with psycopg.connect(DATABASE_URL) as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                UPDATE ai_documents
                SET is_active = FALSE
                WHERE id = %s
                  AND is_active = TRUE
                RETURNING id;
                """,
                (document_id,),
            )

            result = cursor.fetchone()

    return result is not None