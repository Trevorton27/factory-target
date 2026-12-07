import { prisma } from "@/lib/server-db";
import { getAnthropic, MODELS } from "@/lib/ai";
import { getSessionUserId } from "@/lib/session";

const SYS = `あなたは課題作成AIです。同じ学習目標を保ちつつ、文言や識別子を小さく変えた別バージョンを作成します。
制約:
- objective と passCriteria は維持
- starter は最小限（必要なファイルのみ。不要なファイルは空文字列）
- tests は変更しない（元の tests をそのまま使うので出力しない）
- 出力はJSONのみ
{
  "title": "...(Variant)",
  "starter": { "html": "...", "css": "...", "js": "..." }
}`;

// Structured-output schema: the model rewrites only the title and starter files.
// Tests are always the challenge's own, so /api/eval never sees model-written tests.
const TRY_AGAIN_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["title", "starter"],
  properties: {
    title: { type: "string" },
    starter: {
      type: "object",
      additionalProperties: false,
      required: ["html", "css", "js"],
      properties: { html: { type: "string" }, css: { type: "string" }, js: { type: "string" } }
    }
  }
};

/** The string fields of a JSON object (e.g. the files in a starter), optionally only non-empty ones. */
function stringFields(value: unknown, { nonEmpty = false } = {}): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (e): e is [string, string] => typeof e[1] === "string" && (!nonEmpty || e[1].trim() !== "")
    )
  );
}

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const userId = await getSessionUserId(req);
  if (!userId) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { slug } = await params;
  const { difficulty = "same" } = await req.json();
  const ch = await prisma.challenge.findUnique({
    where: { slug },
    select: { title:true, objective:true, passCriteria:true, starter:true, tests:true, paramsSchema:true }
  });
  if (!ch) return new Response("Not found", { status: 404 });

  const user = JSON.stringify({
    title: ch.title, objective: ch.objective, passCriteria: ch.passCriteria,
    starter: ch.starter, tests: ch.tests, paramsSchema: ch.paramsSchema, difficulty
  });

  const anthropic = await getAnthropic();
  const res = await anthropic.messages.create({
    // Live replies measured 773-1193 output tokens (up to 594 thinking); 700 truncated every one.
    model: MODELS.fast, max_tokens: 3000,
    output_config: { effort: "low", format: { type: "json_schema", schema: TRY_AGAIN_SCHEMA } },
    system: SYS,
    messages: [{ role: "user", content: user }]
  });

  const text = res.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
  let payload: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) payload = { ...parsed };
  } catch (err) {
    // Schema-constrained replies only fail to parse when cut off or refused.
    console.warn(`try-again: unparseable reply for ${slug} (stop_reason ${res.stop_reason}): ${String(err)}`);
  }
  const variant = {
    title: typeof payload.title === "string" && payload.title ? payload.title : ch.title + " (Variant)",
    objective: ch.objective,
    passCriteria: ch.passCriteria,
    // Original files stay as they are; the model's non-empty files replace them.
    starter: { ...stringFields(ch.starter), ...stringFields(payload.starter, { nonEmpty: true }) },
    tests: ch.tests
  };
  return new Response(JSON.stringify(variant), { headers: { "Content-Type": "application/json" }});
}
