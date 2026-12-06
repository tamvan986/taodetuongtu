"use client";

/**
 * Trang chính: Tạo Đề Thi Tương Tự.
 *
 * LƯU Ý VỀ XÁC THỰC: file này là client component theo yêu cầu giao việc,
 * nên không gọi được getSession() (hàm server-only đọc cookie) và không
 * import được Header (async server component — layout.tsx đã render sẵn
 * Header ở trên mọi trang). Trang kiểm tra phiên bằng GET
 * /api/teacher/trials khi mở trang: nếu API trả 401 thì chuyển về /login.
 * Nếu cần chặn phía server, bạn scaffold thêm vào layout/middleware mà
 * không cần sửa file này.
 */
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import SourceUpload from "@/components/SourceUpload";
import GenConfigForm from "@/components/GenConfigForm";
import ResultTabs, {
  normalizeParts,
  type GeneratedExam,
  type ResultTabId,
} from "@/components/ResultTabs";
import GeminiKeyForm from "@/components/GeminiKeyForm";
import {
  DEFAULT_MATRIX,
  FREE_GENERATIONS,
  type ExamParts,
  type GenConfig,
} from "@/lib/exam-types";
import type { SourceFileView } from "@/lib/source-files";

const DEFAULT_CONFIG: GenConfig = {
  subject: "",
  grade: "",
  topic: "",
  mode: "full",
  structure: "same",
  matrix: { ...DEFAULT_MATRIX },
  difficulty: "same",
  similarity: "same-type",
  tikz: "auto",
  count: 1,
  durationMinutes: 90,
  schoolHeader: "SỞ GIÁO DỤC VÀ ĐÀO TẠO",
  examTitle: "ĐỀ KIỂM TRA TƯƠNG TỰ",
  extraRequirements: "",
  includeSolutions: true,
  questionType: "auto",
  singleCount: 3,
};

interface TrialsInfo {
  /** null = Pro, không giới hạn (API trả remaining: null khi Pro). */
  remaining: number | null;
  isPro: boolean;
  generationsUsed?: number;
}

function generateErrorMessage(res: Response, fallback: string): string {
  if (res.status === 400)
    return "Chưa có Gemini API Key hoặc thiếu đề gốc. Hãy nhập key ở mục Gemini rồi thử lại.";
  if (res.status === 401) return "Phiên đăng nhập đã hết. Hãy đăng nhập lại.";
  if (res.status === 403)
    return "Bạn đã hết lượt dùng thử miễn phí. Hãy nâng cấp Pro để tiếp tục sinh đề.";
  if (res.status === 429)
    return "AI đang quá tải. Vui lòng chờ ít phút rồi thử lại.";
  if (res.status === 502)
    return "AI tạm thời không phản hồi. Vui lòng thử lại sau ít phút.";
  return fallback;
}

/**
 * Gộp cấu hình đã lưu của đề (cột config JSONB, có thể thiếu trường hoặc
 * chứa giá trị cũ) lên trên cấu hình mặc định, chỉ giữ giá trị hợp lệ.
 * subject/grade/title lấy từ dòng đề nếu cấu hình không có.
 */
function mergeConfig(
  raw: unknown,
  exam: { subject?: string; grade?: string; title?: string }
): GenConfig {
  const c = (raw ?? {}) as Partial<GenConfig>;
  const str = (v: unknown, fallback = ""): string =>
    typeof v === "string" ? v : fallback;
  const pick = <T extends string>(
    v: unknown,
    allowed: readonly T[],
    fallback: T
  ): T =>
    typeof v === "string" && (allowed as readonly string[]).includes(v)
      ? (v as T)
      : fallback;
  const num = (v: unknown, fallback: number, min: number, max: number) =>
    typeof v === "number" && Number.isFinite(v)
      ? Math.min(max, Math.max(min, Math.floor(v)))
      : fallback;
  const matrixRaw = (c.matrix ?? {}) as Partial<{
    mcq: number;
    tf: number;
    short: number;
    essay: number;
  }>;
  return {
    subject: str(c.subject) || str(exam.subject),
    grade: str(c.grade) || str(exam.grade),
    topic: str(c.topic),
    mode: pick(c.mode, ["full", "single"], "full"),
    structure: pick(c.structure, ["same", "matrix"], "same"),
    matrix: {
      mcq: num(matrixRaw.mcq, DEFAULT_MATRIX.mcq, 0, 50),
      tf: num(matrixRaw.tf, DEFAULT_MATRIX.tf, 0, 20),
      short: num(matrixRaw.short, DEFAULT_MATRIX.short, 0, 20),
      essay: num(matrixRaw.essay, DEFAULT_MATRIX.essay, 0, 10),
    },
    difficulty: pick(
      c.difficulty,
      ["same", "easier", "harder", "advanced"],
      "same"
    ),
    similarity: pick(c.similarity, ["numbers", "same-type", "new"], "same-type"),
    tikz: pick(c.tikz, ["auto", "force", "none"], "auto"),
    count: num(c.count, 1, 1, 5),
    durationMinutes: num(c.durationMinutes, 90, 5, 300),
    schoolHeader: str(c.schoolHeader, DEFAULT_CONFIG.schoolHeader),
    examTitle: str(c.examTitle) || str(exam.title, DEFAULT_CONFIG.examTitle),
    extraRequirements: str(c.extraRequirements),
    includeSolutions:
      typeof c.includeSolutions === "boolean" ? c.includeSolutions : true,
    questionType: pick<"auto" | "mcq" | "tf" | "short" | "essay">(
      c.questionType ?? "auto",
      ["auto", "mcq", "tf", "short", "essay"],
      "auto"
    ),
    singleCount: num(c.singleCount, 3, 1, 20),
  };
}

