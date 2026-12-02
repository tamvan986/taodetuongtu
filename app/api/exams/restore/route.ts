// Khôi phục đề từ file sao lưu JSON.
// POST { backup: { version: 1, exams: [...] } }
// - Validate version + mảng exams.
// - Insert lại các đề (bỏ id cũ, teacherId = người hiện tại).
// - Trả { imported: n }. Các đề lỗi định dạng bị bỏ qua (không chặn cả lô).

import { NextResponse } from "next/server";
import { exams } from "@/lib/db/schema";
import { getDb } from "@/lib/db";
import { dbUnavailableResponse, requireTeacher } from "@/lib/teacher-guard";
import { emptyParts, type ExamParts, type GenConfig } from "@/lib/exam-types";

export const dynamic = "force-dynamic";

function normalizeParts(input: unknown): ExamParts {
  const p = (input ?? {}) as Partial<ExamParts>;
  return {
    mcq: Array.isArray(p.mcq) ? p.mcq : [],
    tf: Array.isArray(p.tf) ? p.tf : [],
    short: Array.isArray(p.short) ? p.short : [],
    essay: Array.isArray(p.essay) ? p.essay : [],
  };
}

export async function POST(req: Request) {
  const session = await requireTeacher();
  if (session instanceof Response) return session;
  let db;
  try {
    db = getDb();
  } catch (e) {
    return dbUnavailableResponse(e);
  }
  try {
    const body = await req.json().catch(() => ({}));
    const backup = body?.backup ?? body;
    if (!backup || typeof backup !== "object") {
      return NextResponse.json(
        { error: "File sao lưu không hợp lệ." },
        { status: 400 }
      );
    }
    if (backup.version !== 1) {
      return NextResponse.json(
        { error: "Phiên bản file sao lưu không được hỗ trợ." },
        { status: 400 }
      );
    }
    if (!Array.isArray(backup.exams)) {
      return NextResponse.json(
        { error: "File sao lưu thiếu danh sách đề thi." },
        { status: 400 }
      );
    }
    let imported = 0;
    for (const item of backup.exams) {
      if (!item || typeof item !== "object") continue;
      const title = typeof item.title === "string" ? item.title.trim() : "";
      if (!title) continue;
      const variants = Array.isArray(item.variants)
        ? item.variants.filter(
            (v: unknown) =>
              v &&
              typeof v === "object" &&
              typeof (v as { code?: unknown }).code === "string" &&
              (v as { parts?: unknown }).parts
          )
        : [];
      const subject =
        typeof item.subject === "string" && item.subject.trim()
          ? item.subject.trim()
          : "Toán";
      const grade =
        typeof item.grade === "string" && item.grade.trim()
          ? item.grade.trim()
          : "12";
      const topic = typeof item.topic === "string" ? item.topic : "";
      const mode = item.mode === "single" ? "single" : "full";
      // topic/sourceText/config là cột NOT NULL: thiếu thì dùng mặc định.
      const defaultConfig: GenConfig = {
        subject,
        grade,
        topic,
        mode,
        structure: "same",
        difficulty: "same",
        similarity: "same-type",
        tikz: "auto",
        count: 1,
        durationMinutes: 90,
        schoolHeader: "",
        examTitle: "",
        extraRequirements: "",
        includeSolutions: true,
      };
      await db.insert(exams).values({
        teacherId: session.id,
        title,
        subject,
        grade,
        topic,
        mode,
        sourceType:
          typeof item.sourceType === "string" && item.sourceType.trim()
            ? item.sourceType.trim()
            : "manual",
        sourceText: typeof item.sourceText === "string" ? item.sourceText : "",
        config:
          item.config && typeof item.config === "object"
            ? item.config
            : defaultConfig,
        parts: normalizeParts(item.parts),
        variants,
      });
      imported++;
    }
    return NextResponse.json({ imported });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Không khôi phục được." },
      { status: 500 }
    );
  }
}
