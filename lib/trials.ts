// Quản lý lượt dùng thử miễn phí và trạng thái Pro.
//
// Quy tắc (thống nhất toàn app):
// - Mỗi giáo viên chưa Pro được 5 lượt sinh đề miễn phí (FREE_TRIAL_LIMIT).
// - Pro = proExpiresAt còn trong tương lai -> sinh đề không giới hạn.
// - Lượt chỉ được tính khi sinh đề THÀNH CÔNG (route generate gọi
//   consumeTrial sau khi Gemini trả về đề hợp lệ). Lưu đề thủ công,
//   sửa đề, xuất Word, sao lưu/khôi phục KHÔNG tốn lượt.

import { eq, sql } from "drizzle-orm";
import { generations, teachers } from "./db/schema";
import type { Db } from "./db";

/** Số lượt sinh đề miễn phí cho tài khoản chưa Pro. */
export const FREE_TRIAL_LIMIT = 5;

/** Dạng tối thiểu của một dòng teachers mà các hàm dưới đây cần. */
export interface TrialTeacher {
  proExpiresAt: Date | string | null;
  generationsUsed: number | null;
}

/**
 * true khi tài khoản đang Pro: proExpiresAt khác null và còn trong tương lai.
 * proExpiresAt null -> false. Ngày hết hạn đã qua -> false.
 */
export function isPro(teacher: TrialTeacher): boolean {
  if (!teacher.proExpiresAt) return false;
  const exp = new Date(teacher.proExpiresAt).getTime();
  if (!Number.isFinite(exp)) return false;
  return exp > Date.now();
}

/**
 * Kiểm tra lượt sinh đề còn lại.
 * - Pro -> { allowed: true, remaining: Infinity, isPro: true }.
 * - Chưa Pro -> remaining = max(0, 5 - generationsUsed), allowed = remaining > 0.
 */
export function checkTrialAllowed(teacher: TrialTeacher): {
  allowed: boolean;
  remaining: number;
  isPro: boolean;
} {
  if (isPro(teacher)) {
    return { allowed: true, remaining: Infinity, isPro: true };
  }
  const used = teacher.generationsUsed ?? 0;
  const remaining = Math.max(0, FREE_TRIAL_LIMIT - used);
  return { allowed: remaining > 0, remaining, isPro: false };
}

/**
 * Ghi nhận 1 lượt sinh đề thành công: tăng generationsUsed +1 và insert
 * 1 dòng vào bảng generations (để admin/thống kê tra cứu lịch sử lượt dùng).
 * Chỉ gọi SAU KHI đề đã sinh thành công (không gọi khi Gemini lỗi).
 */
export async function consumeTrial(
  db: Db,
  teacherId: number,
  examId: number | null,
  model: string
): Promise<void> {
  await db
    .update(teachers)
    .set({ generationsUsed: sql`${teachers.generationsUsed} + 1` })
    .where(eq(teachers.id, teacherId));
  await db.insert(generations).values({
    teacherId,
    examId: examId ?? null,
    success: true,
    model,
  });
}
