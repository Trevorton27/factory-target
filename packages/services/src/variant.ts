// packages/services/src/variant.ts
import Anthropic from "@anthropic-ai/sdk";
import type { Task } from "./types";

/**
 * Variation generator: keeps grading deterministic by only changing narrative and superficial parameters.
 * Tests remain untouched. This makes variants "theme skins" of a canonical task.
 */
export interface VariantSpec {
  seed: string;
  theme: string;
  title: string;
  description: string;
  scaffold_overrides?: Record<string, string>;
  additional_hints?: { level: 1|2|3; text: string }[];
}

/**
 * Structured-output schema for the model's reply. Every object needs
 * additionalProperties: false, so scaffold_overrides is an array of
 * {filename, content} here and is turned back into a filename map below.
 */
const VARIANT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["theme", "title", "description", "scaffold_overrides", "additional_hints"],
  properties: {
    theme: { type: "string" },
    title: { type: "string" },
    description: { type: "string" },
    scaffold_overrides: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["filename", "content"],
        properties: { filename: { type: "string" }, content: { type: "string" } }
      }
    },
    additional_hints: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["level", "text"],
        properties: { level: { type: "integer", enum: [1, 2, 3] }, text: { type: "string" } }
      }
    }
  }
};

export async function generateVariantForTask(opts: {
  task: Task;
  seed: string;
  anthropic: Anthropic;
  /** Model id, chosen by the caller (an AI Gateway alias such as vmc/tutor-fast). */
  model: string;
}): Promise<VariantSpec> {
  const { task, seed, anthropic, model } = opts;

  const sys = `You rewrite web dev coding challenges without changing their testable requirements.
- Keep HTML/CSS/JS objectives identical.
- Only change the story/theme, names, and copy.
- Provide optional starter code comments that fit the theme.
- Do not include full solutions.
- Return strictly JSON with keys: theme, title, description, scaffold_overrides (array of {filename,content}), additional_hints (array of {level,text}).`;

  const user = {
    seed,
    task: {
      id: task.id,
      title: task.title,
      description: task.description,
      prompt: task.prompt,
      scaffold: task.scaffold,
      tests: task.tests?.map(t => ({ id: t.id, code: t.code })) ?? [],
      hints: task.hints?.slice(0,3) ?? []
    }
  };

  const msg = await anthropic.messages.create({
    model,
    // A ceiling, not a cost: the fast model thinks before answering, and complete
    // replies at low effort measured 785-846 tokens, so 700 truncated every one.
    max_tokens: 4000,
    output_config: { effort: "low", format: { type: "json_schema", schema: VARIANT_SCHEMA } },
    system: sys,
    messages: [{
      role: "user",
      content: [
        { type: "text", text: "Create a light variation (new theme) for the given task. Keep requirements the same. JSON only." },
        { type: "text", text: JSON.stringify(user) }
      ]
    }]
  });

  // Models that think return a thinking block before the answer, so read every
  // text block rather than content[0].
  const text = msg.content
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("");
  // Fallback: return minimal pass-through variant
  const passThrough: VariantSpec = {
    seed,
    theme: "original",
    title: task.title,
    description: task.description,
    scaffold_overrides: {},
    additional_hints: []
  };
  // A reply cut off at max_tokens is incomplete JSON; say so instead of failing silently.
  if (msg.stop_reason === "max_tokens") {
    console.warn(`generateVariantForTask: reply for ${task.id} stopped at max_tokens; returning the original task`);
    return passThrough;
  }
  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    return passThrough;
  }

  // Defensive shaping
  const spec: VariantSpec = {
    seed,
    theme: String(parsed.theme || "custom"),
    title: String(parsed.title || task.title),
    description: String(parsed.description || task.description),
    scaffold_overrides: Array.isArray(parsed.scaffold_overrides)
      ? Object.fromEntries(parsed.scaffold_overrides
        .filter((o:any) => o && typeof o.filename === "string" && typeof o.content === "string")
        .map((o:any) => [o.filename, o.content]))
      : {},
    additional_hints: Array.isArray(parsed.additional_hints) ? parsed.additional_hints
      .filter((h:any) => h && (h.level===1||h.level===2||h.level===3) && typeof h.text==="string")
      : []
  };

  return spec;
}