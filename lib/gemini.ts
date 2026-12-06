// Gọi Gemini AI (generateContent) cho app Tạo Đề Thi Tương Tự:
// sinh đề tương tự, bóc tách đề từ ảnh (vision), tinh chỉnh đề.
// - Model mặc định lấy từ GEMINI_MODEL, fallback gemini-3.8-flash.
// - Hỗ trợ nhiều API Key theo vòng (round-robin): gặp lỗi 429 thì đổi key.
// - KHÔNG bao giờ log apiKey hay đưa key vào thông báo lỗi.

export const GEMINI_MODEL =
  process.env.GEMINI_MODEL || "gemini-3.8-flash";

function geminiUrl(model: string): string {
  return `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
}

export interface GeminiImageInput {
  mimeType: string;
  base64: string;
}

export interface CallGeminiOptions {
  apiKey: string;
  prompt: string;
  images?: GeminiImageInput[];
  /** Model Gemini dùng cho lần gọi này; mặc định GEMINI_MODEL. */
  model?: string;
  /**
   * true -> yêu cầu Gemini trả JSON thuần (responseMimeType
   * "application/json"): bộ giải mã của Google tự escape đúng mọi dấu
   * gạch chéo ngược trong LaTeX/TikZ, tránh lỗi "không phải JSON hợp lệ"
   * khi đề chứa nhiều công thức. Chỉ bật cho sinh đề/tinh chỉnh (kết quả
   * là JSON); bóc tách đề gốc trả văn bản thường nên không bật.
   */
  jsonMode?: boolean;
}

export interface RoundRobinOptions {
  /** Danh sách API Key của giáo viên (đã lọc key rỗng trước khi gọi thì càng tốt). */
  keys: string[];
  /** Vị trí bắt đầu vòng xoay (giá trị geminiKeyIndex đã lưu). */
  startIndex?: number;
  prompt: string;
  images?: GeminiImageInput[];
  model?: string;
  /** Xem CallGeminiOptions.jsonMode. */
  jsonMode?: boolean;
}

export interface RoundRobinResult {
  text: string;
  /** Vị trí key tiếp theo nên dùng (để lưu lại geminiKeyIndex). */
  nextIndex: number;
}

interface GeminiResponse {
  candidates?: {
    content?: { parts?: { text?: string }[] };
  }[];
}

/**
 * Gọi Gemini generateContent, trả về text của candidate đầu tiên.
 * Ném Error với thông báo tiếng Việt rõ ràng (không chứa apiKey):
 * - 401/403: key sai hoặc không có quyền.
 * - 404: model không tồn tại / đã bị Google ngừng — gợi ý kiểm tra GEMINI_MODEL.
 * - 429: hết quota.
 * - Lỗi mạng: không kết nối được tới Gemini.
 */
export async function callGemini({
  apiKey,
  prompt,
  images,
  model,
  jsonMode,
}: CallGeminiOptions): Promise<string> {
  const useModel = (model?.trim() || GEMINI_MODEL).trim();
  const parts: Record<string, unknown>[] = [{ text: prompt }];
  for (const img of images ?? []) {
    parts.push({
      inlineData: { mimeType: img.mimeType, data: img.base64 },
    });
  }

  let res: Response;
  async function doFetch(): Promise<Response> {
    try {
      return await fetch(geminiUrl(useModel), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: {
            temperature: 0.4,
            maxOutputTokens: 16384,
            ...(jsonMode ? { responseMimeType: "application/json" } : {}),
          },
        }),
      });
    } catch (err) {
      throw new Error(
        `Không kết nối được tới Gemini: ${
          err instanceof Error ? err.message : "lỗi mạng"
        }`
      );
    }
  }

  res = await doFetch();
  if (res.status === 503) {
    // Model quá tải tạm thời (503): chờ 15 giây rồi thử lại 1 lần.
    // Nhiều cơn quá tải chỉ kéo dài vài chục giây nên lần thử lại
    // thường thành công mà giáo viên không phải bấm lại.
    await new Promise((resolve) => setTimeout(resolve, 15000));
    res = await doFetch();
  }

  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new Error(
        "Gemini API Key không đúng hoặc không có quyền. Kiểm tra lại key trong Cài đặt."
      );
    }
    if (res.status === 404) {
      throw new Error(
        `Model Gemini "${useModel}" không tồn tại hoặc đã bị Google ngừng hỗ trợ (lỗi 404). ` +
          "Kiểm tra biến môi trường GEMINI_MODEL trên Vercel hoặc model đã chọn trong Cài đặt — model phải là tên model còn được Google hỗ trợ."
      );
    }
    if (res.status === 429) {
      throw new Error(
        "Gemini đã hết quota (429). Thử lại sau ít phút hoặc dùng API Key khác."
      );
    }
    if (res.status === 503) {
      // Gợi ý model khác với model đang quá tải (trước đây ghi cứng
      // "gemini-3.5-flash" nên khi chính 3.5-flash quá tải thì gợi ý
      // đổi sang đúng model đang lỗi).
      const altModel = useModel.includes("3.5")
        ? "gemini-3.8-flash"
        : "gemini-3.5-flash";
      throw new Error(
        `Model Gemini "${useModel}" đang quá tải tạm thời (503). Chờ ít phút rồi bấm thử lại, hoặc đổi sang model khác (ví dụ ${altModel}) trong mục Model AI.`
      );
    }
    let detail = "";
    try {
      detail = await res.text();
    } catch {
      // Bỏ qua lỗi đọc body lỗi.
    }
    throw new Error(
      `Gemini trả lỗi HTTP ${res.status}${
        detail ? `: ${detail.slice(0, 300)}` : ""
      }`
    );
  }

  const data = (await res.json()) as GeminiResponse;
  const text =
    data.candidates?.[0]?.content?.parts
      ?.map((p) => p.text ?? "")
      .join("") ?? "";
  if (!text.trim()) {
    throw new Error("Gemini không trả về nội dung.");
  }
  return text;
}

/**
 * Gọi Gemini thử từng key theo vòng (bắt đầu từ startIndex, xoay vòng).
 * - Gặp lỗi 429 thì chuyển sang key tiếp theo.
 * - Các lỗi khác (key sai, model 404, lỗi mạng...) ném ngay, không đổi key.
 * - Hết key mà vẫn 429 thì ném lỗi 429 cuối cùng.
 * Trả { text, nextIndex } — nextIndex là vị trí key nên dùng lần sau
 * (lưu lại vào teachers.geminiKeyIndex).
 */
export async function callGeminiRoundRobin({
  keys,
  startIndex,
  prompt,
  images,
  model,
  jsonMode,
}: RoundRobinOptions): Promise<RoundRobinResult> {
  const usable = (keys ?? []).filter((k) => typeof k === "string" && k.trim());
  if (usable.length === 0) {
    throw new Error(
      "Chưa cấu hình Gemini API Key. Vào Cài đặt để nhập key."
    );
  }
  const start =
    ((startIndex ?? 0) % usable.length + usable.length) % usable.length;

  let lastError: Error | null = null;
  for (let i = 0; i < usable.length; i++) {
    const idx = (start + i) % usable.length;
    try {
      const text = await callGemini({
        apiKey: usable[idx],
        prompt,
        images,
        model,
        jsonMode,
      });
      return { text, nextIndex: (idx + 1) % usable.length };
    } catch (err) {
      const e = err instanceof Error ? err : new Error("Lỗi khi gọi Gemini.");
      lastError = e;
      // Chỉ lỗi 429 (hết quota) mới đáng thử key khác.
      if (!e.message.includes("429")) throw e;
    }
  }
  throw (
    lastError ??
    new Error("Gemini đã hết quota (429) trên tất cả API Key.")
  );
}
