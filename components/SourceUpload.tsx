"use client";

import { useRef, useState } from "react";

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
  disabled,
}: SourceUploadProps) {
  const [files, setFiles] = useState<File[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [error, setError] = useState("");
  const [truncated, setTruncated] = useState(false);
  const [sourceType, setSourceType] = useState("");
  const [showTextInput, setShowTextInput] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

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
    setFiles((prev) => [...prev, ...incoming]);
  }

  function removeFile(index: number) {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  }

  async function extractOne(file: File): Promise<ExtractResult> {
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/ai/extract", { method: "POST", body: fd });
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
    try {
      const parts: string[] = [];
      let anyTruncated = false;
      let lastType = "";
      for (const file of files) {
        const r = await extractOne(file);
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
