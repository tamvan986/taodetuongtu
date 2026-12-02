// Trang Cài đặt Key Gemini.
// - Nhập nhiều khóa Gemini (thêm/xóa từng key, tối đa 5).
// - Chọn model (dropdown GEMINI_MODELS, mặc định gemini-3.8-flash).
// - Nút Lưu gọi PUT /api/teacher/gemini-keys.
// - Hiện số lượt còn lại + trạng thái Pro (GET /api/teacher/trials).
// Ghi chú: key lưu theo tài khoản, chỉ dùng để gọi Gemini phía server,
// không bao giờ hiển thị đầy đủ ra ngoài.

"use client";

import { useEffect, useState } from "react";
import { GEMINI_MODELS } from "@/lib/exam-types";

const MAX_KEYS = 5;

interface ModelOption {
  value: string;
  label: string;
}

/** GEMINI_MODELS có thể là string[] hoặc {value,label}[] — chuẩn hoá. */
function modelOptions(): ModelOption[] {
  const list = GEMINI_MODELS as unknown as (string | { value: string; label?: string })[];
  if (!Array.isArray(list)) return [{ value: "gemini-3.8-flash", label: "gemini-3.8-flash" }];
  return list.map((m) =>
    typeof m === "string" ? { value: m, label: m } : { value: m.value, label: m.label ?? m.value }
  );
}

export default function CaiDatPage() {
  const [keys, setKeys] = useState<string[]>([""]);
  const [savedKeys, setSavedKeys] = useState<{ index: number; masked: string }[]>([]);
  const [model, setModel] = useState("gemini-3.8-flash");
  const [remaining, setRemaining] = useState<number | null>(null);
  const [generationsUsed, setGenerationsUsed] = useState(0);
  const [isPro, setIsPro] = useState(false);
  const [proExpiresAt, setProExpiresAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const [keysRes, trialsRes] = await Promise.all([
          fetch("/api/teacher/gemini-keys", { cache: "no-store" }),
          fetch("/api/teacher/trials", { cache: "no-store" }),
        ]);
        const keysData = await keysRes.json().catch(() => ({}));
        if (keysRes.ok) {
          setSavedKeys(Array.isArray(keysData.keys) ? keysData.keys : []);
          if (typeof keysData.model === "string" && keysData.model) {
            setModel(keysData.model);
          }
        } else {
          setError(keysData?.error || "Không tải được cài đặt key.");
        }
        const trialsData = await trialsRes.json().catch(() => ({}));
        if (trialsRes.ok) {
          setRemaining(
            typeof trialsData.remaining === "number" ? trialsData.remaining : null
          );
          setGenerationsUsed(trialsData.generationsUsed ?? 0);
          setIsPro(Boolean(trialsData.isPro));
          setProExpiresAt(trialsData.proExpiresAt ?? null);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Không tải được cài đặt.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  function updateKey(i: number, value: string) {
    setKeys((list) => list.map((k, idx) => (idx === i ? value : k)));
  }

  function addKey() {
    if (keys.length >= MAX_KEYS) return;
    setKeys((list) => [...list, ""]);
  }

  function removeKey(i: number) {
    setKeys((list) => (list.length <= 1 ? [""] : list.filter((_, idx) => idx !== i)));
  }

  async function handleSave() {
    setError("");
    setNotice("");
    const trimmed = keys.map((k) => k.trim()).filter(Boolean);
    if (trimmed.length === 0 && savedKeys.length === 0) {
      setError("Vui lòng nhập ít nhất 1 khóa Gemini (bắt đầu bằng “AIza” hoặc “AQ.”).");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/teacher/gemini-keys", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keys: trimmed, model }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Không lưu được key.");
      setSavedKeys(Array.isArray(data.keys) ? data.keys : []);
      setKeys([""]);
      setNotice("Đã lưu khóa Gemini và model.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không lưu được key.");
    } finally {
      setSaving(false);
    }
  }

  const options = modelOptions();

  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: 24 }}>
      <h1>Cài đặt Key Gemini</h1>
      <p>
        Khóa Gemini lưu theo tài khoản của thầy/cô và chỉ dùng để gọi Gemini
        phía server khi sinh đề. Khóa không bao giờ hiển thị đầy đủ ra ngoài.
      </p>

      {loading && <p>Đang tải…</p>}
      {error && <p style={{ color: "red" }}>{error}</p>}
      {notice && <p style={{ color: "green" }}>{notice}</p>}

      <section
        style={{
          border: "1px solid #ddd",
          borderRadius: 8,
          padding: 16,
          marginBottom: 16,
        }}
      >
        <h2 style={{ marginTop: 0 }}>Lượt dùng thử / Pro</h2>
        <p>
          {isPro ? (
            <>
              Tài khoản <strong>Pro</strong>
              {proExpiresAt
                ? ` — hết hạn ngày ${new Date(proExpiresAt).toLocaleDateString("vi-VN")}`
                : ""}
              . Sinh đề không giới hạn.
            </>
          ) : (
            <>
              Còn lại{" "}
              <strong>
                {remaining === null
                  ? "…"
                  : remaining === Infinity
                    ? "không giới hạn"
                    : `${remaining}/5`}
              </strong>{" "}
              lượt sinh đề miễn phí (đã dùng {generationsUsed} lượt).
              Hết lượt miễn phí cần nâng cấp Pro (liên hệ quản trị viên).
            </>
          )}
        </p>
      </section>

      <section
        style={{ border: "1px solid #ddd", borderRadius: 8, padding: 16 }}
      >
        <h2 style={{ marginTop: 0 }}>Khóa Gemini của bạn</h2>

        {savedKeys.length > 0 && (
          <div style={{ marginBottom: 12 }}>
            <div>Khóa đã lưu:</div>
            <ul>
              {savedKeys.map((k) => (
                <li key={k.index}>
                  Key {k.index + 1}: <code>{k.masked}</code>
                </li>
              ))}
            </ul>
            <p style={{ color: "#555" }}>
              Nhập lại toàn bộ danh sách khóa bên dưới rồi bấm Lưu để thay
              đổi (kể cả khi chỉ muốn xóa 1 khóa).
            </p>
          </div>
        )}

        {keys.map((k, i) => (
          <div key={i} style={{ display: "flex", gap: 8, marginBottom: 8 }}>
            <input
              type="password"
              value={k}
              onChange={(e) => updateKey(i, e.target.value)}
              placeholder={`Khóa Gemini ${i + 1} (AIza… hoặc AQ.…)`}
              autoComplete="off"
              style={{ flex: 1, padding: "8px 12px" }}
            />
            <button type="button" onClick={() => removeKey(i)}>
              Xóa
            </button>
          </div>
        ))}

        <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
          <button
            type="button"
            onClick={addKey}
            disabled={keys.length >= MAX_KEYS}
          >
            Thêm khóa
          </button>
          <span style={{ color: "#555", alignSelf: "center" }}>
            Tối đa {MAX_KEYS} khóa.
          </span>
        </div>

        <label style={{ display: "block", marginBottom: 4 }}>
          Model Gemini
        </label>
        <select
          value={model}
          onChange={(e) => setModel(e.target.value)}
          style={{ padding: "8px 12px", marginBottom: 16, width: "100%" }}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>

        <div>
          <button type="button" onClick={() => void handleSave()} disabled={saving}>
            {saving ? "Đang lưu…" : "Lưu"}
          </button>
        </div>
      </section>
    </main>
  );
}
