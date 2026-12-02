// Xuất 1 đề thi ra file .docx.
// GET /api/exams/[id]/export?code=A
// - Không có ?code: xuất đề gốc.
// - Có ?code: code phải tồn tại trong exams.variants, xuất đúng mã đó.
// Trả file đính kèm .docx, tên file tiếng Việt không dấu.

import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { exams } from "@/lib/db/schema";
import { getDb, type Db } from "@/lib/db";
import { dbUnavailableResponse, requireTeacher } from "@/lib/teacher-guard";
import { emptyParts, type ExamParts, type GenConfig } from "@/lib/exam-types";
import { buildExamDocx } from "@/lib/word-export";
import type { ExamVariant } from "@/lib/shuffle";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Bỏ dấu tiếng Việt, chỉ giữ chữ/số/gạch nối — an toàn cho tên file. */
function slugify(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

async function ownExam(db: Db, teacherId: number, id: number) {
  const rows = await db
    .select()
    .from(exams)
    .where(and(eq(exams.id, id), eq(exams.teacherId, teacherId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function GET(req: Request, { params }: Ctx) {
  const session = await requireTeacher();
  if (session instanceof Response) return session;
  let db;
  try {
    db = getDb();
  } catch (e) {
    return dbUnavailableResponse(e);
  }
  const id = Number((await params).id);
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
    const code = new URL(req.url).searchParams.get("code")?.trim().toUpperCase();
    let parts = (e.parts ?? emptyParts()) as ExamParts;
    let fileCode = "";
    if (code) {
      const variants = ((e.variants ?? []) as ExamVariant[]).filter(
        (v) => v && typeof v.code === "string" && v.parts
      );
      const found = variants.find((v) => v.code.toUpperCase() === code);
      if (!found) {
        return NextResponse.json(
          { error: `Chưa có mã đề ${code}. Hãy tạo mã đề trước.` },
          { status: 404 }
        );
      }
      parts = found.parts;
      fileCode = found.code.toUpperCase();
    }
    const cfg =
      e.config && typeof e.config === "object"
        ? (e.config as Partial<GenConfig>)
        : {};
    const durationMinutes =
      typeof cfg.durationMinutes === "number" ? cfg.durationMinutes : undefined;
    const buf = await buildExamDocx({
      title: e.title,
      subject: e.subject,
      grade: String(e.grade),
      schoolHeader:
        typeof cfg.schoolHeader === "string" && cfg.schoolHeader.trim()
          ? cfg.schoolHeader.trim()
          : undefined,
      examTitle:
        typeof cfg.examTitle === "string" && cfg.examTitle.trim()
          ? cfg.examTitle.trim()
          : "ĐỀ THI TƯƠNG TỰ",
      durationMinutes,
      code: fileCode || undefined,
      parts,
      includeSolutions: cfg.includeSolutions ?? true,
    });
    const base = slugify(e.title) || "de-tuong-tu";
    const filename = fileCode ? `${base}-${fileCode}.docx` : `${base}.docx`;
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Không xuất được file Word." },
      { status: 500 }
    );
  }
}
