import { NextRequest, NextResponse } from "next/server";
import { count, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { teachers } from "@/lib/db/schema";
import { hashPassword } from "@/lib/auth";
import { dbUnavailableResponse, requireAdmin } from "@/lib/teacher-guard";
import { toPublicTeacher } from "@/lib/teacher-public";

export const dynamic = "force-dynamic";

function parseId(idParam: string): number | null {
  const id = Number(idParam);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** Đếm số quản trị viên hiện có (để chặn xóa/hạ quyền admin cuối cùng). */
async function countAdmins(db: ReturnType<typeof getDb>): Promise<number> {
  const [{ n }] = await db
    .select({ n: count() })
    .from(teachers)
    .where(eq(teachers.role, "admin"));
  return n;
}

/** Đếm số quản trị viên đang hoạt động (để chặn khóa admin cuối cùng). */
async function countActiveAdmins(
  db: ReturnType<typeof getDb>
): Promise<number> {
  const rows = await db
    .select({ isActive: teachers.isActive })
    .from(teachers)
    .where(eq(teachers.role, "admin"));
  return rows.filter((r) => r.isActive).length;
}

/**
 * Tính hạn Pro từ số tháng: 1–6 hoặc 12 tính từ hôm nay,
 * 999 = vĩnh viễn → 9999-12-31. Trả null khi giá trị không hợp lệ.
 */
function proExpiryFromMonths(proMonths: number): Date | null {
  if (proMonths === 999) return new Date(9999, 11, 31, 23, 59, 59);
  if (
    !Number.isInteger(proMonths) ||
    !((proMonths >= 1 && proMonths <= 6) || proMonths === 12)
  ) {
    return null;
  }
  const d = new Date();
  d.setMonth(d.getMonth() + proMonths);
  return d;
}

/**
 * PATCH /api/admin/accounts/[id] — cập nhật tài khoản (chỉ admin).
 * Body: { name?, role?: "teacher" | "admin", isActive?, password?,
 *         proExpiresAt?: string | null, proMonths?: number }
 * - proMonths: 1–6 hoặc 12 (tính từ hôm nay), 999 = vĩnh viễn (9999-12-31).
 *   Ưu tiên hơn proExpiresAt khi cả hai cùng được gửi.
 * - proExpiresAt: chuỗi ISO hoặc null (hủy Pro).
 * Chặn: vô hiệu hóa/khóa chính mình, hạ quyền chính mình,
 * hạ quyền/xóa/khóa quản trị viên cuối cùng.
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdmin();
  if (error) return error;

  const { id } = await params;
  const teacherId = parseId(id);
  if (teacherId === null) {
    return NextResponse.json(
      { error: "Mã tài khoản không hợp lệ." },
      { status: 400 }
    );
  }

  let body: {
    name?: unknown;
    isActive?: unknown;
    role?: unknown;
    password?: unknown;
    proExpiresAt?: unknown;
    proMonths?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Dữ liệu gửi lên không hợp lệ." },
      { status: 400 }
    );
  }

  const updates: Partial<typeof teachers.$inferInsert> = {};
  if (typeof body.name === "string" && body.name.trim()) {
    updates.name = body.name.trim();
  }
  if (typeof body.isActive === "boolean") updates.isActive = body.isActive;
  if (body.role === "teacher" || body.role === "admin") {
    updates.role = body.role;
  }
  if (typeof body.password === "string" && body.password.length > 0) {
    if (body.password.length < 6) {
      return NextResponse.json(
        { error: "Mật khẩu mới phải có ít nhất 6 ký tự." },
        { status: 400 }
      );
    }
    updates.passwordHash = await hashPassword(body.password);
  }
  if (typeof body.proMonths === "number") {
    const expiry = proExpiryFromMonths(body.proMonths);
    if (!expiry) {
      return NextResponse.json(
        { error: "Thời hạn Pro không hợp lệ (chọn 1–6 tháng, 1 năm hoặc vĩnh viễn)." },
        { status: 400 }
      );
    }
    updates.proExpiresAt = expiry;
  } else if (body.proExpiresAt === null) {
    updates.proExpiresAt = null;
  } else if (typeof body.proExpiresAt === "string") {
    const d = new Date(body.proExpiresAt);
    if (Number.isNaN(d.getTime())) {
      return NextResponse.json(
        { error: "Ngày hết hạn Pro không hợp lệ." },
        { status: 400 }
      );
    }
    updates.proExpiresAt = d;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json(
      { error: "Không có thay đổi nào để cập nhật." },
      { status: 400 }
    );
  }

  let db;
  try {
    db = getDb();
  } catch (err) {
    return dbUnavailableResponse(err);
  }

  try {
    const [target] = await db
      .select()
      .from(teachers)
      .where(eq(teachers.id, teacherId))
      .limit(1);
    if (!target) {
      return NextResponse.json(
        { error: "Không tìm thấy tài khoản." },
        { status: 404 }
      );
    }

    // Không được vô hiệu hóa chính tài khoản của mình.
    if (teacherId === session.id && updates.isActive === false) {
      return NextResponse.json(
        { error: "Không thể vô hiệu hóa chính tài khoản của mình." },
        { status: 403 }
      );
    }
    // Không được khóa quản trị viên đang hoạt động cuối cùng.
    if (
      updates.isActive === false &&
      target.role === "admin" &&
      target.isActive
    ) {
      const activeAdmins = await countActiveAdmins(db);
      if (activeAdmins <= 1) {
        return NextResponse.json(
          { error: "Không thể khóa quản trị viên cuối cùng." },
          { status: 403 }
        );
      }
    }
    // Không được hạ quyền chính mình, và không được hạ quyền admin cuối cùng.
    if (updates.role === "teacher" && target.role === "admin") {
      if (teacherId === session.id) {
        return NextResponse.json(
          { error: "Không thể hạ quyền chính tài khoản của mình." },
          { status: 403 }
        );
      }
      const adminCount = await countAdmins(db);
      if (adminCount <= 1) {
        return NextResponse.json(
          { error: "Không thể hạ quyền quản trị viên cuối cùng." },
          { status: 403 }
        );
      }
    }

    await db.update(teachers).set(updates).where(eq(teachers.id, teacherId));
    const [updated] = await db
      .select()
      .from(teachers)
      .where(eq(teachers.id, teacherId))
      .limit(1);
    if (!updated) {
      return NextResponse.json(
        { error: "Không cập nhật được tài khoản." },
        { status: 500 }
      );
    }
    return NextResponse.json({ ok: true, teacher: toPublicTeacher(updated) });
  } catch (err) {
    console.error("[admin/accounts PATCH] Lỗi:", err);
    return NextResponse.json(
      { error: "Lỗi hệ thống, vui lòng thử lại sau." },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/admin/accounts/[id] — xóa tài khoản (chỉ admin).
 * Chặn: xóa chính mình, xóa admin cuối cùng.
 * Đề thi và lịch sử sinh của tài khoản bị xóa theo (FK CASCADE).
 */
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdmin();
  if (error) return error;

  const { id } = await params;
  const teacherId = parseId(id);
  if (teacherId === null) {
    return NextResponse.json(
      { error: "Mã tài khoản không hợp lệ." },
      { status: 400 }
    );
  }

  if (teacherId === session.id) {
    return NextResponse.json(
      { error: "Không thể xóa chính tài khoản của mình." },
      { status: 403 }
    );
  }

  let db;
  try {
    db = getDb();
  } catch (err) {
    return dbUnavailableResponse(err);
  }

  try {
    const [target] = await db
      .select()
      .from(teachers)
      .where(eq(teachers.id, teacherId))
      .limit(1);
    if (!target) {
      return NextResponse.json(
        { error: "Không tìm thấy tài khoản." },
        { status: 404 }
      );
    }
    if (target.role === "admin") {
      const adminCount = await countAdmins(db);
      if (adminCount <= 1) {
        return NextResponse.json(
          { error: "Không thể xóa quản trị viên cuối cùng." },
          { status: 403 }
        );
      }
    }

    await db.delete(teachers).where(eq(teachers.id, teacherId));
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[admin/accounts DELETE] Lỗi:", err);
    return NextResponse.json(
      { error: "Lỗi hệ thống, vui lòng thử lại sau." },
      { status: 500 }
    );
  }
}
