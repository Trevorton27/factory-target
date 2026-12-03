// apps/web/app/lib/router.ts
import { MODELS } from "@/lib/ai";

export function chooseModel(task: "small" | "code" | "grading" | "quiz"): string {
  switch (task) {
    case "small": return MODELS.fast;
    case "code":
    case "grading":
    case "quiz":
    default: return MODELS.smart;
  }
}
