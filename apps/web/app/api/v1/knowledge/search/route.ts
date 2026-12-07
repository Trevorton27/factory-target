// apps/web/app/api/v1/knowledge/search/route.ts
import { NextRequest, NextResponse } from "next/server";
import { serviceTokenError } from "@/lib/service-auth";
import { searchKnowledge } from "@/lib/rag";
export async function POST(req: NextRequest) {
  const denied = serviceTokenError(req);
  if (denied) return denied;
  const { courseId, query, topK = 5 } = await req.json();
  const rows = await searchKnowledge(courseId, query, topK);
  return NextResponse.json(rows);
}
