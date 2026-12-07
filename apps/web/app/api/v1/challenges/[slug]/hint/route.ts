import { prisma } from "@/lib/server-db";
import { getAnthropic, MODELS } from "@/lib/ai";
import { getSessionUserId } from "@/lib/session";

const SYS = `あなたは初学者向けWeb開発の講師AIです。常に日本語（丁寧体）で回答します。
目的: 学習者が自分で解けるように【段階的ヒント】を提示してください。正解コードは出しません。
原則:
- まず「何を確認すべきか」を1文
- 次に「方向性のヒント」を2〜3個、箇条書きで短く
- 最後に「最小の例」を1〜2行の疑似タグ名・API名レベルで示す（完成コードは不可）
- objective と passCriteria に沿って不足点だけ指摘
出力は日本語。完成コードや長いコードブロックは出さない`;

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const userId = await getSessionUserId(req);
  if (!userId) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { slug } = await params;
  const { files, lastTestResult, level = 1 } = await req.json();
  const ch = await prisma.challenge.findUnique({
    where: { slug },
    include: { hintTemplates: true }
  });
  if (!ch) return new Response("Not found", { status: 404 });

  const seed = ch.hintTemplates.find((t: any) => t.level === level) || ch.hintTemplates[0];

  const user = [
    `課題タイトル: ${ch.title}`,
    `学習目標: ${ch.objective}`,
    `合否条件: ${ch.passCriteria}`,
    `提出(抜粋):`,
    `HTML:\n${files?.html ?? "(なし)"}`,
    `CSS:\n${files?.css ?? "(なし)"}`,
    `JS:\n${files?.js ?? "(なし)"}`,
    `直近テスト結果:\n${JSON.stringify(lastTestResult ?? {}, null, 2)}`,
    `参考ヒント(レベル${level}): ${seed?.text ?? "(なし)"} `,
    `制約: 完成コードは出さない。タグ名や属性名レベルの示唆に留める。`
  ].join("\n\n");

  const anthropic = await getAnthropic();
  const res = await anthropic.messages.create({
    // Live replies measured 299-320 output tokens; the fast model may also think first.
    model: MODELS.fast, max_tokens: 1000, output_config: { effort: "low" },
    system: SYS,
    messages: [{ role: "user", content: user }]
  });
  const text = res.content?.map((c: any) => c.text ?? "").join("") ?? "";
  const nextLevelSuggested = !lastTestResult?.passed && level < 3 ? level + 1 : level;
  return new Response(JSON.stringify({ hintText: text.trim(), nextLevelSuggested }), { headers: { "Content-Type": "application/json" }});
}
