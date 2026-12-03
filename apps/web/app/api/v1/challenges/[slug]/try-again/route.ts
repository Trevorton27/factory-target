import { prisma } from "@/lib/server-db";
import { getAnthropic, MODELS } from "@/lib/ai";

const SYS = `あなたは課題作成AIです。同じ学習目標を保ちつつ、文言や識別子を小さく変えた別バージョンを作成します。
制約:
- objective と passCriteria は維持
- starter は最小限（必要なファイルのみ）
- tests は既存構造に合わせたJSON配列
- 出力はJSONのみ
{
  "title": "...(Variant)",
  "starter": { "html": "...", "css": "...", "js": "..." },
  "tests": [ ... ]
}`;

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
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
    model: MODELS.fast, max_tokens: 3000, output_config: { effort: "low" },
    system: SYS,
    messages: [{ role: "user", content: user }]
  });

  const text = res.content?.map((c: any) => c.text ?? "").join("") ?? "{}";
  let payload: any = {};
  try { payload = JSON.parse(text); } catch { payload = {}; }
  const variant = {
    title: payload.title ?? (ch.title + " (Variant)"),
    objective: ch.objective,
    passCriteria: ch.passCriteria,
    starter: payload.starter ?? ch.starter,
    tests: payload.tests ?? ch.tests
  };
  return new Response(JSON.stringify(variant), { headers: { "Content-Type": "application/json" }});
}
