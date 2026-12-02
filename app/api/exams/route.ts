// Kho đề của giáo viên.
// - GET: danh sách đề của mình, mới nhất trước; lọc ?q= (tìm trong
//   tiêu đề/môn/chủ đề) &subject= &grade=.
// - POST: tạo đề thủ công { title, subject, grade, topic, mode, sourceText,
//   config, parts } — dùng khi lưu đề đã sinh/sửa. KHÔNG tốn lượt thử
//   (lượt đã tính lúc generate).

import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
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

function countQuestions(parts: ExamParts): number {
  return (
    parts.mcq.length + parts.tf.length + parts.short.length + parts.essay.length
  );
}

function toJson(e: typeof exams.$inferSelect) {
  const parts = (e.parts ?? emptyParts()) as ExamParts;
  return {
    id: e.id,
    title: e.title,
    subject: e.subject,
    grade: e.grade,
    topic: e.topic,
    mode: e.mode,
    sourceType: e.sourceType,
    sourceText: e.sourceText,
    config: e.config,
    parts,
    variants: (e.variants ?? []) as { code: string; parts: ExamParts }[],
    questionCount: countQuestions(parts),
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
  };
}

export async function GET(req: Request) {
  const session = await requireTeacher();
  if (session instanceof Response) return session;
  let db;
  try {
    db = getDb();
  } catch (e) {
    return dbUnavailableResponse(e);
  }
  const sp = new URL(req.url).searchParams;
  const q = (sp.get("q") ?? "").trim().toLowerCase();
  const subject = (sp.get("subject") ?? "").trim();
  const grade = (sp.get("grade") ?? "").trim();
  try {
    const rows = await db
      .select()
      .from(exams)
      .where(eq(exams.teacherId, session.id))
      .orderBy(desc(exams.createdAt));
    const filtered = rows.filter((e) => {
      if (subject && e.subject !== subject) return false;
      if (grade && String(e.grade) !== grade) return false;
      if (q) {
        const hay = `${e.title} ${e.subject} ${e.topic ?? ""}`
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return NextResponse.json({ exams: filtered.map(toJson) });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Không tải được kho đề thi." },
      { status: 500 }
    );
  }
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
    const title = typeof body?.title === "string" ? body.title.trim() : "";
    if (!title) {
      return NextResponse.json(
        { error: "Vui lòng nhập tên đề thi." },
        { status: 400 }
      );
    }
    const subject =
      typeof body?.subject === "string" && body.subject.trim()
        ? body.subject.trim()
        : "Toán";
    const grade =
      typeof body?.grade === "string" && body.grade.trim()
        ? body.grade.trim()
        : "12";
    const mode = body?.mode === "single" ? "single" : "full";
    const topic = typeof body?.topic === "string" ? body.topic.trim() : "";
    const sourceType =
      typeof body?.sourceType === "string" && body.sourceType.trim()
        ? body.sourceType.trim()
        : "manual";
    const sourceText =
      typeof body?.sourceText === "string" ? body.sourceText : "";
    // config là cột NOT NULL: thiếu thì dùng cấu hình mặc định.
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
    const config =
      body?.config && typeof body.config === "object"
        ? body.config
        : defaultConfig;
    const parts = normalizeParts(body?.parts);
    const inserted = await db
      .insert(exams)
      .values({
        teacherId: session.id,
        title,
        subject,
        grade,
        topic,
        mode,
        sourceType,
        sourceText,
        config,
        parts,
        variants: [],
      })
      .returning();
    return NextResponse.json({ exam: toJson(inserted[0]) }, { status: 201 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Không tạo được đề thi." },
      { status: 500 }
    );
  }
}
