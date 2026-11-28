"use client";

import { useState } from "react";

interface AITutorHelperProps {
  onAskForHint: (level: 1 | 2 | 3) => void;
  onAskQuestion: (question: string) => void;
}

export function AITutorHelper({ onAskForHint: _, onAskQuestion }: AITutorHelperProps) {
  const [isCollapsed, setIsCollapsed] = useState(false);

  const quickQuestions = [
    "I'm stuck, can you give me a hint?",
    "I need more help with this",
    "Show me a more direct hint",
    "Can you explain the key concept?",
    "What am I doing wrong?",
  ];

  return (
    <div>
      <button
        onClick={() => setIsCollapsed(!isCollapsed)}
        className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 hover:bg-blue-200 dark:hover:bg-blue-900/60 border border-blue-200 dark:border-blue-700 transition-colors"
      >
        <span>Suggested questions</span>
        <svg
          width="10" height="10" viewBox="0 0 10 10" fill="none"
          stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
          style={{ transition: 'transform 0.2s', transform: isCollapsed ? 'rotate(-90deg)' : 'rotate(0deg)' }}
        >
          <polyline points="2,3 5,7 8,3" />
        </svg>
      </button>

      {!isCollapsed && (
        <div className="mt-2 space-y-1.5">
          {quickQuestions.map((q, index) => (
            <button
              key={index}
              onClick={() => onAskQuestion(q)}
              className="w-full text-left px-2.5 py-1.5 text-xs bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-200 border border-gray-200 dark:border-gray-700 rounded hover:border-blue-300 dark:hover:border-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 transition-colors"
            >
              {q}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
