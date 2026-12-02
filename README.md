# Tạo Đề Thi Tương Tự

Công cụ AI tạo đề thi/bài tập tương tự từ đề gốc, làm theo mẫu
[SimilarExam Studio](https://tao-bai-tuong-tu-cac-mon-th-khoi.vercel.app/)
("Tạo Đề Thi Tương Tự GDPT 2025"), nhưng chạy trên hạ tầng riêng của thầy
với hệ tài khoản kiểu hệ thi trực tuyến:

- Nạp đề gốc: file Word (.docx) / PDF / ảnh / dán ảnh (Ctrl+V) / nhập văn bản.
- Hai chế độ: **Nguyên đề thi** (sao chép y hệt cấu trúc đề gốc) hoặc
  **Câu lẻ / 1-2 bài** (sinh thêm bài tương đương từ 1–2 bài lẻ).
- Môn KHTN (Toán, Lý, Hóa, Sinh, KHTN, Tin) + KHXH (Văn, Anh, Sử, Địa,
  GDCD), khối 6–12, cấu trúc 4 phần chuẩn Bộ GD&ĐT (I trắc nghiệm 4 lựa
  chọn, II Đúng/Sai 4 mệnh đề, III trả lời ngắn, IV tự luận).
- Cấu hình: ma trận số câu tùy chỉnh (mặc định Toán 22 câu: I 12, II 4,
  III 6, IV 0; mẫu nhanh Giữa kì/Cuối kì 21 câu có Tự luận và Tốt nghiệp
  2025 22 câu chuẩn Bộ; ma trận Tiếng Anh 40 câu), độ khó, mức tương tự
  (Đổi số liệu / Cùng dạng / Mới hoàn toàn), vẽ hình TikZ (tự động / bắt
  buộc / không), số đề tương tự 1–5, thời gian làm bài, đầu đề trường/kỳ
  thi, yêu cầu thêm, kèm hướng dẫn giải chi tiết.
- Kết quả: 3 tab (Đề Gốc Nguồn / Đề Thi Tương Tự / So Sánh Đối Chiếu),
  công thức hiển thị bằng KaTeX, sửa trực tiếp, AI tinh chỉnh, lưu lịch
  sử, tạo mã đề A/B/C/D (trộn câu + hoán vị đáp án), xuất file Word (.docx).
- Tài khoản: đăng nhập bằng tên đăng nhập + mật khẩu (bcrypt, cookie ký
  HMAC). Tài khoản đầu tiên đăng ký là **admin**; admin tạo tài khoản giáo
  viên, đổi mật khẩu, khóa/mở, xóa, kích hoạt Pro.
- Lượt dùng thử + Pro: mỗi giáo viên có **5 lượt tạo đề miễn phí** (chỉ
  tính khi sinh đề thành công). Hết lượt thì bị chặn và báo cần nâng cấp
  Pro. Admin kích hoạt Pro theo thời hạn (1–6 tháng / 1 năm / vĩnh viễn);
  Pro sinh đề không giới hạn. Không tích hợp thanh toán.
- Khóa Gemini: mỗi giáo viên tự nhập khóa Gemini của mình (trang chủ +
  trang Cài đặt), lưu theo tài khoản trong database, mọi gọi AI chạy phía
  server bằng khóa đó. Hỗ trợ nhiều khóa + tự chuyển khóa khác khi gặp
  lỗi 429 (round-robin). Model mặc định `gemini-3.8-flash`, chọn được
  trong Cài đặt (3.5 Flash, 3.5 Flash Lite, 3.6 Flash, 3.7 Flash,
  3.8 Flash).

Công nghệ: Next.js 15 (App Router) + TypeScript, Neon Postgres (Drizzle
ORM), Google Gemini API, KaTeX. KHÔNG dùng Firebase, KHÔNG dùng Google
OAuth.

## Cấu trúc thư mục

```
app/
  page.tsx                    Trang chính: nạp đề gốc + cấu hình sinh đề + 3 tab kết quả
  login/  register/           Đăng nhập / đăng ký (tài khoản đầu tiên = admin)
  admin/accounts/             Quản lý tài khoản giáo viên (chỉ admin) + kích hoạt Pro
  lich-su/                    Lịch sử đề đã tạo (tìm kiếm, mở lại, xuất Word, sao lưu/khôi phục JSON)
  cai-dat/                    Cài đặt khóa Gemini + model
  api/
    auth/                     Đăng nhập / đăng xuất / đăng ký / phiên hiện tại
    admin/accounts/           CRUD tài khoản giáo viên
    teacher/gemini-keys|trials/  Khóa Gemini + số lượt còn lại
    ai/extract|generate|refine   Bóc tách đề / sinh đề tương tự / AI tinh chỉnh
    exams/                    CRUD đề thi, mã đề A/B/C/D, xuất Word, sao lưu/khôi phục
components/                   Header, KaTeX, SourceUpload, GenConfigForm,
                              ResultTabs, GeminiKeyForm
lib/
  db/schema.ts  db/index.ts   Schema Drizzle (3 bảng) + kết nối Neon
  auth.ts                     Cookie phiên ký HMAC + bcrypt
  exam-types.ts               Kiểu đề thi 4 phần + GenConfig + ma trận mặc định
  gemini.ts  ai-prompts.ts    Gọi Gemini API + prompt tiếng Việt
  files.ts                    Đọc text từ .docx/.pdf/.txt/ảnh (cắt 150.000 ký tự)
  trials.ts                   Đếm 5 lượt thử + kiểm tra Pro
  shuffle.ts                  Trộn mã đề A/B/C/D
  word-export.ts              Xuất file .docx
drizzle/0000_tao_de_tuong_tu.sql   Migration SQL tạo 3 bảng
drizzle.config.ts             Cấu hình drizzle-kit (db:generate / db:push)
```

## Chạy trên máy local

```bash
npm install
cp .env.example .env.local   # rồi điền các biến bên dưới
npm run db:push              # tạo 3 bảng trên Neon (cần DATABASE_URL)
npm run dev                  # mở http://localhost:3000
```

Biến môi trường (xem `.env.example`):

| Biến | Bắt buộc | Lấy ở đâu |
|---|---|---|
| `DATABASE_URL` | Có | Neon Console → connection string |
| `SESSION_SECRET` | Có (production) | Tự tạo chuỗi ngẫu nhiên dài (`openssl rand -base64 32`) |
| `GEMINI_MODEL` | Không | Mặc định `gemini-3.8-flash`. Đổi khi Google ngừng mẫu này. |
| `GEMINI_API_KEY` | Không | Khóa mặc định của hệ thống (mỗi giáo viên vẫn nhập key riêng trong app). Lấy miễn phí tại [Google AI Studio](https://aistudio.google.com/apikey). |

Lần đầu mở app: vào `/register` tạo **tài khoản quản trị đầu tiên**
(tài khoản này tự thành admin). Sau đó đăng nhập và vào **Quản lý tài
khoản** để tạo tài khoản cho giáo viên khác, đổi mật khẩu, khóa tài khoản
hoặc kích hoạt Pro. Đăng ký tự phục vụ vẫn mở sau đó (tài khoản mới mặc
định là giáo viên, có 5 lượt thử).

## Triển khai lên Vercel

1. **Đưa code lên GitHub:** trong thư mục này chạy
   `git init && git add . && git commit -m "Tao de thi tuong tu"`,
   tạo repo mới trên github.com rồi `git push`. (Repo phải MỚI, tách
   riêng với repo hệ thi.)
2. **Tạo database Neon mới (miễn phí):** vào [neon.tech](https://neon.tech)
   đăng ký → New Project → đặt tên (vd `tao-de-tuong-tu`) → chọn region
   gần nhất (Singapore) → Create → copy **connection string** (dạng
   `postgresql://...@....neon.tech/neondb?sslmode=require`). (Project
   Neon MỚI, tách riêng với project hệ thi.)
3. **Tạo bảng:** trên máy local, chạy
   `DATABASE_URL="<connection string vừa copy>" npm run db:push`
   (hoặc mở Neon SQL Editor, dán nội dung file
   `drizzle/0000_tao_de_tuong_tu.sql` rồi chạy).
4. **Deploy trên Vercel:** vào [vercel.com](https://vercel.com) đăng nhập
   → Add New → Project → Import repo GitHub vừa push → mục
   **Environment Variables** thêm: `DATABASE_URL` (connection string Neon
   mới), `SESSION_SECRET` (chuỗi ngẫu nhiên dài — PHẢI khác với hệ thi),
   `GEMINI_MODEL` (tùy chọn, mặc định `gemini-3.8-flash`) → Deploy.
5. **Mở link Vercel vừa deploy** → `/register` tạo tài khoản admin đầu
   tiên → đăng nhập → nhập khóa Gemini của thầy ở trang chủ hoặc trang
   Cài đặt → tạo tài khoản cho giáo viên khác trong **Quản lý tài khoản**.

Lưu ý: mỗi giáo viên phải tự nhập khóa Gemini của mình mới sinh đề được
(app không có khóa chung bắt buộc). Hết 5 lượt thử thì admin kích hoạt
Pro trong Quản lý tài khoản.

## Luồng dùng chính

1. Giáo viên đăng nhập → nhập khóa Gemini (trang chủ hoặc Cài đặt).
2. **Nạp đề gốc**: tải file Word/PDF/ảnh, dán ảnh chụp màn hình, hoặc
   nhập văn bản → app bóc tách thành văn bản đề gốc.
3. **Cấu hình sinh đề**: chọn môn, lớp, chủ đề; chế độ nguyên đề hoặc
   câu lẻ; cấu trúc y hệt đề gốc hoặc ma trận tùy chỉnh; độ khó; mức
   tương tự; TikZ; số đề 1–5 → **Bắt đầu tạo đề thi tương tự**.
4. Kiểm tra ở tab kết quả (Đề Gốc / Đề Tương Tự / So Sánh), sửa trực
   tiếp hoặc nhờ AI tinh chỉnh, **Lưu** vào lịch sử.
5. **Tạo mã đề A/B/C/D** (trộn câu + hoán vị đáp án) rồi **Xuất Word**
   cho từng mã.
6. **Lịch sử**: mở lại đề cũ, xuất Word lại, sao lưu/khôi phục toàn bộ
   bằng file JSON.

## Đã kiểm chứng (ngày 02/12/2026, không cần database)

- `npm install` xong; `npx tsc --noEmit` sạch; `npm run build` pass
  (Next 15.5.29, 24 route: 6 trang + 18 API).
- Chạy thử server production: trang chủ (200), `/login` (200),
  `/register` (200), trang admin chưa đăng nhập chuyển về `/login` (307),
  API chưa đăng nhập trả 401, API chưa có DB trả 503 kèm hướng dẫn rõ ràng.
- Migration SQL đọc kiểm tra trực tiếp: đủ 3 bảng (`teachers`, `exams`,
  `generations`) với đủ cột dùng trong code.
- Logic trộn mã đề A/B/C/D đã test chạy thật: đáp án đúng đi theo đúng
  nội dung sau hoán vị, đề gốc không đổi, các mã xáo khác nhau.
- Logic đếm lượt thử đã test chạy thật (14/14 trường hợp): dùng 0→còn 5,
  dùng 3→còn 2, dùng 5→hết (403), Pro→không giới hạn.
- Logic phân tích JSON đề AI trả về đã test chạy thật (20/20 trường hợp):
  đáp án chữ "B"→1, câu thiếu đáp án bị bỏ, JSON rác ném lỗi.
- Grep: không còn chuỗi `gemini-2.0-flash` trong code; không có credential
  thật, không log khóa Gemini.

Chưa kiểm chứng (cần database Neon thật + key Gemini thật):

- Chạy end-to-end với dữ liệu thật: đăng ký admin → nhập key → nạp đề
  gốc → sinh đề → sửa/tinh chỉnh → mã đề → xuất Word → lịch sử.
- Gọi thật Gemini: sinh đề tương tự, bóc tách đề từ ảnh, tinh chỉnh
  (cần key, có thể tốn quota free tier).
- Xuất file Word thật: mở bằng Word/LibreOffice kiểm tra bố cục.

## Giới hạn đã biết

- Xuất Word giữ nguyên chuỗi LaTeX `$...$` trong văn bản (thư viện
  `docx` thuần không có engine render công thức Equation); đọc được ký
  hiệu nhưng không hiển thị đẹp như công thức Equation thật. Muốn render
  thật cần bộ chuyển LaTeX → OMML riêng (chưa có).
- Bóc tách đề từ ảnh bắt buộc phải có khóa Gemini (gọi vision); bóc tách
  Word/PDF/văn bản không cần khóa.
- Bóc tách đề cắt text ở 150.000 ký tự (đề rất dài có thể mất phần cuối).
- Đăng ký tự phục vụ đang mở (ai cũng tự tạo được tài khoản giáo viên với
  5 lượt thử); nếu chỉ muốn admin tạo tài khoản thì khóa route
  `/api/auth/register` sau khi đã có admin.
- Lịch sử đề lưu trên máy chủ theo tài khoản (khác app gốc lưu local
  IndexedDB); sao lưu/khôi phục bằng file JSON.
- Chất lượng đề sinh ra phụ thuộc hoàn toàn vào model Gemini và đề gốc;
  giáo viên vẫn cần soát lại đáp án trước khi dùng cho học sinh.

## Bảo mật

- Không bao giờ commit file `.env.local` hay bất kỳ mật khẩu/key nào vào git.
- Đổi `SESSION_SECRET` thành chuỗi ngẫu nhiên dài trước khi triển khai
  (khác với `SESSION_SECRET` của hệ thi).
- Khóa Gemini của từng giáo viên chỉ lưu trong database Neon của chính hệ
  thống (không gửi đi đâu khác ngoài API Google khi gọi sinh đề/bóc tách);
  API GET khóa chỉ trả dạng đã che (4 ký tự đầu + … + 4 cuối).
