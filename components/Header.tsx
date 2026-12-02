import Link from "next/link";
import { eq } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { getDb, isDbConfigured } from "@/lib/db";
import { teachers } from "@/lib/db/schema";
import { checkTrialAllowed, FREE_TRIAL_LIMIT } from "@/lib/trials";

export interface HeaderProps {
  /** Số lượt miễn phí còn lại (null = Pro, không giới hạn). Trang gọi Header có thể truyền vào; nếu không truyền, Header tự tra DB. */
  remainingGenerations?: number | null;
  /** Giáo viên có đang Pro không (ghi đè giá trị tra từ DB khi được truyền). */
  isPro?: boolean;
}

export default async function Header({
  remainingGenerations: remainingProp,
  isPro: isProProp,
}: HeaderProps = {}) {
  const session = await getSession();

  // Số lượt còn lại: ưu tiên prop, nếu không có thì tra DB (bỏ qua khi lỗi/DB chưa cấu hình).
  // Logic lượt/Pro lấy từ lib/trials.ts (nguồn chính thống nhất toàn app).
  let remaining: number | null | undefined = remainingProp;
  let isPro: boolean | undefined = isProProp;
  if (session && (remaining === undefined || isPro === undefined)) {
    try {
      if (isDbConfigured()) {
        const db = getDb();
        const [row] = await db
          .select({
            generationsUsed: teachers.generationsUsed,
            proExpiresAt: teachers.proExpiresAt,
          })
          .from(teachers)
          .where(eq(teachers.id, session.id))
          .limit(1);
        if (row) {
          const check = checkTrialAllowed({
            generationsUsed: row.generationsUsed,
            proExpiresAt: row.proExpiresAt,
          });
          if (isPro === undefined) isPro = check.isPro;
          if (remaining === undefined) {
            remaining = check.isPro ? null : check.remaining;
          }
        }
      }
    } catch {
      // Header vẫn hiển thị bình thường, chỉ thiếu số lượt còn lại.
    }
  }

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link href="/" className="brand">
          📝 Tạo Đề Thi Tương Tự
        </Link>
        <nav className="main-nav">
          <Link href="/">Trang chủ</Link>
          {session && (
            <>
              <Link href="/lich-su">Lịch sử</Link>
              <Link href="/cai-dat">Cài đặt</Link>
              {session.role === "admin" && (
                <Link href="/admin/accounts">Quản lý tài khoản</Link>
              )}
            </>
          )}
        </nav>
        <div className="header-user">
          {session ? (
            <>
              <span>
                {session.name},{" "}
                {session.role === "admin" ? "Quản trị viên" : "Giáo viên"}
              </span>
              {isPro ? (
                <span className="badge badge-violet">Pro</span>
              ) : (
                remaining !== undefined &&
                remaining !== null && (
                  <span className="badge badge-blue">
                    Còn {remaining}/{FREE_TRIAL_LIMIT} lượt
                  </span>
                )
              )}
              <form action="/api/auth/logout" method="post">
                <button className="btn btn-sm" type="submit">
                  Đăng xuất
                </button>
              </form>
            </>
          ) : (
            <Link href="/login" className="btn btn-sm btn-primary">
              Đăng nhập
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
