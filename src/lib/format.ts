import type { Addr } from "./api";

export const fmtAddr = (a: Addr) => (a.name ? `${a.name} <${a.email}>` : a.email);

export function fmtDate(iso: string, full = false): string {
  const d = new Date(iso);
  if (full) return d.toLocaleString();
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString([], { month: "numeric", day: "numeric" });
  return d.toLocaleDateString();
}

export function fmtSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** 纯文本 → HTML，"> " 开头的行渲染为引用块 */
export function textToHtml(text: string): string {
  let html = "";
  let inQuote = false;
  for (const line of text.split("\n")) {
    const q = line.startsWith(">");
    if (q && !inQuote) {
      html += '<blockquote style="margin:0 0 0 .8ex;border-left:2px solid #ccc;padding-left:1ex;color:#555">';
      inQuote = true;
    }
    if (!q && inQuote) {
      html += "</blockquote>";
      inQuote = false;
    }
    html += escapeHtml(q ? line.replace(/^>\s?/, "") : line) + "<br>";
  }
  if (inQuote) html += "</blockquote>";
  return `<div style="font-family:sans-serif;font-size:14px">${html}</div>`;
}

export function initials(name: string): string {
  const s = name.trim();
  if (!s) return "?";
  return /^[\x00-\x7f]/.test(s) ? s.slice(0, 1).toUpperCase() : s.slice(0, 1);
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}
