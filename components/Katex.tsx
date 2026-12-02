"use client";

import katex from "katex";
import { useMemo } from "react";

export function Katex({
  math,
  block = false,
}: {
  math: string;
  block?: boolean;
}) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(math, {
        displayMode: block,
        throwOnError: false,
      });
    } catch {
      return math;
    }
  }, [math, block]);
  if (block) {
    return <div dangerouslySetInnerHTML={{ __html: html }} />;
  }
  return <span dangerouslySetInnerHTML={{ __html: html }} />;
}

/** Render văn bản có công thức $...$ và $$...$$ lẫn trong chữ. */
export function MathText({ text }: { text: string }) {
  const parts = useMemo(() => {
    const out: { key: number; kind: "text" | "math" | "block"; value: string }[] =
      [];
    const re = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g;
    let last = 0;
    let m: RegExpExecArray | null;
    let i = 0;
    while ((m = re.exec(text)) !== null) {
      if (m.index > last) {
        out.push({ key: i++, kind: "text", value: text.slice(last, m.index) });
      }
      if (m[1] !== undefined) {
        out.push({ key: i++, kind: "block", value: m[1] });
      } else {
        out.push({ key: i++, kind: "math", value: m[2] });
      }
      last = m.index + m[0].length;
    }
    if (last < text.length) {
      out.push({ key: i++, kind: "text", value: text.slice(last) });
    }
    return out;
  }, [text]);
  return (
    <>
      {parts.map((p) =>
        p.kind === "text" ? (
          <span key={p.key}>{p.value}</span>
        ) : (
          <Katex key={p.key} math={p.value} block={p.kind === "block"} />
        )
      )}
    </>
  );
}
