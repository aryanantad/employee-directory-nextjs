from pathlib import Path

import pymupdf


def extract_text(file_path: str) -> list[dict]:
    """
    Extract text from PDF or TXT files.

    Returns a list containing page number and extracted text.
    """

    path = Path(file_path)
    extension = path.suffix.lower()

    if extension == ".pdf":
        pages = []

        with pymupdf.open(file_path) as document:
            for page_number, page in enumerate(document, start=1):
                text = page.get_text("text").strip()

                if text:
                    pages.append({
                        "page_number": page_number,
                        "text": text,
                    })

        return pages

    if extension == ".txt":
        text = path.read_text(encoding="utf-8").strip()

        return [{
            "page_number": None,
            "text": text,
        }]

    raise ValueError("Only PDF and TXT files are supported.")