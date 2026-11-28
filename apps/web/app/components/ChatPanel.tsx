// apps/web/app/components/ChatPanel.tsx
"use client";

import { useState, useRef, useEffect } from "react";
import { isTutorResponse, runActions, type UIMessage } from "@aict/services/orchestrator";
import type { HostCapabilities } from "@aict/services/orchestrator";

type ChatMessage = UIMessage & { id: string };

interface ChatPanelProps {
  host: HostCapabilities;
  contextBuilder: () => any;
  onTestResult?: (result: any) => void;
  pendingInput?: string;
  onPendingInputConsumed?: () => void;
}

export function ChatPanel({ host, contextBuilder, onTestResult, pendingInput, onPendingInputConsumed }: ChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (pendingInput) {
      setInput(pendingInput);
      onPendingInputConsumed?.();
      textareaRef.current?.focus();
    }
  }, [pendingInput]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const appendMessage = (msg: UIMessage) => {
    setMessages(prev => [...prev, { ...msg, id: crypto.randomUUID() }]);
  };

  const handleSend = async () => {
    if (!input.trim() || isLoading) return;

    const userText = input.trim();
    setInput("");
    appendMessage({ type: "user", text: userText });
    setIsLoading(true);

    try {
      // 1) Build context for model
      const context = contextBuilder();

      // 2) Call tutor API
      const res = await fetch("/api/tutor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userText, context })
      });

      if (!res.ok) {
        throw new Error(`API error: ${res.status}`);
      }

      const modelJson = await res.json();

      // 3) Validate response shape
      if (!isTutorResponse(modelJson)) {
        appendMessage({
          type: "assistant",
          text: "I didn't understand that response format. Let's try again with a simpler question."
        });
        return;
      }

      // 4) Display UI messages
      for (const msg of modelJson.ui_messages || []) {
        appendMessage(msg);
      }

      // 5) Execute actions (write files, run tests, etc.)
      const outputs = await runActions(modelJson, host);

      // 6) If tests ran, notify parent
      if (outputs.test_result && onTestResult) {
        onTestResult(outputs.test_result);
      }

      // 7) Show hint indicator if present
      if (modelJson.hint) {
        const hintEmoji = { 1: "🟡", 2: "🟠", 3: "🔴" }[modelJson.hint.level as 1 | 2 | 3] || "💡";
        appendMessage({
          type: "system",
          text: `${hintEmoji} Hint level ${modelJson.hint.level} provided`
        });
      }

    } catch (error) {
      console.error("Chat error:", error);
      appendMessage({
        type: "system",
        text: "Something went wrong. Please try again."
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div className="flex flex-col h-full bg-gray-50 dark:bg-gray-900 transition-colors">
      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {messages.map(msg => (
          <div
            key={msg.id}
            className={`flex ${msg.type === "user" ? "justify-end" : "justify-start"}`}
          >
            <div
              className={`max-w-[80%] rounded-lg px-4 py-2 transition-colors ${
                msg.type === "user"
                  ? "bg-blue-600 text-white"
                  : msg.type === "system"
                  ? "bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 text-sm italic"
                  : "bg-white dark:bg-gray-800 text-gray-900 dark:text-white shadow-sm border border-gray-200 dark:border-gray-700"
              }`}
            >
              <p className="whitespace-pre-wrap">{msg.text}</p>
            </div>
          </div>
        ))}
        {isLoading && (
          <div className="flex justify-start">
            <div className="bg-white dark:bg-gray-800 rounded-lg px-4 py-2 shadow-sm border border-gray-200 dark:border-gray-700 transition-colors">
              <div className="flex space-x-2">
                <div className="w-2 h-2 bg-gray-400 dark:bg-gray-500 rounded-full animate-bounce" />
                <div className="w-2 h-2 bg-gray-400 dark:bg-gray-500 rounded-full animate-bounce delay-100" />
                <div className="w-2 h-2 bg-gray-400 dark:bg-gray-500 rounded-full animate-bounce delay-200" />
              </div>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <div className="border-t border-gray-300 dark:border-gray-700 p-4 bg-white dark:bg-gray-800 transition-colors">
        <div className="flex gap-2">
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask for help or describe what you want to do..."
            disabled={isLoading}
            className="flex-1 resize-none border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-gray-900 dark:text-white rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-gray-100 dark:disabled:bg-gray-800 transition-colors placeholder:text-gray-500 dark:placeholder:text-gray-400"
            rows={2}
          />
          <button
            onClick={handleSend}
            disabled={isLoading || !input.trim()}
            className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-gray-400 dark:disabled:bg-gray-700 disabled:cursor-not-allowed font-medium transition-colors"
          >
            Send
          </button>
        </div>
        <p className="text-xs text-gray-500 dark:text-gray-400 mt-2 transition-colors">
          Press Enter to send, Shift+Enter for new line
        </p>
      </div>
    </div>
  );
}