from app.database import DATABASE_URL
from pgvector.psycopg import register_vector
import psycopg


def store_document(
    title: str,
    original_filename: str,
    uploaded_by: str,
    allowed_roles: list[str],
    chunks: list[dict],
) -> int:

    if not DATABASE_URL:
        raise RuntimeError("DATABASE_URL is missing.")

    valid_roles = {"employee", "manager", "hr"}

    if not allowed_roles or not set(allowed_roles).issubset(valid_roles):
        raise ValueError("Invalid document access roles.")

    if not chunks:
        raise ValueError("Document has no chunks to store.")

    with psycopg.connect(DATABASE_URL) as connection:
        register_vector(connection)

        with connection.cursor() as cursor:

            cursor.execute(
                """
                INSERT INTO ai_documents (
                    title,
                    original_filename,
                    uploaded_by,
                    allowed_roles
                )
                VALUES (%s, %s, %s, %s)
                RETURNING id;
                """,
                (
                    title,
                    original_filename,
                    uploaded_by,
                    allowed_roles,
                ),
            )

            document_id = cursor.fetchone()[0]

            for index, chunk in enumerate(chunks):

                cursor.execute(
                    """
                    INSERT INTO ai_document_chunks (
                        document_id,
                        chunk_index,
                        page_number,
                        content,
                        embedding
                    )
                    VALUES (%s, %s, %s, %s, %s);
                    """,
                    (
                        document_id,
                        index,
                        chunk["page_number"],
                        chunk["content"],
                        chunk["embedding"],
                    ),
                )

        connection.commit()

    return document_id