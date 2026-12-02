import {
  boolean,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";
import type { ExamParts, GenConfig } from "../exam-types";

/**
 * Schema Drizzle — HỢP ĐỒNG CHUNG, các route khác dùng đúng tên bảng/cột này:
 * - teachers: tài khoản giáo viên (tài khoản đầu tiên = admin).
 * - exams: đề đã sinh (parts = đề gốc, variants = các đề tương tự theo mã).
 * - generations: lịch sử lượt sinh (đếm lượt miễn phí, thống kê theo model).
 *
 * Migration tay tương ứng: drizzle/0000_tao_de_tuong_tu.sql
 * (chạy bằng Neon SQL Editor hoặc `npm run db:push` khi có drizzle.config.ts).
 */

export const teachers = pgTable("teachers", {
  id: serial("id").primaryKey(),
  username: varchar("username", { length: 64 }).notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: varchar("name", { length: 128 }).notNull(),
  role: varchar("role", { length: 16 }).notNull().default("teacher"),
  isActive: boolean("is_active").notNull().default(true),
  /** Hạn Pro (null = chưa có Pro). Vĩnh viễn quy ước 9999-12-31. */
  proExpiresAt: timestamp("pro_expires_at"),
  /** Số lượt sinh đề đã dùng (miễn phí 5 lượt, xem FREE_GENERATIONS). */
  generationsUsed: integer("generations_used").notNull().default(0),
  /** Các Gemini API key của giáo viên (xoay vòng theo geminiKeyIndex). */
  geminiKeys: jsonb("gemini_keys").$type<string[]>().notNull().default([]),
  /** Vị trí key đang dùng trong geminiKeys. */
  geminiKeyIndex: integer("gemini_key_index").notNull().default(0),
  /** Model Gemini giáo viên chọn (mặc định gemini-3.8-flash). */
  geminiModel: varchar("gemini_model", { length: 32 })
    .notNull()
    .default("gemini-3.8-flash"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const exams = pgTable("exams", {
  id: serial("id").primaryKey(),
  teacherId: integer("teacher_id")
    .notNull()
    .references(() => teachers.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 256 }).notNull(),
  subject: varchar("subject", { length: 32 }).notNull().default("Toán"),
  grade: varchar("grade", { length: 16 }).notNull().default("12"),
  topic: varchar("topic", { length: 256 }).notNull().default(""),
  /** 'full' = nguyên đề thi, 'single' = câu lẻ / 1-2 bài. */
  mode: varchar("mode", { length: 16 }).notNull().default("full"),
  /** Nguồn đề gốc: 'text' = dán text, 'file' = tải file (Word/PDF), 'image' = ảnh. */
  sourceType: varchar("source_type", { length: 16 })
    .notNull()
    .default("text"),
  /** Nội dung đề gốc (text đã bóc tách, hoặc text dán trực tiếp). */
  sourceText: text("source_text").notNull().default(""),
  config: jsonb("config").$type<GenConfig>().notNull(),
  parts: jsonb("parts").$type<ExamParts>().notNull().default({
    mcq: [],
    tf: [],
    short: [],
    essay: [],
  }),
  /** Các đề tương tự đã sinh: mã đề (A/B/C/D...) + nội dung từng đề. */
  variants: jsonb("variants")
    .$type<{ code: string; parts: ExamParts }[]>()
    .notNull()
    .default([]),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const generations = pgTable("generations", {
  id: serial("id").primaryKey(),
  teacherId: integer("teacher_id")
    .notNull()
    .references(() => teachers.id, { onDelete: "cascade" }),
  /** Đề đích (null khi sinh thất bại trước lúc lưu đề). */
  examId: integer("exam_id").references(() => exams.id, {
    onDelete: "set null",
  }),
  success: boolean("success").notNull().default(false),
  model: varchar("model", { length: 32 }).notNull().default("gemini-3.8-flash"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
