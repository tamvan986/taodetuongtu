// POST /api/ai/generate — sinh đề thi tương tự bằng Gemini.
// Body JSON: {sourceText, config: GenConfig, title?}.
// - Yêu cầu đăng nhập (requireTeacher); lấy teacher từ DB (geminiKeys,
//   geminiKeyIndex, geminiModel, generationsUsed, proExpiresAt).
// - Không có key -> 400 "Chưa cấu hình Gemini API Key".
// - Hết lượt thử và không Pro -> 403 "Đã hết 5 lượt tạo đề miễn phí...".
// - Sinh config.count đề, mỗi đề 1 lần gọi Gemini round-robin; nếu 1 lần
//   gọi lỗi sau khi đã sinh được vài đề thì vẫn lưu phần đã sinh được và báo rõ.
// - Lưu mỗi đề thành 1 dòng exams; CHỈ consumeTrial 1 lượt cho mỗi đề lưu
//   thành công; cập nhật geminiKeyIndex = nextIndex.
// Trả {exams: [{id, title, subject, grade, parts}], remaining, isPro}
// (remaining = null khi Pro = không giới hạn). Lỗi Gemini -> 502 tiếng Việt.

import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "../../../../lib/db";
import { exams, teachers } from "../../../../lib/db/schema";
import {
  dbUnavailableResponse,
  requireTeacher,
} from "../../../../lib/teacher-guard";
import { checkTrialAllowed, consumeTrial } from "../../../../lib/trials";
import { GEMINI_MODEL, callGeminiRoundRobin } from "../../../../lib/gemini";
import {
  buildSimilarFullPrompt,
  buildSimilarSinglePrompt,
} from "../../../../lib/ai-prompts";
import { MAX_TEXT_CHARS, parseExamJson } from "../../../../lib/files";
import type { GenConfig } from "../../../../lib/exam-types";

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

function asNonEmptyString(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
}

function clampCount(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return 1;
  return Math.min(5, Math.max(1, Math.floor(n)));
}

