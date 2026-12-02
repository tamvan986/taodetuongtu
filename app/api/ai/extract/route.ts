// POST /api/ai/extract — trích text đề gốc từ file upload hoặc text dán sẵn.
// - Multipart (form field `file`): .docx/.txt/.md/.csv -> text trực tiếp
//   (KHÔNG cần Gemini key); PDF -> gửi thẳng cho Gemini đọc nếu giáo viên
//   đã nhập key (đọc được công thức Toán), chưa có key thì dùng pdf-parse;
//   ảnh (JPG/PNG/WebP/BMP) -> đọc bằng Gemini vision (BẮT BUỘC có key,
//   thiếu key trả 400 rõ ràng).
// - JSON body {text}: trả lại text đã cắt ở 150.000 ký tự.
// Trả {text, truncated, sourceType}. Không lưu file lên server.
// Lỗi Gemini -> 502; DB chưa cấu hình (khi cần key cho ảnh) -> 503.

import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getSession } from "../../../../lib/auth";
import { getDb } from "../../../../lib/db";
import { teachers } from "../../../../lib/db/schema";
import { dbUnavailableResponse } from "../../../../lib/teacher-guard";
import { callGemini } from "../../../../lib/gemini";
import { PROMPT_EXTRACT_IMAGE, PROMPT_EXTRACT_PDF } from "../../../../lib/ai-prompts";
import {
  MAX_TEXT_CHARS,
  extractTextFromFile,
  getFileExt,
} from "../../../../lib/files";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_FILE_SIZE = 20 * 1024 * 1024; // 20MB

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json(
      { error: "Chưa đăng nhập. Vui lòng đăng nhập lại." },
      { status: 401 }
    );
  }

  const contentType = req.headers.get("content-type") ?? "";

  // --- JSON body {text}: text dán sẵn, không cần file hay key. ---
  if (contentType.includes("application/json")) {
    const body = (await req.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    const raw =
      body && typeof body.text === "string" ? body.text : "";
    if (!raw.trim()) {
      return NextResponse.json(
        { error: "Chưa nhập nội dung đề thi (text)." },
        { status: 400 }
      );
    }
    const truncated = raw.length > MAX_TEXT_CHARS;
    return NextResponse.json({
      text: truncated ? raw.slice(0, MAX_TEXT_CHARS) : raw,
      truncated,
      sourceType: "text",
    });
  }

  // --- Multipart: file upload. ---
  const form = await req.formData().catch(() => null);
  if (!form) {
    return NextResponse.json(
      { error: "Dữ liệu gửi lên không hợp lệ." },
      { status: 400 }
    );
  }
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json(
      { error: "Chưa chọn file hoặc file rỗng." },
      { status: 400 }
    );
  }
  if (file.size > MAX_FILE_SIZE) {
    return NextResponse.json(
      { error: "File vượt quá giới hạn 20MB." },
      { status: 413 }
    );
  }

  const ext = getFileExt(file.name);

  // --- PDF: nếu giáo viên đã nhập Gemini key thì gửi thẳng file PDF cho
  // Gemini đọc (Gemini đọc được công thức Toán trong PDF). Không có key thì
  // rơi xuống nhánh pdf-parse bên dưới (chỉ đọc được chữ thường).
  if (ext === "pdf") {
    let keys: string[] = [];
    let model: string | undefined;
    try {
      const db = getDb();
      const rows = await db
        .select({
          geminiKeys: teachers.geminiKeys,
          geminiModel: teachers.geminiModel,
        })
        .from(teachers)
        .where(eq(teachers.id, session.id))
        .limit(1);
      keys = (rows[0]?.geminiKeys ?? []).filter(
        (k): k is string => typeof k === "string" && Boolean(k.trim())
      );
      model = rows[0]?.geminiModel ?? undefined;
    } catch (err) {
      return dbUnavailableResponse(err);
    }
    if (keys.length > 0) {
      let text: string;
      try {
        const buf = Buffer.from(await file.arrayBuffer());
        text = await callGemini({
          apiKey: keys[0],
          prompt: PROMPT_EXTRACT_PDF,
          images: [
            { mimeType: "application/pdf", base64: buf.toString("base64") },
          ],
          model,
        });
      } catch (err) {
        return NextResponse.json(
          {
            error:
              err instanceof Error ? err.message : "Lỗi khi gọi Gemini.",
          },
          { status: 502 }
        );
      }
      const truncated = text.length > MAX_TEXT_CHARS;
      return NextResponse.json({
        text: truncated ? text.slice(0, MAX_TEXT_CHARS) : text,
        truncated,
        sourceType: "pdf",
      });
    }
    // Không có key: dùng pdf-parse như trước.
  }

  let content;
  try {
    content = await extractTextFromFile(file);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Không đọc được nội dung file.",
      },
      { status: 400 }
    );
  }

  // --- Ảnh: bắt buộc có Gemini key để đọc bằng vision. ---
  if (content.isImage) {
    let keys: string[] = [];
    let model: string | undefined;
    try {
      const db = getDb();
      const rows = await db
        .select({
          geminiKeys: teachers.geminiKeys,
          geminiModel: teachers.geminiModel,
        })
        .from(teachers)
        .where(eq(teachers.id, session.id))
        .limit(1);
      keys = (rows[0]?.geminiKeys ?? []).filter(
        (k): k is string => typeof k === "string" && Boolean(k.trim())
      );
      model = rows[0]?.geminiModel ?? undefined;
    } catch (err) {
      return dbUnavailableResponse(err);
    }
    if (keys.length === 0) {
      return NextResponse.json(
        {
          error:
            "Ảnh đề thi cần Gemini API Key để đọc (nhận dạng ảnh). Vào Cài đặt để nhập key rồi thử lại. Với file Word/PDF/text thì không cần key.",
        },
        { status: 400 }
      );
    }
    let text: string;
    try {
      text = await callGemini({
        apiKey: keys[0],
        prompt: PROMPT_EXTRACT_IMAGE,
        images: [{ mimeType: content.mimeType, base64: content.base64 }],
        model,
      });
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error ? err.message : "Lỗi khi gọi Gemini.",
        },
        { status: 502 }
      );
    }
    const truncated = text.length > MAX_TEXT_CHARS;
    return NextResponse.json({
      text: truncated ? text.slice(0, MAX_TEXT_CHARS) : text,
      truncated,
      sourceType: "image",
    });
  }

  // --- File text (docx/pdf/txt/md/csv): không cần key. ---
  if (!content.text.trim()) {
    return NextResponse.json(
      {
        error:
          "Không trích xuất được chữ từ file này. Thử dùng file PDF rõ hơn hoặc chụp ảnh đề thi.",
      },
      { status: 400 }
    );
  }
  return NextResponse.json({
    text: content.text,
    truncated: content.truncated,
    sourceType: ext || "text",
  });
}
