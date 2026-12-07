// apps/web/app/api/v1/tools/grade_submission/route.ts
import { NextRequest, NextResponse } from "next/server";
import { serviceTokenError } from "@/lib/service-auth";
import { getAnthropic, MODELS } from "@/lib/ai";
export async function POST(req: NextRequest) {
  const denied = serviceTokenError(req);
  if (denied) return denied;
  const { rubricId, repo_url, code, rubricText } = await req.json();
  const sys = "あなたは日本語の採点アシスタントです。ルーブリックに従って減点方式で採点し、改善点と次の一歩を短く示してください。";
  const anthropic = await getAnthropic();
  const res = await anthropic.messages.create({
    model: MODELS.smart,
    // Live replies measured 758-896 output tokens (up to 368 thinking); 800 cut off 2 of 3.
    max_tokens: 2000,
    system: sys,
    messages: [{ role: "user", content: `ルーブリックID: ${rubricId}\nリポジトリ: ${repo_url}\nルーブリック本文:\n${rubricText}\n\n提出コード抜粋:\n${code || "(省略)"}\n` }]
  });
  const text = res.content?.map((c: any) => c.text || "").join("") || "";
  return NextResponse.json({ grading: text });
}
