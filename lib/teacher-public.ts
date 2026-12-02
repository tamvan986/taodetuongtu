import type { teachers } from "./db/schema";

/** Dạng tài khoản trả về cho client — không bao giờ chứa passwordHash hay khóa Gemini. */
export function toPublicTeacher(t: typeof teachers.$inferSelect) {
  return {
    id: t.id,
    username: t.username,
    name: t.name,
    role: t.role,
    isActive: t.isActive,
    generationsUsed: t.generationsUsed,
    proExpiresAt: t.proExpiresAt ? t.proExpiresAt.toISOString() : null,
    createdAt: t.createdAt.toISOString(),
  };
}
