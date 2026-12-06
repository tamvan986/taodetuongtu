// File gốc đã tải lên — chỉ dùng để XEM LẠI đề gốc (đồ thị, bảng biến
// thiên, hình vẽ trong PDF/ảnh/Word), vì chữ bóc tách ra không bao giờ
// mang theo hình. File chỉ nằm ở trình duyệt, không tải lên máy chủ để
// lưu trữ: mỗi File được cấp một blob URL tạm để nhúng xem trước, và
// phải thu hồi khi file bị xóa (Xóa) hoặc không còn hiển thị nữa.
//
// File Word (.docx) không xem trước nguyên trang được trong trình
// duyệt, nhưng hình raster nhúng trong file (đồ thị PNG/JPG...) thì
// lấy ra xem được: giải nén ngay phía trình duyệt bằng JSZip, theo
// đúng thứ tự xuất hiện trong văn bản. Hình dạng WMF/EMF (kể cả ảnh
// xem trước của công thức MathType) trình duyệt không hiển thị được
// nên chỉ đếm số lượng để ghi chú — công thức MathType đã được bóc
// thành LaTeX trong văn bản đề gốc rồi.

export interface SourceFileImage {
  /** Tên file hình trong gói .docx, ví dụ "image1.png". */
  name: string;
  /** Blob URL tạm — phải revoke cùng file gốc. */
  url: string;
}

export interface SourceFileView {
  /** Tên file hiển thị, ví dụ "123.pdf". */
  name: string;
  kind: "pdf" | "image" | "other";
  /** Blob URL tạm (URL.createObjectURL) — phải revoke khi file bị xóa. */
  url: string;
  /** Hình raster lấy ra từ file .docx (chỉ có với file Word). */
  images?: SourceFileImage[];
  /** Số hình dạng WMF/EMF trong .docx không xem trước được. */
  wmfCount?: number;
}

/**
 * Phân loại file theo MIME + đuôi tên (MIME của file tải lên đôi khi
 * trống, nên kiểm tra cả hai). Chỉ PDF và ảnh mới xem trước được ngay
 * trong trình duyệt; .docx thì xem hình nhúng bên trong (extractDocxImages).
 */
export function classifySourceFile(file: {
  name: string;
  type: string;
}): SourceFileView["kind"] {
  const type = (file.type || "").toLowerCase();
  const name = file.name.toLowerCase();
  if (type === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (type.startsWith("image/") || /\.(jpg|jpeg|png|webp|bmp|gif)$/.test(name))
    return "image";
  return "other";
}

/** Cấp blob URL xem trước cho mỗi file (chỉ gọi trong trình duyệt). */
export function createSourceFileViews(
  files: { name: string; type: string }[]
): SourceFileView[] {
  return files.map((f) => ({
    name: f.name,
    kind: classifySourceFile(f),
    url: URL.createObjectURL(f as unknown as Blob),
  }));
}

/** Thu hồi blob URL khi file bị xóa / không còn hiển thị nữa. */
export function revokeSourceFileViews(views: SourceFileView[]): void {
  for (const v of views) {
    try {
      URL.revokeObjectURL(v.url);
    } catch {
      // URL đã thu hồi hoặc không hợp lệ — bỏ qua.
    }
    for (const img of v.images ?? []) {
      try {
        URL.revokeObjectURL(img.url);
      } catch {
        // Bỏ qua như trên.
      }
    }
  }
}

const RASTER_EXTS = new Set(["png", "jpg", "jpeg", "gif", "bmp", "webp"]);
const MIME_BY_EXT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  bmp: "image/bmp",
  webp: "image/webp",
};

export interface DocxMediaEntry {
  /** Đường dẫn trong gói, ví dụ "word/media/image1.png". */
  path: string;
  name: string;
  ext: string;
  data: Uint8Array;
}

/**
 * Lấy hình nhúng trong .docx theo thứ tự xuất hiện trong văn bản
 * (a:blip / v:imagedata trong word/document.xml, tra qua
 * word/_rels/document.xml.rels; không tra được thì theo thứ tự tên
 * file trong word/media/). Trả hình raster xem được + số hình
 * WMF/EMF không xem được. Hàm thuần trên ArrayBuffer — test được
 * bằng Node, không cần DOM.
 */