/**
 * Đọc ?examId= từ URL (trang Lịch sử link tới /?examId=<id>) và gọi loader
 * một lần cho mỗi id. Tách riêng để bọc trong <Suspense> — useSearchParams
 * bắt buộc phải nằm trong Suspense boundary khi build.
 */
function ExamIdLoader({ onExamId }: { onExamId: (id: string) => void }) {
  const searchParams = useSearchParams();
  const examId = searchParams.get("examId");
  const handledRef = useRef<string | null>(null);
  useEffect(() => {
    if (examId && handledRef.current !== examId) {
      handledRef.current = examId;
      onExamId(examId);
    }
  }, [examId, onExamId]);
  return null;
}

export default function HomePage() {
  const router = useRouter();
  const [sourceText, setSourceText] = useState("");
  const [sourceTruncated, setSourceTruncated] = useState(false);
  /**
   * File gốc đang đính kèm (đã có sẵn blob URL xem trước, do SourceUpload
   * cấp). Tab "Đề Gốc Nguồn" dùng nó để nhúng xem lại file gốc — đồ thị,
   * bảng biến thiên trong PDF/ảnh. Rỗng khi chưa tải file, chỉ nhập văn
   * bản, hoặc đã xóa hết file (lúc đó tab cũng không hiện khung xem).
   */
  const [sourceFiles, setSourceFiles] = useState<SourceFileView[]>([]);
  const [config, setConfig] = useState<GenConfig>(DEFAULT_CONFIG);
  const [trials, setTrials] = useState<TrialsInfo | null>(null);
  const [trialsError, setTrialsError] = useState("");
  const [exams, setExams] = useState<GeneratedExam[]>([]);
  const [selectedExamId, setSelectedExamId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ResultTabId>("source");
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refining, setRefining] = useState(false);
  const [variantsBusy, setVariantsBusy] = useState(false);
  const [refineInstruction, setRefineInstruction] = useState("");
  const [variants, setVariants] = useState<
    { code: string; parts: ExamParts }[]
  >([]);
  const [exportCode, setExportCode] = useState("A");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loadingExam, setLoadingExam] = useState(false);

  const selectedExam = useMemo(
    () => exams.find((e) => e.id === selectedExamId) ?? exams[0] ?? null,
    [exams, selectedExamId]
  );

  const outOfTurns =
    trials !== null && !trials.isPro && (trials.remaining ?? 0) <= 0;
  const canGenerate =
    !generating && !outOfTurns && sourceText.trim().length > 0;

  async function loadTrials() {
    try {
      const res = await fetch("/api/teacher/trials");
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setTrialsError(
          (typeof data?.error === "string" && data.error) ||
            "Không tải được số lượt còn lại."
        );
        return;
      }
      setTrials({
        remaining:
          typeof data?.remaining === "number" ? data.remaining : null,
        isPro: Boolean(data?.isPro),
        generationsUsed:
          typeof data?.generationsUsed === "number"
            ? data.generationsUsed
            : undefined,
      });
    } catch {
      setTrialsError("Không kết nối được máy chủ.");
    }
  }

  useEffect(() => {
    loadTrials();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Mở lại đề từ trang Lịch sử (/?examId=<id>): tải đề rồi nạp vào state
   * trang — đề được chọn, đề gốc, cấu hình và mã đề — để sửa/xuất Word tiếp.
   * Id không tồn tại hoặc không thuộc thầy (API trả 404) thì báo lỗi tiếng
   * Việt và bỏ qua param. Sau khi xử lý xong thì gỡ ?examId khỏi URL để
   * tải lại trang không nạp lại đề cũ.
   */
  const loadExamById = useCallback(
    async (rawId: string) => {
      const id = rawId.trim();
      setLoadingExam(true);
      setError("");
      setNotice("");
      let goLogin = false;
      try {
        const res = await fetch(`/api/exams/${encodeURIComponent(id)}`);
        const data = await res.json().catch(() => ({}));
        if (res.status === 401) {
          goLogin = true;
          router.replace("/login");
          return;
        }
        if (!res.ok) {
          setError(
            (typeof data?.error === "string" && data.error) ||
              "Không mở được đề thi này. Hãy thử lại từ trang Lịch sử."
          );
          return;
        }
        const exam = (data?.exam ?? {}) as Record<string, unknown>;
        if (!exam || typeof exam !== "object" || exam.parts === undefined) {
          setError("Không mở được đề thi này (dữ liệu đề không hợp lệ).");
          return;
        }
        const loaded: GeneratedExam = {
          id: String(exam.id ?? id),
          title:
            typeof exam.title === "string" && exam.title.trim()
              ? exam.title
              : "Đề thi",
          subject:
            typeof exam.subject === "string" ? exam.subject : undefined,
          grade: typeof exam.grade === "string" ? exam.grade : undefined,
          parts: normalizeParts(exam.parts),
        };
        setExams([loaded]);
        setSelectedExamId(loaded.id);
        setSourceText(
          typeof exam.sourceText === "string" ? exam.sourceText : ""
        );
        setSourceTruncated(false);
        setVariants(
          Array.isArray(exam.variants)
            ? (
                exam.variants as Record<string, unknown>[]
              ).map((v) => ({
                code: typeof v.code === "string" ? v.code : "?",
                parts: normalizeParts(v.parts),
              }))
            : []
        );
        setConfig(
          mergeConfig(exam.config, {
            subject: loaded.subject,
            grade: loaded.grade,
            title: loaded.title,
          })
        );
        setActiveTab("generated");
        setNotice(
          `Đã mở đề "${loaded.title}" — bạn có thể sửa trực tiếp từng câu rồi bấm Lưu hoặc Xuất Word.`
        );
      } catch {
        setError("Không kết nối được máy chủ nên không mở được đề thi này.");
      } finally {
        setLoadingExam(false);
        if (!goLogin) router.replace("/", { scroll: false });
      }
    },
    [router]
  );

  function handlePartsChange(examId: string, parts: ExamParts) {
    setExams((prev) =>
      prev.map((e) => (e.id === examId ? { ...e, parts } : e))
    );
  }

  function handleTitleChange(examId: string, title: string) {
    setExams((prev) =>
      prev.map((e) => (e.id === examId ? { ...e, title } : e))
    );
  }

  async function handleGenerate() {
    if (!sourceText.trim()) {
      setError("Hãy nạp đề gốc trước: tải file hoặc nhập văn bản đề gốc.");
      return;
    }
    if (outOfTurns) {
      setError(
        "Bạn đã hết lượt dùng thử miễn phí. Hãy nâng cấp Pro để tiếp tục sinh đề."
      );
      return;
    }
    setGenerating(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/ai/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceText: sourceText.trim(),
          config,
          title: config.examTitle,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401) {
          router.replace("/login");
          return;
        }
        setError(
          (typeof data?.error === "string" && data.error) ||
            generateErrorMessage(res, "AI sinh đề thất bại.")
        );
        return;
      }
      const list = Array.isArray(data?.exams) ? data.exams : [];
      const normalized: GeneratedExam[] = list.map(
        (e: Record<string, unknown>, i: number) => ({
          id: String(e.id ?? `gen-${Date.now()}-${i}`),
          title:
            typeof e.title === "string" && e.title.trim()
              ? e.title
              : `${config.examTitle} ${i + 1}`,
          subject: typeof e.subject === "string" ? e.subject : undefined,
          grade: typeof e.grade === "string" ? e.grade : undefined,
          parts: normalizeParts(e.parts),
        })
      );
      if (normalized.length === 0) {
        setError("AI không sinh được đề nào. Hãy thử lại hoặc đổi yêu cầu.");
        return;
      }
      setExams(normalized);
      setSelectedExamId(normalized[0].id);
      setVariants([]);
      loadTrials();
      setActiveTab("generated");
      setNotice(
        `AI đã sinh ${normalized.length} đề tương tự. Hãy kiểm tra từng câu, sửa trực tiếp rồi bấm Lưu.`
      );
    } catch {
      setError("Không kết nối được máy chủ. Vui lòng thử lại.");
    } finally {
      setGenerating(false);
    }
  }

  async function handleSave() {
    if (!selectedExam) return;
    if (!selectedExam.title.trim()) {
      setError("Vui lòng nhập tên đề trước khi lưu.");
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/exams/${selectedExam.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: selectedExam.title.trim(),
          parts: selectedExam.parts,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          (typeof data?.error === "string" && data.error) ||
            "Không lưu được đề thi."
        );
        return;
      }
      setNotice("Đã lưu đề thi.");
    } catch {
      setError("Không kết nối được máy chủ. Vui lòng thử lại.");
    } finally {
      setSaving(false);
    }
  }

  async function handleRefine() {
    if (!selectedExam) return;
    if (!refineInstruction.trim()) {
      setError("Hãy nhập yêu cầu tinh chỉnh cho AI (ví dụ: đổi câu 3 khó hơn).");
      return;
    }
    setRefining(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/ai/refine", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          examId: selectedExam.id,
          instruction: refineInstruction.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          (typeof data?.error === "string" && data.error) ||
            generateErrorMessage(res, "AI tinh chỉnh thất bại.")
        );
        return;
      }
      handlePartsChange(selectedExam.id, normalizeParts(data?.parts));
      setRefineInstruction("");
      setNotice("AI đã tinh chỉnh đề theo yêu cầu. Hãy kiểm tra rồi bấm Lưu.");
    } catch {
      setError("Không kết nối được máy chủ. Vui lòng thử lại.");
    } finally {
      setRefining(false);
    }
  }

  async function handleVariants() {
    if (!selectedExam) return;
    setVariantsBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/exams/${selectedExam.id}/variants`, {
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          (typeof data?.error === "string" && data.error) ||
            "Không tạo được mã đề A/B/C/D."
        );
        return;
      }
      const list = Array.isArray(data?.variants) ? data.variants : [];
      setVariants(
        list.map((v: Record<string, unknown>) => ({
          code: typeof v.code === "string" ? v.code : "?",
          parts: normalizeParts(v.parts),
        }))
      );
      setNotice(
        list.length > 0
          ? `Đã tạo ${list.length} mã đề (đảo đáp án A/B/C/D). Chọn mã rồi bấm Xuất Word.`
          : "Máy chủ không trả về mã đề nào."
      );
    } catch {
      setError("Không kết nối được máy chủ. Vui lòng thử lại.");
    } finally {
      setVariantsBusy(false);
    }
  }

  function handleExport(code?: string) {
    if (!selectedExam) return;
    const url = code
      ? `/api/exams/${selectedExam.id}/export?code=${code}`
      : `/api/exams/${selectedExam.id}/export`;
    window.open(url, "_blank");
  }

  return (
    <div>
      <Suspense fallback={null}>
        <ExamIdLoader onExamId={loadExamById} />
      </Suspense>
      <h1>Tạo Đề Thi Tương Tự</h1>
      <p className="muted">
        Nạp đề gốc, chọn cấu hình, AI sẽ sinh đề tương tự theo đúng cấu trúc
        4 phần của Bộ — rồi sửa, tinh chỉnh và xuất Word.
      </p>

      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-ok">{notice}</div>}
      {loadingExam && (
        <div className="alert alert-info">Đang mở đề thi...</div>
      )}

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Số lượt sinh đề</h2>
        {trialsError ? (
          <p className="muted">{trialsError}</p>
        ) : trials === null ? (
          <p className="muted">Đang tải...</p>
        ) : trials.isPro ? (
          <p>
            <span className="badge badge-green">Pro</span> Không giới hạn lượt
            sinh đề.
          </p>
        ) : (
          <p>
            Còn{" "}
            <strong>
              {trials.remaining ?? 0} / {FREE_GENERATIONS} lượt dùng thử
            </strong>
            {typeof trials.generationsUsed === "number" &&
              ` (đã dùng ${trials.generationsUsed} lượt)`}
            {(trials.remaining ?? 0) <= 0 &&
              " — đã hết lượt, hãy nâng cấp Pro để tiếp tục."}
          </p>
        )}
      </section>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Gemini API Key</h2>
        <GeminiKeyForm onSaved={loadTrials} />
      </section>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Nạp Đề Gốc &amp; Bài Tập Mẫu</h2>
        <SourceUpload
          value={sourceText}
          onChange={setSourceText}
          onTruncatedChange={setSourceTruncated}
          onFilesChange={setSourceFiles}
          disabled={generating}
        />
      </section>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Cấu Hình Sinh Đề / Bài Tập</h2>
        <GenConfigForm
          value={config}
          onChange={setConfig}
          disabled={generating}
        />
      </section>

      <div style={{ marginBottom: "1rem" }}>
        <button
          type="button"
          className="btn btn-primary"
          onClick={handleGenerate}
          disabled={!canGenerate}
          style={{ fontSize: "1.05rem", padding: "0.65rem 1.4rem" }}
        >
          {generating
            ? "AI đang tạo đề tương tự..."
            : "Bắt đầu tạo đề tương tự"}
        </button>
        {!sourceText.trim() && (
          <p className="muted" style={{ marginTop: "0.5rem" }}>
            Cần nạp đề gốc trước khi tạo đề.
          </p>
        )}
        {outOfTurns && (
          <p className="alert alert-warn" style={{ marginTop: "0.5rem" }}>
            Bạn đã hết lượt dùng thử miễn phí và chưa phải tài khoản Pro. Hãy
            nâng cấp Pro để tiếp tục sinh đề.
          </p>
        )}
        {sourceTruncated && sourceText.trim() && (
          <p className="muted" style={{ marginTop: "0.5rem" }}>
            Đề gốc đã bị cắt ngắn khi bóc tách — hãy kiểm tra phần cuối đề gốc
            trước khi tạo đề.
          </p>
        )}
      </div>

      <ResultTabs
        sourceText={sourceText}
        sourceFiles={sourceFiles}
        exams={exams}
        selectedExamId={selectedExamId}
        onSelectExam={setSelectedExamId}
        onPartsChange={handlePartsChange}
        onTitleChange={handleTitleChange}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        disabled={generating || saving || refining}
      />

      {selectedExam && (
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Tinh chỉnh, lưu &amp; xuất đề</h2>

          <label className="label">AI tinh chỉnh đề đã chọn</label>
          <div className="form-row">
            <input
              className="input"
              value={refineInstruction}
              onChange={(e) => setRefineInstruction(e.target.value)}
              placeholder="Ví dụ: đổi câu 3 khó hơn; thay bài toán thực tế ở phần III..."
              disabled={refining || saving}
            />
            <button
              type="button"
              className="btn"
              onClick={handleRefine}
              disabled={refining || saving || !refineInstruction.trim()}
              style={{ flex: "0 0 auto" }}
            >
              {refining ? "AI đang tinh chỉnh..." : "AI tinh chỉnh"}
            </button>
          </div>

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
              onClick={handleSave}
              disabled={saving || refining}
            >
              {saving ? "Đang lưu..." : "Lưu"}
            </button>
            <button
              type="button"
              className="btn"
              onClick={handleVariants}
              disabled={variantsBusy || saving}
            >
              {variantsBusy ? "Đang tạo mã đề..." : "Tạo mã đề A/B/C/D"}
            </button>
            <span
              style={{
                display: "inline-flex",
                gap: "0.5rem",
                alignItems: "center",
                flexWrap: "wrap",
              }}
            >
              <label htmlFor="export-code" style={{ fontSize: "0.95rem" }}>
                Mã đề xuất Word:
              </label>
              <select
                id="export-code"
                className="select"
                style={{ width: "7rem" }}
                value={exportCode}
                onChange={(e) => setExportCode(e.target.value)}
              >
                {["A", "B", "C", "D"].map((c) => (
                  <option key={c} value={c}>
                    Mã {c}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-success"
                onClick={() => handleExport(exportCode)}
              >
                Xuất Word mã {exportCode}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => handleExport()}
              >
                Xuất Word (đề gốc)
              </button>
            </span>
          </div>

          {variants.length > 0 && (
            <div style={{ marginTop: "0.75rem" }}>
              <p className="muted" style={{ fontSize: "0.9rem" }}>
                Mã đề đã tạo — bấm để xuất Word từng mã:
              </p>
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                {variants.map((v) => (
                  <button
                    key={v.code}
                    type="button"
                    className="btn btn-sm"
                    onClick={() => handleExport(v.code)}
                  >
                    Xuất Word mã {v.code}
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
