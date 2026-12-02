import type { Metadata } from "next";
import Header from "@/components/Header";
import "./globals.css";

export const metadata: Metadata = {
  title: "Tạo Đề Thi Tương Tự — Tạo đề thi tương tự bằng AI",
  description:
    "Tạo đề thi tương tự theo cấu trúc Bộ GD&ĐT từ đề gốc (Word, PDF, ảnh hoặc text) bằng Gemini AI, xuất Word, xáo mã đề A/B/C/D.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="vi">
      <head>
        <link
          rel="stylesheet"
          href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css"
        />
      </head>
      <body>
        <Header />
        <main className="container">{children}</main>
        <footer className="footer">
          Tạo Đề Thi Tương Tự — Powered by Gemini &amp; KaTeX Math Engine
        </footer>
      </body>
    </html>
  );
}
