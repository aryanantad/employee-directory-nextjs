
from app.rag.retriever import retrieve_relevant_chunks
from app.rag.prompt_builder import build_rag_prompt
from app.services.llm_service import generate_answer


def build_general_prompt(question: str) -> str:
    """
    Build a prompt for general questions when no relevant
    company policy information is available.
    """

    return f"""
You are a helpful AI assistant integrated into an Employee
Directory application.

Answer the user's question clearly, accurately, and helpfully.

IMPORTANT RULES:
1. Answer general knowledge, educational, technical,
   programming, and everyday questions whenever possible.
2. Do not invent company-specific policies, employee records,
   attendance information, leave balances, or payroll details.
3. If the user asks for private or live employee information,
   explain that you cannot access that information unless it
   is provided by the authenticated application.
4. If you are uncertain, say so instead of making up facts.
5. Keep the response professional and easy to understand.
6. Do not claim that general knowledge is an official company policy.

USER QUESTION:
{question}

ANSWER:
""".strip()


def answer_policy_question(
    question: str,
    user_role: str,
) -> dict:

    if not question or not question.strip():
        raise ValueError("Question cannot be empty.")

    # Step 1: Retrieve documents accessible to this user's role.
    retrieved_chunks = retrieve_relevant_chunks(
        question=question,
        user_role=user_role,
        limit=5,
    )

    # Step 2: Generate an answer using the retrieved documents.
    if retrieved_chunks:

        prompt = build_rag_prompt(
            question=question,
            retrieved_chunks=retrieved_chunks,
        )

        answer = generate_answer(prompt)

        # Prepare document source citations.
        sources = []
        seen_sources = set()

        for chunk in retrieved_chunks:
            source = {
                "document_id": chunk["document_id"],
                "document_title": chunk["document_title"],
                "page_number": chunk["page_number"],
            }

            source_key = (
                source["document_id"],
                source["page_number"],
            )

            if source_key not in seen_sources:
                sources.append(source)
                seen_sources.add(source_key)

        return {
            "answer": answer,
            "sources": sources,
        }

    # Step 3: No document chunks were retrieved.
    # Answer using general knowledge from the local Qwen model.
    general_prompt = build_general_prompt(question)

    general_answer = generate_answer(general_prompt)

    return {
    "answer": general_answer,
    "sources": [],
}
