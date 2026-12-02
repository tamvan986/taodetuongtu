"use client";

import { useEffect, useState } from "react";
import { GEMINI_MODELS } from "@/lib/exam-types";

interface SavedKey {
  /** GET /api/teacher/gemini-keys chỉ trả {index, masked} — không có label/status. */
  index?: number;
  masked: string;
  label?: string;
  status?: string;
}

interface GeminiKeyFormProps {
  /** Gọi sau khi lưu key thành công (để trang cha tải lại lượt dùng thử...). */
  onSaved?: () => void;
}

/** GEMINI_MODELS có thể là string[] hoặc {value,label}[] — chuẩn hoá cả hai. */
function modelOptions(): { value: string; label: string }[] {
  const list = GEMINI_MODELS as unknown as (
    | string
    | { value: string; label?: string }
  )[];
  if (!Array.isArray(list)) return [];
  return list.map((m) =>
    typeof m === "string" ? { value: m, label: m } : { value: m.value, label: m.label ?? m.value }
  );
}

export default function GeminiKeyForm({ onSaved }: GeminiKeyFormProps) {
  const [keys, setKeys] = useState<SavedKey[]>([]);
  const [model, setModel] = useState("");
  const [keyInput, setKeyInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [isError, setIsError] = useState(false);

  const models = modelOptions();

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/teacher/gemini-keys");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status !== 401) {
          setIsError(true);
          setMsg(data?.error || "Không tải được trạng thái Gemini Key.");
        }
        return;
      }
      setKeys(Array.isArray(data?.keys) ? data.keys : []);
      if (typeof data?.model === "string" && data.model) setModel(data.model);
      else if (models.length > 0) setModel(models[0].value);
    } catch {
      setIsError(true);
      setMsg("Không kết nối được máy chủ.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function save() {
    if (!keyInput.trim()) {
      setIsError(true);
      setMsg("Vui lòng nhập Gemini API Key.");
      return;
    }
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch("/api/teacher/gemini-keys", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keys: [keyInput.trim()], model: model || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setIsError(true);
        setMsg(
          (typeof data?.error === "string" && data.error) ||
            (res.status === 400
              ? "Key chưa đúng định dạng. Hãy kiểm tra lại key."
              : "Không lưu được API Key.")
        );
        return;
      }
      setKeyInput("");
      setIsError(false);
      setMsg("Đã lưu Gemini API Key của bạn.");
      await load();
      onSaved?.();
    } catch {
      setIsError(true);
      setMsg("Không kết nối được máy chủ.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <p>
        Trạng thái:{" "}
        {loading ? (
          <span className="badge badge-gray">Đang tải...</span>
        ) : keys.length > 0 ? (
          <span className="badge badge-green">Đã có key</span>
        ) : (
          <span className="badge badge-yellow">Chưa có key</span>
        )}
      </p>
      {keys.length > 0 && (
        <ul style={{ margin: "0.5rem 0", paddingLeft: "1.25rem" }}>
          {keys.map((k, i) => (
            <li key={`${k.masked}-${i}`} style={{ fontSize: "0.95rem" }}>
              {typeof k.index === "number" ? `Key ${k.index + 1}: ` : ""}
              <code>{k.masked}</code>
            </li>
          ))}
        </ul>
      )}
      <p className="muted" style={{ fontSize: "0.9rem" }}>
        Key dùng để gọi AI sinh đề tương tự. Lấy key miễn phí tại{" "}
        <a
          href="https://aistudio.google.com/apikey"
          target="_blank"
          rel="noreferrer"
        >
          Google AI Studio
        </a>
        . Key chỉ lưu theo tài khoản của thầy, AI được gọi phía server nên key
        không lộ ra trình duyệt của người khác.
      </p>
      <div className="form-row">
        <div style={{ flex: 2 }}>
          <label className="label">Gemini API Key</label>
          <input
            className="input"
            type="password"
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
            placeholder="Dán Gemini API Key vào đây"
            autoComplete="off"
            disabled={busy}
          />
        </div>
        <div>
          <label className="label">Model AI</label>
          <select
            className="select"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            disabled={busy}
          >
            {models.length === 0 ? (
              <option value="">Mặc định</option>
            ) : (
              models.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))
            )}
          </select>
        </div>
        <div style={{ flex: "0 0 auto", alignSelf: "flex-end" }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={save}
            disabled={busy || !keyInput.trim()}
          >
            {busy ? "Đang lưu..." : "Lưu / Test key"}
          </button>
        </div>
      </div>
      <p className="muted" style={{ fontSize: "0.85rem" }}>
        Model đang chọn: <strong>{model || "mặc định"}</strong>. Đổi model cần
        nhập lại key rồi bấm Lưu. Lưu ý: bấm Lưu sẽ thay toàn bộ danh sách key
        hiện có bằng key vừa nhập (mỗi tài khoản lưu tối đa 5 key).
      </p>
      {msg && (
        <div className={`alert ${isError ? "alert-error" : "alert-ok"}`}>
          {msg}
        </div>
      )}
    </div>
  );
}
