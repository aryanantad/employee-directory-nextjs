"use client";

import { useState, type ReactNode } from "react";
import AIChat from "./AIChat";

function Icon({
  children,
  size = 22,
}: {
  children: ReactNode;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

const ChatIcon = () => (
  <Icon>
    <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12Z" />
    <path d="M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01" />
  </Icon>
);

const CloseIcon = ({ size = 20 }: { size?: number }) => (
  <Icon size={size}>
    <path d="M6 6l12 12M18 6 6 18" />
  </Icon>
);

const SparkIcon = () => (
  <Icon size={18}>
    <path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8L12 3Z" />
    <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15Z" />
  </Icon>
);

export default function FloatingAIChat() {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      {isOpen && (
        <div
          id="ai-chat-panel"
          role="dialog"
          aria-label="HR Policy Assistant"
          className="chat-panel"
        >
          <div className="chat-panel-header">
            <div className="chat-panel-title">
              <span className="chat-panel-mark">
                <SparkIcon />
              </span>
              <strong>HR Policy Assistant</strong>
            </div>

            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Close chatbot"
              className="chat-close"
            >
              <CloseIcon />
            </button>
          </div>

          <div className="chat-body">
            <AIChat />
          </div>
        </div>
      )}

      <button
        id="chatbot-launcher"
        type="button"
        onClick={() => setIsOpen((current) => !current)}
        aria-label={isOpen ? "Close HR Policy Assistant" : "Open HR Policy Assistant"}
        aria-expanded={isOpen}
        aria-controls="ai-chat-panel"
        title="HR Policy Assistant"
        className="chat-launcher"
      >
        {isOpen ? <CloseIcon size={24} /> : <ChatIcon />}
      </button>
    </>
  );
}
