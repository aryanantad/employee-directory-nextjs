
import psycopg
from pgvector import Vector
from pgvector.psycopg import register_vector

from app.database import DATABASE_URL
from app.rag.embeddings import generate_embedding


def retrieve_relevant_chunks(
    question: str,
    user_role: str,
    limit: int = 5,
    max_distance: float = 0.65,
) -> list[dict]:

    valid_roles = {"employee", "manager", "hr"}

    if user_role not in valid_roles:
        raise ValueError("Invalid user role.")

    if not question.strip():
        raise ValueError("Question cannot be empty.")

    if not 1 <= limit <= 10:
        raise ValueError("Limit must be between 1 and 10.")

    if not DATABASE_URL:
        raise RuntimeError("DATABASE_URL is missing.")

    # Step 1: Generate an embedding for the question.
    question_embedding = generate_embedding(question)

    # Step 2: Convert the embedding into pgvector's Vector type.
    vector_embedding = Vector(question_embedding)

    # Step 3: Retrieve the most relevant accessible chunks.
    with psycopg.connect(DATABASE_URL) as connection:
        register_vector(connection)

        with connection.cursor() as cursor:
            cursor.execute(
                """
                SELECT
                    d.id,
                    d.title,
                    c.page_number,
                    c.content,
                    c.embedding <=> %s AS distance
                FROM ai_document_chunks AS c
                JOIN ai_documents AS d
                    ON d.id = c.document_id
                WHERE
                    d.is_active = TRUE
                    AND %s = ANY(d.allowed_roles)
                ORDER BY c.embedding <=> %s
                LIMIT %s;
                """,
                (
                    vector_embedding,
                    user_role,
                    vector_embedding,
                    limit,
                ),
            )

            rows = cursor.fetchall()

    # Step 4: Return retrieved document information.
    return [
    {
        "document_id": row[0],
        "document_title": row[1],
        "page_number": row[2],
        "content": row[3],
        "distance": float(row[4]),
    }
    for row in rows
    if float(row[4]) <= max_distance
]
