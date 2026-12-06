// POST /api/ai/refine — tinh chỉnh một đề thi đã lưu bằng Gemini.
// Body JSON: {examId, instruction}.
// - Yêu cầu đăng nhập; đề phải thuộc về giáo viên đang đăng nhập.
// - Không có Gemini key -> 400. Gọi Gemini round-robin với prompt tinh chỉnh,
//   validate parts mới bằng parseExamJson rồi lưu đè parts, trả {parts}.
// - Tinh chỉnh KHÔNG tốn lượt dùng thử.
// Lỗi Gemini -> 502 tiếng Việt; DB chưa cấu hình -> 503.

import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "../../../../lib/db";
import { exams, teachers } from "../../../../lib/db/schema";
import {
  dbUnavailableResponse,
  requireTeacher,
} from "../../../../lib/teacher-guard";
import { GEMINI_MODEL, callGeminiRoundRobin } from "../../../../lib/gemini";
import { buildRefinePrompt } from "../../../../lib/ai-prompts";
import { parseExamJson } from "../../../../lib/files";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type SessionLike = { id: number; username: string; name: string; role: string };

/**
 * Chuẩn hoá kết quả requireTeacher() theo hợp đồng (trả session hoặc
 * Response 401); đồng thời chịu được dạng {session, error} như app cũ.
 */
async function resolveSession(): Promise<{
  session: SessionLike | null;
  error: Response | null;
}> {
  const res = (await requireTeacher()) as unknown;
  if (res instanceof Response) return { session: null, error: res };
  if (res && typeof res === "object") {
    if (
      "error" in res &&
      (res as { error: unknown }).error instanceof Response
    ) {
      return { session: null, error: (res as { error: Response }).error };
    }
    if ("session" in res && (res as { session: unknown }).session) {
      return {
        session: (res as { session: SessionLike }).session,
        error: null,
      };
    }
    if ("id" in res && typeof (res as { id: unknown }).id === "number") {
      return { session: res as SessionLike, error: null };
    }
  }
  return {
    session: null,
    error: NextResponse.json(
      { error: "Chưa đăng nhập. Vui lòng đăng nhập lại." },
      { status: 401 }
    ),
  };
}

export async function POST(req: Request) {
  const { session, error: authError } = await resolveSession();
  if (authError || !session) {
    return (
      authError ??
      NextResponse.json(
        { error: "Chưa đăng nhập. Vui lòng đăng nhập lại." },
        { status: 401 }
      )
    );
  }

  const body = (await req.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  const examId =
    typeof body?.examId === "number"
      ? body.examId
      : Number(body?.examId);
  const instruction =
    typeof body?.instruction === "string" ? body.instruction.trim() : "";
  if (!Number.isInteger(examId) || examId <= 0) {
    return NextResponse.json(
      { error: "Thiếu id đề thi cần tinh chỉnh (examId)." },
      { status: 400 }
    );
  }
  if (!instruction) {
    return NextResponse.json(
      { error: "Thiếu yêu cầu tinh chỉnh (instruction)." },
      { status: 400 }
    );
  }

  let db;
  try {
    db = getDb();
  } catch (err) {
    return dbUnavailableResponse(err);
  }

  let exam;
  let teacher;
  try {
    const [examRows, teacherRows] = await Promise.all([
      db
        .select()
        .from(exams)
        .where(
          and(eq(exams.id, examId), eq(exams.teacherId, session.id))
        )
        .limit(1),
      db
        .select()
        .from(teachers)
        .where(eq(teachers.id, session.id))
        .limit(1),
    ]);
    exam = examRows[0];
    teacher = teacherRows[0];
  } catch (err) {
    return dbUnavailableResponse(err);
  }
  if (!exam) {
    return NextResponse.json(
      { error: "Không tìm thấy đề thi." },
      { status: 404 }
    );
  }
  if (!teacher) {
    return NextResponse.json(
      { error: "Không tìm thấy tài khoản giáo viên." },
      { status: 404 }
    );
  }

  const keys = (teacher.geminiKeys ?? []).filter(
    (k): k is string => typeof k === "string" && Boolean(k.trim())
  );
  if (keys.length === 0) {
    return NextResponse.json(
      {
        error:
          "Chưa cấu hình Gemini API Key. Vào Cài đặt để nhập key rồi thử lại.",
      },
      { status: 400 }
    );
  }
  const model = teacher.geminiModel?.trim() || GEMINI_MODEL;

  // Tinh chỉnh ở chế độ JSON thuần; parse lỗi thì gọi lại đúng 1 lần
  // kèm nhắc nhở (tinh chỉnh không tính lượt nên không tốn gì thêm).
  let parsed: ReturnType<typeof parseExamJson> | null = null;
  let nextIndex = teacher.geminiKeyIndex ?? 0;
  let attemptPrompt = buildRefinePrompt(exam.parts, instruction);
  let parseError: Error | null = null;
  for (let attempt = 0; attempt < 2 && !parsed; attempt++) {
    let rawText: string;
    try {
      const result = await callGeminiRoundRobin({
        keys,
        startIndex: nextIndex,
        prompt: attemptPrompt,
        model,
        jsonMode: true,
      });
      rawText = result.text;
      nextIndex = result.nextIndex;
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error ? err.message : "Lỗi khi gọi Gemini.",
        },
        { status: 502 }
      );
    }
    try {
      parsed = parseExamJson(rawText);
    } catch (err) {
      parseError =
        err instanceof Error
          ? err
          : new Error("AI trả về đề thi không hợp lệ.");
      attemptPrompt =
        buildRefinePrompt(exam.parts, instruction) +
        "\n\nLƯU Ý QUAN TRỌNG: Lần trả lời trước không phải JSON hợp lệ. Hãy trả về CHỈ một JSON hợp lệ duy nhất: mọi dấu gạch chéo ngược trong LaTeX/TikZ phải escape gấp đôi (viết \\\\frac, \\\\begin{tikzpicture} trong chuỗi JSON), không xuống dòng thật bên trong chuỗi (dùng \\n), không bọc trong hàng rào ```, không thêm chữ nào ngoài JSON.";
    }
  }
  if (!parsed) {
    return NextResponse.json(
      {
        error: parseError?.message ?? "AI trả về đề thi không hợp lệ.",
      },
      { status: 502 }
    );
  }

  try {
    await db
      .update(exams)
      .set({ parts: parsed.parts, updatedAt: new Date() })
      .where(
        and(eq(exams.id, examId), eq(exams.teacherId, session.id))
      );
    if (nextIndex !== (teacher.geminiKeyIndex ?? 0)) {
      await db
        .update(teachers)
        .set({ geminiKeyIndex: nextIndex })
        .where(eq(teachers.id, session.id));
    }
  } catch (err) {
    return dbUnavailableResponse(err);
  }

  return NextResponse.json({ parts: parsed.parts });
}