function normalizeConfig(raw: unknown): GenConfig | null {
  if (!raw || typeof raw !== "object") return null;
  const c = raw as Record<string, unknown>;
  const mode = c.mode === "single" ? "single" : "full";
  const structure = c.structure === "matrix" ? "matrix" : "same";
  const difficulty =
    c.difficulty === "easier" ||
    c.difficulty === "harder" ||
    c.difficulty === "advanced"
      ? c.difficulty
      : "same";
  const similarity =
    c.similarity === "same-type" || c.similarity === "new"
      ? c.similarity
      : "numbers";
  const tikz =
    c.tikz === "force" || c.tikz === "none" ? c.tikz : "auto";
  const matrix =
    c.matrix && typeof c.matrix === "object"
      ? {
          mcq: Math.max(0, Math.floor(Number((c.matrix as Record<string, unknown>).mcq) || 0)),
          tf: Math.max(0, Math.floor(Number((c.matrix as Record<string, unknown>).tf) || 0)),
          short: Math.max(0, Math.floor(Number((c.matrix as Record<string, unknown>).short) || 0)),
          essay: Math.max(0, Math.floor(Number((c.matrix as Record<string, unknown>).essay) || 0)),
        }
      : undefined;
  const questionType =
    c.questionType === "mcq" ||
    c.questionType === "tf" ||
    c.questionType === "short" ||
    c.questionType === "essay"
      ? c.questionType
      : "auto";
  return {
    subject: asNonEmptyString(c.subject) ?? "Toán",
    grade: asNonEmptyString(c.grade) ?? "12",
    topic: asNonEmptyString(c.topic) ?? "",
    mode,
    structure,
    ...(matrix ? { matrix } : {}),
    difficulty,
    similarity,
    tikz,
    count: clampCount(c.count),
    durationMinutes:
      Number.isFinite(Number(c.durationMinutes)) && Number(c.durationMinutes) > 0
        ? Math.floor(Number(c.durationMinutes))
        : 45,
    schoolHeader: asNonEmptyString(c.schoolHeader) ?? "",
    examTitle: asNonEmptyString(c.examTitle) ?? "",
    extraRequirements: asNonEmptyString(c.extraRequirements) ?? "",
    includeSolutions: c.includeSolutions === true,
    questionType,
    singleCount:
      Number.isFinite(Number(c.singleCount)) && Number(c.singleCount) > 0
        ? Math.min(20, Math.floor(Number(c.singleCount)))
        : undefined,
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
  const sourceText =
    body && typeof body.sourceText === "string" ? body.sourceText : "";
  if (!sourceText.trim()) {
    return NextResponse.json(
      { error: "Thiếu nội dung đề gốc (sourceText)." },
      { status: 400 }
    );
  }
  const config = normalizeConfig(body?.config);
  if (!config) {
    return NextResponse.json(
      { error: "Thiếu cấu hình sinh đề (config)." },
      { status: 400 }
    );
  }
  const bodyTitle = asNonEmptyString(body?.title);

  let db;
  try {
    db = getDb();
  } catch (err) {
    return dbUnavailableResponse(err);
  }

  let teacher;
  try {
    const rows = await db
      .select()
      .from(teachers)
      .where(eq(teachers.id, session.id))
      .limit(1);
    teacher = rows[0];
  } catch (err) {
    return dbUnavailableResponse(err);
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

  const trial = checkTrialAllowed(teacher);
  if (!trial.allowed) {
    return NextResponse.json(
      {
        error:
          "Đã hết 5 lượt tạo đề miễn phí. Hãy nâng cấp Pro để tạo đề không giới hạn.",
      },
      { status: 403 }
    );
  }
  // Chưa Pro thì không sinh quá số lượt còn lại.
  const effectiveCount = trial.isPro
    ? config.count
    : Math.min(config.count, trial.remaining);
  const capped = effectiveCount < config.count;

  const source = sourceText.slice(0, MAX_TEXT_CHARS);
  const prompt =
    config.mode === "single"
      ? buildSimilarSinglePrompt(source, config)
      : buildSimilarFullPrompt(source, config);

  const saved: {
    id: number;
    title: string;
    subject: string;
    grade: string;
    parts: unknown;
  }[] = [];
  let lastNextIndex = teacher.geminiKeyIndex ?? 0;
  let failedMessage: string | null = null;

  for (let i = 0; i < effectiveCount; i++) {
    // Sinh đề ở chế độ JSON thuần (Google tự escape LaTeX/TikZ đúng).
    // Nếu vẫn không parse được (JSON cắt cụt, escape lạ...) thì gọi lại
    // Gemini đúng 1 lần kèm nhắc nhở — lượt miễn phí chỉ bị trừ khi đề
    // lưu thành công ở dưới nên lần gọi lại này không tốn lượt của thầy.
    let parsed: ReturnType<typeof parseExamJson> | null = null;
    let attemptPrompt = prompt;
    for (let attempt = 0; attempt < 2 && !parsed; attempt++) {
      let rawText: string;
      try {
        const result = await callGeminiRoundRobin({
          keys,
          startIndex: lastNextIndex,
          prompt: attemptPrompt,
          model,
          jsonMode: true,
        });
        rawText = result.text;
        lastNextIndex = result.nextIndex;
      } catch (err) {
        failedMessage =
          err instanceof Error ? err.message : "Lỗi khi gọi Gemini.";
        break;
      }
      try {
        parsed = parseExamJson(rawText);
      } catch (err) {
        failedMessage =
          err instanceof Error
            ? err.message
            : "AI trả về đề thi không hợp lệ.";
        attemptPrompt =
          prompt +
          "\n\nLƯU Ý QUAN TRỌNG: Lần trả lời trước không phải JSON hợp lệ. Hãy trả về CHỈ một JSON hợp lệ duy nhất: mọi dấu gạch chéo ngược trong LaTeX/TikZ phải escape gấp đôi (viết \\\\frac, \\\\begin{tikzpicture} trong chuỗi JSON), không xuống dòng thật bên trong chuỗi (dùng \\n), không bọc trong hàng rào ```, không thêm chữ nào ngoài JSON.";
      }
    }
    if (!parsed) break;

    const baseTitle =
      config.examTitle || bodyTitle || parsed.title || `Đề ${config.subject} ${config.grade} tương tự`;
    const title = (
      effectiveCount > 1
        ? `${baseTitle} — Đề tương tự ${i + 1}`
        : baseTitle
    ).slice(0, 250); // exams.title là varchar(256)

    let insertedId: number;
    try {
      const inserted = await db
        .insert(exams)
        .values({
          teacherId: session.id,
          title,
          subject: config.subject.slice(0, 32),
          grade: config.grade.slice(0, 16),
          topic: (config.topic || "").slice(0, 250),
          mode: config.mode,
          sourceType: "text",
          sourceText: source,
          config,
          parts: parsed.parts,
        })
        .returning({ id: exams.id });
      insertedId = inserted[0].id;
    } catch (err) {
      failedMessage =
        err instanceof Error
          ? `Không lưu được đề thi: ${err.message}`
          : "Không lưu được đề thi.";
      break;
    }

    // CHỈ tính lượt khi đề đã lưu thành công.
    try {
      await consumeTrial(db, session.id, insertedId, model);
    } catch {
      // Đề đã lưu; lỗi ghi lượt không làm hỏng kết quả trả về.
    }
    saved.push({
      id: insertedId,
      title,
      subject: config.subject,
      grade: config.grade,
      parts: parsed.parts,
    });
  }

  // Lưu lại vị trí key xoay vòng (không làm hỏng kết quả nếu lỗi).
  try {
    if (lastNextIndex !== (teacher.geminiKeyIndex ?? 0)) {
      await db
        .update(teachers)
        .set({ geminiKeyIndex: lastNextIndex })
        .where(eq(teachers.id, session.id));
    }
  } catch {
    // Bỏ qua.
  }

  if (saved.length === 0) {
    return NextResponse.json(
      {
        error:
          failedMessage ??
          "Không sinh được đề thi. Thử lại sau ít phút.",
      },
      { status: 502 }
    );
  }

  const remaining = trial.isPro
    ? null
    : Math.max(0, trial.remaining - saved.length);
  return NextResponse.json({
    exams: saved,
    remaining,
    isPro: trial.isPro,
    ...(capped
      ? {
          note: `Chỉ sinh được ${saved.length} đề vì tài khoản còn ${trial.remaining} lượt miễn phí. Nâng cấp Pro để sinh thêm.`,
        }
      : {}),
    ...(failedMessage
      ? {
          warning: `Đã lưu ${saved.length}/${effectiveCount} đề. Đề còn lại lỗi: ${failedMessage}`,
        }
      : {}),
  });
}
