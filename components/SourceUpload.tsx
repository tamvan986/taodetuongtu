"use client";

import { useEffect, useRef, useState } from "react";
import {
  createSourceFileViews,
  extractDocxImages,
  revokeSourceFileViews,
  type SourceFileView,
} from "@/lib/source-files";

const ACCEPT = ".docx,.pdf,.jpg,.jpeg,.png,.webp,.bmp";
// Vercel chặn mọi request body vượt 4,5 MB (413 FUNCTION_PAYLOAD_TOO_LARGE)
// ngay ở tầng nền tảng, trước khi code của route chạy — nên giới hạn
// phía client phải là 4 MB (chừa hao cho multipart overhead), không phải
// 20 MB như trước. File lớn hơn thì báo rõ, thay vì lỗi chung chung.
const MAX_FILE_MB = 4; // khớp giới hạn nền tảng Vercel (4,5 MB), không phải MAX_FILE_SIZE của route

interface SourceUploadProps {
  /** Văn bản đề gốc (state nằm ở trang cha). */
  value: string;
  onChange: (text: string) => void;
  /** Báo cho trang cha biết văn bản đã bóc có bị cắt ngắn hay không. */
  onTruncatedChange?: (truncated: boolean) => void;
  /**
   * Báo cho trang cha biết file gốc đang đính kèm (để tab "Đề Gốc Nguồn"
   * nhúng xem lại file gốc — đồ thị, bảng biến thiên trong PDF/ảnh).
   * Nhận danh sách view đã có sẵn blob URL; trang cha chỉ việc hiển thị,
   * không tự tạo URL. Danh sách rỗng = không còn file nào.
   */
  onFilesChange?: (files: SourceFileView[]) => void;
  disabled?: boolean;
}

interface ExtractResult {
  text: string;
  truncated: boolean;
  sourceType: string;
}

function apiErrorMessage(res: Response, fallback: string): string {
  if (res.status === 400)
    return "Chưa có Gemini API Key hoặc file chưa đúng định dạng. Hãy nhập key ở mục bên dưới rồi thử lại.";
  if (res.status === 401) return "Phiên đăng nhập đã hết. Hãy đăng nhập lại.";
  if (res.status === 403)
    return "Bạn đã hết lượt dùng thử và chưa phải tài khoản Pro.";
  if (res.status === 413) return "File quá lớn. Hãy chia nhỏ file rồi tải lại.";
  if (res.status === 429)
    return "AI đang quá tải. Vui lòng chờ ít phút rồi thử lại.";
  return fallback;
}

