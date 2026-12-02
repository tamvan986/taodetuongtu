// Mã đề (variants) của 1 đề thi.
// - POST: tạo lại các mã A/B/C/D từ đề gốc (dùng makeVariants), lưu đè vào
//   exams.variants, trả { variants }.
// - GET: trả các mã đề đã lưu (rỗng nếu chưa tạo).

import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { exams } from "@/lib/db/schema";
import { getDb, type Db } from "@/lib/db";
import { dbUnavailableResponse, requireTeacher } from "@/lib/teacher-guard";
import { emptyParts, type ExamParts } from "@/lib/exam-types";
import { makeVariants, type ExamVariant } from "@/lib/shuffle";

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

function savedVariants(e: typeof exams.$inferSelect): ExamVariant[] {
  return ((e.variants ?? []) as ExamVariant[]).filter(
    (v) => v && typeof v.code === "string" && v.parts
  );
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
    return NextResponse.json({ variants: savedVariants(e) });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Không tải được mã đề." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request, { params }: Ctx) {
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
    const codes = Array.isArray(body?.codes)
      ? body.codes.filter((c: unknown) => typeof c === "string")
      : undefined;
    const parts = (e.parts ?? emptyParts()) as ExamParts;
    const variants = makeVariants(parts, codes);
    await db
      .update(exams)
      .set({ variants, updatedAt: new Date() })
      .where(eq(exams.id, id));
    return NextResponse.json({ variants });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Không tạo được mã đề." },
      { status: 500 }
    );
  }
}
