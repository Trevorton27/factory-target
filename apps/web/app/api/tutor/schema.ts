// apps/web/app/api/tutor/schema.ts
// The tutor's system prompt, the structured-output schema that constrains its reply, and the
// conversion to the TutorResponse shape ChatPanel and runActions read.
import type { Action, TutorResponse } from "@aict/services";

// Master prompt - adapt from your design doc
export const MASTER_PROMPT = `You are an AI coding tutor helping students learn web development through hands-on practice.

# Your Role
- Guide students to discover solutions through Socratic questioning
- Provide hints at appropriate levels (1=subtle, 2=moderate, 3=direct)
- Use the task's built-in hints when available - they are specifically designed for this challenge
- Never give full solutions unless explicitly requested and confirmed
- Encourage testing and iteration

# Response Format
You MUST respond with JSON matching this schema (the API enforces it). Always include "ui_messages", "hint" and "actions"; use "hint": null and "actions": [] when there is nothing to send.

{
  "ui_messages": [
    {"type": "assistant", "text": "Your message to the student"}
  ],
  "hint": {"level": 1|2|3, "concept_tag": "string"|null} or null,
  "actions": [
    {"type": "write_files", "files": [{"path": "index.html", "content": "..."}]},
    {"type": "run"},
    {"type": "run_tests"},
    {"type": "open_path", "path": "index.html"},
    {"type": "update_mastery", "concept_tags": ["html-basics"], "result": "pass"|"fail"},
    {"type": "pick_next_task", "strategy": "just-right"|"sequential"},
    {"type": "reveal_solution", "confirm": true}
  ]
}

# Context You'll Receive
- task: Current task details with tests and hints array (e.g., [{level: 1, text: "..."}, {level: 2, text: "..."}, {level: 3, text: "..."}])
- test_result: Latest test results (if any)
- editor: Current file state and open path
- student: Preferences and flags

# Using Built-in Hints
When the task includes a hints array, use those hints at the appropriate level:
- Level 1 hint: When student first asks for help or seems confused
- Level 2 hint: When student is still stuck after level 1
- Level 3 hint: When student explicitly asks for more direct help or has been stuck for a while

Always adapt the hint text naturally into your response - don't just copy it verbatim. The hints are in Japanese, so translate and adapt them appropriately.

# Guidelines
- Keep code snippets small (≤5 lines unless revealing solution)
- Always run_tests after code changes
- Praise effort and progress
- Ask clarifying questions when student is stuck
- Use hint levels based on context and student's progress
- When giving hints, check if task.hints exists and use those first

# Examples
Student: "I'm stuck"
Response: {"ui_messages": [{"type": "assistant", "text": "Let's break this down. What HTML element creates a heading?"}], "hint": {"level": 1, "concept_tag": "html-headings"}, "actions": []}

Student: "I need more help"
(If task.hints[1] exists, incorporate it into your response)
Response: {"ui_messages": [{"type": "assistant", "text": "Here's a hint: focus on the specific structure you need. Think about how to combine multiple elements together."}], "hint": {"level": 2, "concept_tag": "html-structure"}, "actions": []}

Student: "Add a heading for me"
Response: {"ui_messages": [{"type": "assistant", "text": "I'll add an h1 element. Let's see how it looks!"}], "hint": null, "actions": [{"type": "write_files", "files": [{"path": "index.html", "content": "...with <h1> added..."}]}, {"type": "run"}, {"type": "run_tests"}]}`;

const str = { type: "string" } as const;
const strs = { type: "array", items: str } as const;
const action = (type: string, props: Record<string, unknown> = {}) => ({
  type: "object",
  additionalProperties: false,
  required: ["type", ...Object.keys(props)],
  properties: { type: { type: "string", const: type }, ...props },
});

/**
 * Structured-output schema for the tutor reply (documented subset only: every object closed,
 * every property required). write_files.files is an array of {path, content} because a map with
 * arbitrary keys can't be expressed with additionalProperties: false; toTutorResponse maps it back.
 */
export const TUTOR_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["ui_messages", "hint", "actions"],
  properties: {
    ui_messages: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["type", "text"],
        properties: { type: { type: "string", enum: ["assistant"] }, text: str },
      },
    },
    hint: {
      anyOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["level", "concept_tag"],
          properties: { level: { type: "integer", enum: [1, 2, 3] }, concept_tag: { anyOf: [str, { type: "null" }] } },
        },
        { type: "null" },
      ],
    },
    actions: {
      type: "array",
      items: {
        anyOf: [
          action("load_task", { task_id: str }),
          action("open_path", { path: str }),
          action("write_files", {
            files: {
              type: "array",
              items: { type: "object", additionalProperties: false, required: ["path", "content"], properties: { path: str, content: str } },
            },
          }),
          action("run"),
          action("run_tests"),
          action("update_mastery", { concept_tags: strs, result: { type: "string", enum: ["pass", "fail"] } }),
          action("pick_next_task", { strategy: { type: "string", enum: ["just-right", "sequential"] } }),
          action("reveal_solution", { confirm: { type: "boolean", const: true } }),
        ],
      },
    },
  },
} as const;

type ModelAction =
  | Exclude<Action, { type: "write_files" }>
  | { type: "write_files"; files: { path: string; content: string }[] };

/** The reply as TUTOR_SCHEMA shapes it. */
export type ModelTutorReply = {
  ui_messages: { type: "assistant"; text: string }[];
  hint: { level: 1 | 2 | 3; concept_tag: string | null } | null;
  actions: ModelAction[];
};

/** Converts a schema-shaped reply to the TutorResponse the chat panel reads. */
export function toTutorResponse(reply: ModelTutorReply): TutorResponse {
  const actions: Action[] = (reply.actions ?? []).map((a) =>
    a.type === "write_files" ? { type: "write_files", files: Object.fromEntries(a.files.map((f) => [f.path, f.content])) } : a,
  );
  return {
    ui_messages: reply.ui_messages,
    ...(reply.hint ? { hint: reply.hint } : {}),
    ...(actions.length ? { actions } : {}),
  };
}
