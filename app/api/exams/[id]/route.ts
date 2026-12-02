// Chi tiết 1 đề (chỉ đề của giáo viên hiện tại).
// - GET: lấy 1 đề.
// - PUT: cập nhật { title?, parts?, config? }.
// - DELETE: xóa đề.

import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { exams } from "@/lib/db/schema";
import { getDb, type Db } from "@/lib/db";
import { dbUnavailableResponse, requireTeacher } from "@/lib/teacher-guard";
import { emptyParts, type ExamParts } from "@/lib/exam-types";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

function parseId(params: Ctx["params"]) {
  return params.then((p) => Number(p.id));
}

async function ownExam(db: Db, teacherId: number, id: number) {
  const rows = await db
    .select()
    .from(exams)
    .where(and(eq(exams.id, id), eq(exams.teacherId, teacherId)))
    .limit(1);
  return rows[0] ?? null;
}

function normalizeParts(input: unknown): ExamParts {
  const p = (input ?? {}) as Partial<ExamParts>;
  return {
    mcq: Array.isArray(p.mcq) ? p.mcq : [],
    tf: Array.isArray(p.tf) ? p.tf : [],
    short: Array.isArray(p.short) ? p.short : [],
    essay: Array.isArray(p.essay) ? p.essay : [],
  };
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
    questionCount:
      parts.mcq.length + parts.tf.length + parts.short.length + parts.essay.length,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
  };
}

export async function GET(_req: Request, { params }: Ctx) {
  const session = await requireTeacher();
  if (session instanceof Response) return session;
  let db;
  try {
    db = getDb();
  } catch (e) {
    return dbUnavailableResponse(e);
  }
  const id = await parseId(params);
  if (!Number.isInteger(id)) {
    return NextResponse.json({ error: "Mã đề không hợp lệ." }, { status: 400 });
  }
  try {
    const e = await ownExam(db, session.id, id);
    if (!e) {
      return NextResponse.json(
        { error: "Không tìm thấy đề thi hoặc không phải đề của bạn." },
        { status: 404 }
      );
    }
    return NextResponse.json({ exam: toJson(e) });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Không tải được đề thi." },
      { status: 500 }
    );
  }
}

export async function PUT(req: Request, { params }: Ctx) {
  const session = await requireTeacher();
  if (session instanceof Response) return session;
  let db;
  try {
    db = getDb();
  } catch (e) {
    return dbUnavailableResponse(e);
  }
  const id = await parseId(params);
  if (!Number.isInteger(id)) {
    return NextResponse.json({ error: "Mã đề không hợp lệ." }, { status: 400 });
  }
  try {
    const e = await ownExam(db, session.id, id);
    if (!e) {
      return NextResponse.json(
        { error: "Không tìm thấy đề thi hoặc không phải đề của bạn." },
        { status: 404 }
      );
    }
    const body = await req.json().catch(() => ({}));
    const patch: Partial<typeof exams.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (typeof body?.title === "string" && body.title.trim()) {
      patch.title = body.title.trim();
    }
    if (body?.parts !== undefined) {
      patch.parts = normalizeParts(body.parts);
    }
    if (body?.config !== undefined) {
      patch.config = body.config;
    }
    const updated = await db
      .update(exams)
      .set(patch)
      .where(eq(exams.id, id))
      .returning();
    return NextResponse.json({ exam: toJson(updated[0]) });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Không lưu được đề thi." },
      { status: 500 }
    );
  }
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const session = await requireTeacher();
  if (session instanceof Response) return session;
  let db;
  try {
    db = getDb();
  } catch (e) {
    return dbUnavailableResponse(e);
  }
  const id = await parseId(params);
  if (!Number.isInteger(id)) {
    return NextResponse.json({ error: "Mã đề không hợp lệ." }, { status: 400 });
  }
  try {
    const e = await ownExam(db, session.id, id);
    if (!e) {
      return NextResponse.json(
        { error: "Không tìm thấy đề thi hoặc không phải đề của bạn." },
        { status: 404 }
      );
    }
    await db.delete(exams).where(eq(exams.id, id));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Không xóa được đề thi." },
      { status: 500 }
    );
  }
}
