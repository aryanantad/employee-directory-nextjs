
"use client";

import { FormEvent, useState } from "react";

type ChatSource = {
  document_id: number;
  document_title: string;
  page_number: number | null;
};

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
  sources?: ChatSource[];
};

export default function AIChat() {
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedQuestion = question.trim();

    if (!trimmedQuestion || loading) {
      return;
    }

    setMessages((previous) => [
      ...previous,
      {
        role: "user",
        content: trimmedQuestion,
      },
    ]);

    setQuestion("");
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/ai/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({
          question: trimmedQuestion,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.detail ||
            "Could not get an answer from the AI Assistant."
        );
      }

      setMessages((previous) => [
        ...previous,
        {
          role: "assistant",
          content: data.answer || "No answer was returned.",
          sources: Array.isArray(data.sources)
            ? data.sources
            : [],
        },
      ]);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <section
      id="ai-assistant"
      className="directory-panel ai-chat-panel"
    >
      <div className="directory-panel-header">
        <div>
          <span className="directory-panel-label">
            AI Powered Support
          </span>

          <h2>HR Policy Assistant</h2>

          <p>
            Ask questions about company policies and get answers
            from available HR documents.
          </p>
        </div>
      </div>

      <div
        className="ai-chat-messages"
        aria-live="polite"
        aria-relevant="additions"
      >
        {messages.length === 0 && (
          <div className="ai-chat-welcome">
            <span aria-hidden="true">*</span>

            <h3>How can I help you?</h3>

            <p>
              Ask me about leave policies, attendance rules,
              or other company policy documents.
            </p>
          </div>
        )}

        {messages.map((message, index) => (
          <article
            key={`${message.role}-${index}`}
            className={`ai-chat-message ai-chat-${message.role}`}
          >
            <strong>
              {message.role === "user"
                ? "You"
                : "HR Policy Assistant"}
            </strong>

            <p>{message.content}</p>

            {message.sources && message.sources.length > 0 && (
              <div className="ai-chat-sources">
                <strong>Sources</strong>

                {message.sources.map((source, sourceIndex) => (
                  <div
                    key={`${source.document_id}-${sourceIndex}`}
                  >
                    <span>{source.document_title}</span>

                    {source.page_number !== null && (
                      <span> - Page {source.page_number}</span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </article>
        ))}

        {loading && (
          <div className="ai-chat-loading" role="status">
            <span className="ai-chat-spinner" />

            <span>
              Searching company policies and preparing your answer...
            </span>
          </div>
        )}
      </div>

      {error && (
        <p className="ai-chat-error" role="alert">
          {error}
        </p>
      )}

      <form
        className="ai-chat-form"
        onSubmit={handleSubmit}
      >
        <input
          type="text"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="Ask a question about company policies..."
          maxLength={1000}
          disabled={loading}
          aria-label="Ask the HR Policy Assistant"
        />

        <button
          type="submit"
          disabled={loading || !question.trim()}
        >
          {loading ? "Thinking..." : "Ask"}
        </button>
      </form>

      <p className="ai-chat-disclaimer">
        Answers are based on available company policy documents.
      </p>
    </section>
  );
}