export default function SourceUpload({
  value,
  onChange,
  onTruncatedChange,
  onFilesChange,
  disabled,
}: SourceUploadProps) {
  const [files, setFiles] = useState<File[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [truncated, setTruncated] = useState(false);
  const [sourceType, setSourceType] = useState("");
  const [showTextInput, setShowTextInput] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  /**
   * Blob URL xem trước của từng file, giữ song song với `files` theo đúng
   * thứ tự. Chỉ SourceUpload mới tạo/thu hồi URL (nó là nơi duy nhất giữ
   * File gốc); trang cha chỉ nhận view để hiển thị.
   */
  const viewsRef = useRef<SourceFileView[]>([]);

  // Rời trang / component bị gỡ: thu hồi hết blob URL đã cấp.
  useEffect(() => {
    return () => revokeSourceFileViews(viewsRef.current);
  }, []);

  function addFiles(list: FileList | File[] | null | undefined) {
    if (!list) return;
    const incoming = Array.from(list);
    const tooBig = incoming.filter((f) => f.size > MAX_FILE_MB * 1024 * 1024);
    if (tooBig.length > 0) {
      setError(
        `File "${tooBig[0].name}" quá lớn (${(tooBig[0].size / 1024 / 1024).toFixed(1)} MB). Vercel chỉ cho gửi tối đa 4 MB mỗi lần — thầy chia nhỏ file, lưu thành PDF nhẹ hơn, hoặc bấm "Nhập văn bản" để dán nội dung đề vào.`
      );
      return;
    }
    setError("");
    const created = createSourceFileViews(incoming);
    const nextViews = [...viewsRef.current, ...created];
    viewsRef.current = nextViews;
    setFiles((prev) => [...prev, ...incoming]);
    onFilesChange?.(nextViews);
    // File Word: lấy hình raster nhúng bên trong để xem ở tab Đề Gốc
    // Nguồn (giải nén phía trình duyệt, không chặn việc nạp đề).
    incoming.forEach((file, idx) => {
      if (!file.name.toLowerCase().endsWith(".docx")) return;
      const view = created[idx];
      void extractDocxImages(file).then(({ images, wmfCount }) => {
        if (images.length === 0 && wmfCount === 0) return;
        // File có thể đã bị xóa trong lúc giải nén — chỉ cập nhật
        // khi view còn tồn tại (so theo đúng đối tượng).
        if (!viewsRef.current.includes(view)) {
          for (const img of images) URL.revokeObjectURL(img.url);
          return;
        }
        const updated = viewsRef.current.map((v) =>
          v === view ? { ...v, images, wmfCount } : v
        );
        viewsRef.current = updated;
        onFilesChange?.(updated);
      });
    });
  }

  function removeFile(index: number) {
    const removed = viewsRef.current[index];
    if (removed) revokeSourceFileViews([removed]);
    const nextViews = viewsRef.current.filter((_, i) => i !== index);
    viewsRef.current = nextViews;
    setFiles((prev) => prev.filter((_, i) => i !== index));
    // Trang cha nhận danh sách mới (rỗng khi xóa hết) nên tab Đề Gốc
    // cũng gỡ khung xem file đó theo — không bao giờ còn khung trống.
    onFilesChange?.(nextViews);
  }

  async function extractOne(
    file: File,
    onProgress?: (msg: string) => void
  ): Promise<ExtractResult> {
    const fd = new FormData();
    fd.append("file", file);
    let res: Response;
    try {
      res = await fetch("/api/ai/extract", { method: "POST", body: fd });
    } catch {
      // Trình duyệt mất kết nối trong lúc gửi/chờ (thường do mạng trường
      // cắt kết nối im lặng). Đây không phải lỗi key hay model.
      throw new Error(
        "Mất kết nối trong lúc chờ AI (Failed to fetch). Máy chủ vẫn đang chạy — thầy bấm lại nút \"AI bóc tách đề gốc\" 1 lần, đừng tải lại trang."
      );
    }
    const contentType = res.headers.get("content-type") ?? "";
    // Luồng tiến độ NDJSON (nhánh PDF có key / ảnh): đọc từng dòng,
    // cứ có dòng progress thì hiện lên để thầy biết máy chủ vẫn chạy.
    if (
      contentType.includes("ndjson") ||
      contentType.includes("text/event-stream")
    ) {
      if (!res.body) {
        throw new Error("Máy chủ không trả dữ liệu về. Thử bấm lại 1 lần.");
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let idx = buf.indexOf("\n");
        while (idx >= 0) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + 1);
          idx = buf.indexOf("\n");
          if (!line) continue;
          let msg: Record<string, unknown>;
          try {
            msg = JSON.parse(line) as Record<string, unknown>;
          } catch {
            continue;
          }
          if (msg.type === "progress" && typeof msg.message === "string") {
            onProgress?.(msg.message);
          } else if (msg.type === "done") {
            return {
              text: typeof msg.text === "string" ? msg.text : "",
              truncated: Boolean(msg.truncated),
              sourceType:
                typeof msg.sourceType === "string"
                  ? msg.sourceType
                  : file.type,
            };
          } else if (msg.type === "error") {
            throw new Error(
              (typeof msg.error === "string" && msg.error) ||
                "AI bóc tách file thất bại."
            );
          }
        }
      }
      throw new Error(
        "Máy chủ ngắt kết nối giữa chừng mà chưa trả kết quả. Thầy bấm lại nút \"AI bóc tách đề gốc\" 1 lần."
      );
    }
    // JSON thường (nhánh text/docx/pdf không key): giữ như trước.
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(
        (typeof data?.error === "string" && data.error) ||
          apiErrorMessage(res, "AI bóc tách file thất bại.")
      );
    }
    return {
      text: typeof data?.text === "string" ? data.text : "",
      truncated: Boolean(data?.truncated),
      sourceType:
        typeof data?.sourceType === "string" ? data.sourceType : file.type,
    };
  }

  async function handleExtract() {
    if (files.length === 0) {
      setError("Vui lòng chọn ít nhất 1 file đề gốc (.docx, .pdf hoặc ảnh).");
      return;
    }
    setExtracting(true);
    setError("");
    setProgress("Đã gửi file, đang chờ AI đọc đề…");
    try {
      const parts: string[] = [];
      let anyTruncated = false;
      let lastType = "";
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const r = await extractOne(file, (msg) =>
          setProgress(
            files.length > 1 ? `File ${i + 1}/${files.length}: ${msg}` : msg
          )
        );
        if (r.text.trim()) parts.push(r.text.trim());
        if (r.truncated) anyTruncated = true;
        lastType = r.sourceType || lastType;
      }
      const combined = parts.join("\n\n---\n\n");
      if (!combined.trim()) {
        setError(
          "AI không bóc được chữ nào từ file. Hãy thử file rõ nét hơn hoặc nhập văn bản thủ công."
        );
        return;
      }
      onChange(combined);
      setTruncated(anyTruncated);
      onTruncatedChange?.(anyTruncated);
      setSourceType(lastType);
      setShowTextInput(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "AI bóc tách file thất bại.");
    } finally {
      setExtracting(false);
      setProgress("");
    }
  }

  /** Dán ảnh trực tiếp bằng Ctrl+V khi đang đứng trong khung nạp đề. */
  function handlePaste(e: React.ClipboardEvent) {
    const pasted = e.clipboardData?.files;
    if (pasted && pasted.length > 0) {
      e.preventDefault();
      addFiles(pasted);
    }
  }

  return (
    <div>
      <p className="muted" style={{ fontSize: "0.9rem" }}>
        Tải đề gốc (.docx, .pdf hoặc ảnh chụp đề), dán ảnh bằng Ctrl+V, hoặc
        nhập văn bản trực tiếp. AI sẽ bóc chữ rồi sinh đề tương tự từ đó.
      </p>

      <div
        className="dropzone"
        style={{
          border: "2px dashed #d1d5db",
          borderRadius: "0.75rem",
          padding: "2rem 1rem",
          textAlign: "center",
          color: "#6b7280",
          cursor: disabled ? "not-allowed" : "pointer",
          ...(dragOver
            ? { borderColor: "#2563eb", background: "#eff6ff" }
            : undefined),
        }}
        onClick={() => !disabled && inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          addFiles(e.dataTransfer.files);
        }}
        onPaste={handlePaste}
        tabIndex={0}
      >
        <br />
        hoặc bấm vào khung này rồi dán ảnh bằng Ctrl+V
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        multiple
        style={{ display: "none" }}
        onChange={(e) => {
          addFiles(e.target.files);
          e.target.value = "";
        }}
      />

      {files.length > 0 && (
        <ul style={{ margin: "0.75rem 0 0", paddingLeft: "1.25rem" }}>
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} style={{ fontSize: "0.95rem" }}>
              {f.name} — {(f.size / 1024 / 1024).toFixed(2)} MB{" "}
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={() => removeFile(i)}
                disabled={disabled || extracting}
              >
                Xóa
              </button>
            </li>
          ))}
        </ul>
      )}

      <div
        style={{
          display: "flex",
          gap: "0.5rem",
          flexWrap: "wrap",
          marginTop: "0.75rem",
        }}
      >
        <button
          type="button"
          className="btn btn-primary"
          onClick={handleExtract}
          disabled={disabled || extracting || files.length === 0}
        >
          {extracting ? "AI đang bóc tách..." : "AI bóc tách đề gốc"}
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => setShowTextInput((v) => !v)}
          disabled={disabled}
        >
          {showTextInput ? "Ẩn ô nhập văn bản" : "Nhập văn bản"}
        </button>
      </div>

      {extracting && progress && (
        <div className="alert" style={{ marginTop: "0.75rem" }}>
          {progress}
        </div>
      )}

      {error && <div className="alert alert-error">{error}</div>}

      {truncated && (
        <div className="alert alert-warn">
          Lưu ý: văn bản đề gốc đã bị cắt ngắn do quá dài. Một số câu cuối có
          thể thiếu — hãy kiểm tra lại và bổ sung thủ công ở ô bên dưới nếu cần.
        </div>
      )}
      {sourceType && !truncated && (
        <p className="muted" style={{ fontSize: "0.85rem" }}>
          Đã bóc tách từ: {sourceType}
        </p>
      )}

      {showTextInput && (
        <div style={{ marginTop: "0.75rem" }}>
          <label className="label">Văn bản đề gốc</label>
          <textarea
            className="textarea"
            style={{ minHeight: "180px" }}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder="Dán hoặc gõ nội dung đề gốc / bài tập mẫu vào đây... (gõ $...$ để viết công thức toán)"
            disabled={disabled}
          />
          <p className="muted" style={{ fontSize: "0.85rem" }}>
            {value.trim().length.toLocaleString("vi-VN")} ký tự
          </p>
        </div>
      )}
    </div>
  );
}
