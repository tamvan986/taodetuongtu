// Quản lý khóa Gemini của giáo viên (tối đa 5 key, lưu theo tài khoản).
// - GET: chỉ trả key đã che (4 ký tự đầu + 4 cuối), KHÔNG BAO GIỜ trả full key.
// - PUT: lưu danh sách key mới + model, reset geminiKeyIndex về 0.
// Key chỉ dùng phía server để gọi Gemini, không lộ ra client.

import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { teachers } from "@/lib/db/schema";
import { getDb } from "@/lib/db";
import { dbUnavailableResponse, requireTeacher } from "@/lib/teacher-guard";
import { GEMINI_MODELS } from "@/lib/exam-types";

export const dynamic = "force-dynamic";

/** GEMINI_MODELS có thể là string[] hoặc {value,label}[] — chuẩn hoá về string[]. */
function modelValues(): string[] {
  const list = GEMINI_MODELS as unknown as (string | { value: string })[];
  return (Array.isArray(list) ? list : []).map((m) =>
    typeof m === "string" ? m : m.value
  );
}

function maskKey(key: string): string {
  if (key.length <= 8) return "********";
  return `${key.slice(0, 4)}…${key.slice(-4)}`;
}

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
      .select({
        geminiKeys: teachers.geminiKeys,
        geminiModel: teachers.geminiModel,
      })
      .from(teachers)
      .where(eq(teachers.id, session.id))
      .limit(1);
    const keys = (rows[0]?.geminiKeys ?? []) as string[];
    return NextResponse.json({
      keys: keys.map((k, index) => ({ index, masked: maskKey(k) })),
      model: rows[0]?.geminiModel ?? "gemini-3.8-flash",
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Không đọc được khóa Gemini." },
      { status: 500 }
    );
  }
}

/**
 * PUT { keys: string[] (tối đa 5, mỗi key bắt đầu bằng "AIza" hoặc "AQ."),
 *       model?: string trong GEMINI_MODELS }
 * Lưu đè toàn bộ danh sách key, reset geminiKeyIndex về 0.
 */
export async function PUT(req: Request) {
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
    const rawKeys = body?.keys;
    if (!Array.isArray(rawKeys)) {
      return NextResponse.json(
        { error: "Danh sách khóa không hợp lệ." },
        { status: 400 }
      );
    }
    if (rawKeys.length > 5) {
      return NextResponse.json(
        { error: "Tối đa 5 khóa Gemini." },
        { status: 400 }
      );
    }
    const keys: string[] = [];
    for (const k of rawKeys) {
      const key = typeof k === "string" ? k.trim() : "";
      if (!key) continue;
      if (!key.startsWith("AIza") && !key.startsWith("AQ.")) {
        return NextResponse.json(
          { error: "Khóa Gemini phải bắt đầu bằng “AIza” hoặc “AQ.”." },
          { status: 400 }
        );
      }
      if (key.length > 512) {
        return NextResponse.json({ error: "Khóa Gemini quá dài." }, { status: 400 });
      }
      if (!keys.includes(key)) keys.push(key);
    }
    const models = modelValues();
    let model: string | undefined;
    if (typeof body?.model === "string" && body.model.trim()) {
      if (models.length > 0 && !models.includes(body.model.trim())) {
        return NextResponse.json(
          { error: "Model Gemini không hợp lệ." },
          { status: 400 }
        );
      }
      model = body.model.trim();
    }
    const patch: Partial<typeof teachers.$inferInsert> = {
      geminiKeys: keys,
      geminiKeyIndex: 0,
    };
    if (model) patch.geminiModel = model;
    await db.update(teachers).set(patch).where(eq(teachers.id, session.id));
    return NextResponse.json({
      ok: true,
      keys: keys.map((k, index) => ({ index, masked: maskKey(k) })),
      model: model ?? undefined,
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Không lưu được khóa Gemini." },
      { status: 500 }
    );
  }
}
