// Trang Lịch sử: danh sách đề đã tạo của giáo viên.
// - Gọi GET /api/exams, ô tìm kiếm theo tên/môn/lớp.
// - Bấm vào đề -> mở lại ở trang chính với ?examId=
//   (trang chính tự load đề khi có param này).
// - Nút Xuất Word lại, nút Xóa, nút Sao lưu JSON và Khôi phục từ file JSON.

"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface ExamSummary {
  id: number;
  title: string;
  subject: string;
  grade: string;
  topic?: string | null;
  mode?: string;
  questionCount?: number;
  createdAt?: string;
}

function fmtDate(v?: string): string {
  if (!v) return "";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
}

export default function LichSuPage() {
  const [exams, setExams] = useState<ExamSummary[]>([]);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/exams", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Không tải được lịch sử.");
      setExams(Array.isArray(data.exams) ? data.exams : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không tải được lịch sử.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = exams.filter((e) => {
    const needle = q.trim().toLowerCase();
    if (!needle) return true;
    return `${e.title} ${e.subject} ${e.grade} ${e.topic ?? ""}`
      .toLowerCase()
      .includes(needle);
  });

  async function handleDelete(id: number, title: string) {
    if (!window.confirm(`Xóa đề “${title}”? Hành động này không thể hoàn tác.`)) {
      return;
    }
    setDeletingId(id);
    setNotice("");
    try {
      const res = await fetch(`/api/exams/${id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Không xóa được đề.");
      setExams((list) => list.filter((e) => e.id !== id));
      setNotice("Đã xóa đề.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không xóa được đề.");
    } finally {
      setDeletingId(null);
    }
  }

  async function handleBackup() {
    setNotice("");
    setError("");
    try {
      const res = await fetch("/api/exams/backup", { cache: "no-store" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || "Không sao lưu được.");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `sao-luu-de-thi-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice("Đã tải file sao lưu JSON.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không sao lưu được.");
    }
  }

  async function handleRestoreFile(file: File) {
    setNotice("");
    setError("");
    try {
      const text = await file.text();
      const backup = JSON.parse(text);
      const res = await fetch("/api/exams/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ backup }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Không khôi phục được.");
      setNotice(`Đã khôi phục ${data.imported ?? 0} đề.`);
      await load();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "File khôi phục không hợp lệ."
      );
    }
  }

  return (
    <main style={{ maxWidth: 900, margin: "0 auto", padding: 24 }}>
      <h1>Lịch sử đề đã tạo</h1>
      <p>
        Bấm vào một đề để mở lại ở trang chính và chỉnh sửa / xuất Word.
      </p>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Tìm theo tên đề, môn, lớp…"
          style={{ flex: 1, minWidth: 220, padding: "8px 12px" }}
        />
        <button type="button" onClick={handleBackup}>
          Sao lưu JSON
        </button>
        <button type="button" onClick={() => fileRef.current?.click()}>
          Khôi phục từ file JSON
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void handleRestoreFile(f);
          }}
        />
      </div>

      {error && <p style={{ color: "red" }}>{error}</p>}
      {notice && <p style={{ color: "green" }}>{notice}</p>}
      {loading && <p>Đang tải…</p>}

      {!loading && filtered.length === 0 && (
        <p>Chưa có đề nào{ q.trim() ? " khớp với tìm kiếm." : "."}</p>
      )}

      <ul style={{ listStyle: "none", padding: 0 }}>
        {filtered.map((e) => (
          <li
            key={e.id}
            style={{
              border: "1px solid #ddd",
              borderRadius: 8,
              padding: 12,
              marginBottom: 10,
            }}
          >
            <a
              href={`/?examId=${e.id}`}
              style={{ fontWeight: 600, fontSize: 16 }}
            >
              {e.title}
            </a>
            <div style={{ color: "#555", marginTop: 4 }}>
              {e.subject} · Lớp {e.grade}
              {e.topic ? ` · ${e.topic}` : ""}
              {typeof e.questionCount === "number"
                ? ` · ${e.questionCount} câu`
                : ""}
              {e.createdAt ? ` · ${fmtDate(e.createdAt)}` : ""}
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <a href={`/api/exams/${e.id}/export`}>Xuất Word</a>
              <button
                type="button"
                onClick={() => void handleDelete(e.id, e.title)}
                disabled={deletingId === e.id}
              >
                {deletingId === e.id ? "Đang xóa…" : "Xóa"}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}
