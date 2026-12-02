// Sao lưu toàn bộ đề của giáo viên ra JSON.
// GET -> { version: 1, exportedAt, exams: [...] } (kèm parts + config + sourceText).
// Dùng kèm POST /api/exams/restore để khôi phục.

import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { exams } from "@/lib/db/schema";
import { getDb } from "@/lib/db";
import { dbUnavailableResponse, requireTeacher } from "@/lib/teacher-guard";
import { emptyParts, type ExamParts } from "@/lib/exam-types";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await requireTeacher();
  if (session instanceof Response) return session;
  let db;
  try {
    db = getDb();
  } catch (e) {
    return dbUnavailableResponse(e);
  }
  try {
    const rows = await db
      .select()
      .from(exams)
      .where(eq(exams.teacherId, session.id))
      .orderBy(desc(exams.createdAt));
    return NextResponse.json({
      version: 1,
      exportedAt: new Date().toISOString(),
      exams: rows.map((e) => ({
        title: e.title,
        subject: e.subject,
        grade: e.grade,
        topic: e.topic,
        mode: e.mode,
        sourceType: e.sourceType,
        sourceText: e.sourceText,
        config: e.config,
        parts: (e.parts ?? emptyParts()) as ExamParts,
        variants: (e.variants ?? []) as { code: string; parts: ExamParts }[],
        createdAt: e.createdAt,
      })),
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Không sao lưu được." },
      { status: 500 }
    );
  }
}
