from pathlib import Path

from app.services.document_processor import extract_text
from app.rag.chunker import chunk_text
from app.rag.embeddings import generate_embeddings
from app.services.document_store import store_document


def ingest_document(
    file_path: str,
    title: str,
    uploaded_by: str,
    allowed_roles: list[str],
) -> int:

    path = Path(file_path)

    if not path.is_file():
        raise FileNotFoundError("Document file not found.")

    # Step 1: Extract document text.
    pages = extract_text(str(path))

    if not pages:
        raise ValueError("No readable text found in the document.")

    # Step 2: Split extracted text into chunks.
    document_chunks = []

    for page in pages:
        chunks = chunk_text(
            page["text"],
            chunk_size=1200,
            overlap=200,
        )

        for chunk in chunks:
            document_chunks.append({
                "page_number": page["page_number"],
                "content": chunk,
            })

    if not document_chunks:
        raise ValueError("Document contains no usable text.")

    # Step 3: Generate embeddings.
    texts = [
        chunk["content"]
        for chunk in document_chunks
    ]

    embeddings = generate_embeddings(texts)

    if len(embeddings) != len(document_chunks):
        raise RuntimeError("Embedding count does not match chunk count.")

    for chunk, embedding in zip(document_chunks, embeddings):
        if len(embedding) != 384:
            raise ValueError("Unexpected embedding dimensions.")

        chunk["embedding"] = embedding

    # Step 4: Store everything in Neon.
    document_id = store_document(
        title=title,
        original_filename=path.name,
        uploaded_by=uploaded_by,
        allowed_roles=allowed_roles,
        chunks=document_chunks,
    )

    return document_id