export async function parseDocxMedia(
  buffer: ArrayBuffer
): Promise<{ images: DocxMediaEntry[]; wmfCount: number }> {
  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(buffer);

  const mediaPaths = Object.keys(zip.files).filter(
    (p) => /^word\/media\/[^/]+$/.test(p) && !zip.files[p].dir
  );
  const byPath = new Map(mediaPaths.map((p) => [p.toLowerCase(), p]));

  // Thứ tự xuất hiện trong văn bản qua quan hệ r:embed / r:id.
  let orderedPaths: string[] = [];
  try {
    const relsText = await zip
      .file("word/_rels/document.xml.rels")
      ?.async("string");
    const docText = await zip.file("word/document.xml")?.async("string");
    if (relsText && docText) {
      const relMap = new Map<string, string>();
      for (const m of relsText.matchAll(
        /<Relationship\b[^>]*\bId="([^"]+)"[^>]*\bTarget="([^"]+)"/g
      )) {
        relMap.set(m[1], m[2]);
      }
      // Target có thể đảo thứ tự thuộc tính (Target trước Id).
      for (const m of relsText.matchAll(
        /<Relationship\b[^>]*\bTarget="([^"]+)"[^>]*\bId="([^"]+)"/g
      )) {
        if (!relMap.has(m[2])) relMap.set(m[2], m[1]);
      }
      const seen = new Set<string>();
      for (const m of docText.matchAll(
        /(?:a:blip[^>]*r:embed|v:imagedata[^>]*r:id)="([^"]+)"/g
      )) {
        const target = relMap.get(m[1]);
        if (!target) continue;
        const normalized = target
          .replace(/^\//, "")
          .replace(/^word\//, "")
          .replace(/^\.\.\//, "");
        const path = byPath.get(`word/${normalized}`.toLowerCase());
        if (path && !seen.has(path)) {
          seen.add(path);
          orderedPaths.push(path);
        }
      }
    }
  } catch {
    orderedPaths = [];
  }
  if (orderedPaths.length === 0) {
    orderedPaths = [...mediaPaths].sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true })
    );
  }

  const images: DocxMediaEntry[] = [];
  let wmfCount = 0;
  for (const path of orderedPaths) {
    const name = path.split("/").pop() ?? path;
    const ext = (name.split(".").pop() ?? "").toLowerCase();
    if (ext === "wmf" || ext === "emf") {
      wmfCount++;
      continue;
    }
    if (!RASTER_EXTS.has(ext)) continue;
    const data = await zip.file(path)?.async("uint8array");
    if (data && data.length > 0) {
      images.push({ path, name, ext, data });
    }
  }
  // Hình WMF/EMF không được tham chiếu trong document.xml vẫn đếm đủ
  // để ghi chú không thiếu (vd ảnh xem trước công thức MathType).
  if (orderedPaths.length < mediaPaths.length) {
    const counted = new Set(orderedPaths);
    for (const p of mediaPaths) {
      if (counted.has(p)) continue;
      const ext = (p.split(".").pop() ?? "").toLowerCase();
      if (ext === "wmf" || ext === "emf") wmfCount++;
    }
  }
  return { images, wmfCount };
}

/**
 * Lấy hình nhúng từ file .docx phía trình duyệt, cấp blob URL cho từng
 * hình. Lỗi giải nén thì trả rỗng (tab Đề Gốc hiện ghi chú như cũ,
 * không bao giờ chặn việc nạp đề).
 */
export async function extractDocxImages(
  file: File
): Promise<{ images: SourceFileImage[]; wmfCount: number }> {
  try {
    const buffer = await file.arrayBuffer();
    const { images, wmfCount } = await parseDocxMedia(buffer);
    return {
      images: images.map((img) => ({
        name: img.name,
        url: URL.createObjectURL(
          new Blob([img.data as BlobPart], {
            type: MIME_BY_EXT[img.ext] ?? "image/png",
          })
        ),
      })),
      wmfCount,
    };
  } catch {
    return { images: [], wmfCount: 0 };
  }
}
