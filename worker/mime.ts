import { bytesToBase64, domainOf, utf8 } from "./util";

export interface Addr {
  email: string;
  name?: string;
}

export interface OutAttachment {
  filename: string;
  type: string;
  content: Uint8Array;
}

export interface MimeInput {
  from: Addr;
  to: Addr[];
  cc: Addr[];
  subject: string;
  text: string;
  html?: string;
  messageId: string;
  inReplyTo?: string | null;
  references?: string[];
  attachments?: OutAttachment[];
}

const isAscii = (s: string) => /^[\x20-\x7e]*$/.test(s);

/** RFC 2047 编码，按 UTF-8 字节切片避免截断多字节字符 */
export function encodeWord(s: string): string {
  if (isAscii(s)) return s;
  const words: string[] = [];
  let chunk = "";
  for (const ch of s) {
    if (utf8(chunk + ch).length > 45) {
      words.push(chunk);
      chunk = "";
    }
    chunk += ch;
  }
  if (chunk) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${bytesToBase64(utf8(w))}?=`).join("\r\n ");
}

export function formatAddr(a: Addr): string {
  if (!a.name) return `<${a.email}>`;
  const name = isAscii(a.name) ? `"${a.name.replace(/["\\]/g, "\\$&")}"` : encodeWord(a.name);
  return `${name} <${a.email}>`;
}

function b64Body(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/.{1,76}/g, "$&\r\n");
}

const boundary = () => "=_cfmail_" + crypto.randomUUID().replace(/-/g, "");

export const newMessageId = (fromEmail: string) => `<${crypto.randomUUID()}@${domainOf(fromEmail)}>`;

/** 构建 RFC 5322 邮件（全部正文 base64，保证 7bit 安全） */
export function buildMime(m: MimeInput): string {
  const h: string[] = [
    `From: ${formatAddr(m.from)}`,
    `To: ${m.to.map(formatAddr).join(", ")}`,
  ];
  if (m.cc.length) h.push(`Cc: ${m.cc.map(formatAddr).join(", ")}`);
  h.push(
    `Subject: ${encodeWord(m.subject)}`,
    `Date: ${new Date().toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: ${m.messageId}`,
  );
  if (m.inReplyTo) h.push(`In-Reply-To: ${m.inReplyTo}`);
  if (m.references?.length) h.push(`References: ${m.references.join("\r\n ")}`);
  h.push("MIME-Version: 1.0", "X-Mailer: cf-mail");

  const textPart = `Content-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64Body(utf8(m.text))}`;
  let body: string;
  if (m.html) {
    const b = boundary();
    const htmlPart = `Content-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64Body(utf8(m.html))}`;
    body = `Content-Type: multipart/alternative; boundary="${b}"\r\n\r\n--${b}\r\n${textPart}\r\n--${b}\r\n${htmlPart}\r\n--${b}--\r\n`;
  } else {
    body = textPart;
  }

  if (m.attachments?.length) {
    const b = boundary();
    const parts = [body];
    for (const a of m.attachments) {
      const fn = encodeWord(a.filename).replace(/"/g, "");
      parts.push(
        `Content-Type: ${a.type || "application/octet-stream"}; name="${fn}"\r\n` +
          `Content-Disposition: attachment; filename="${fn}"\r\n` +
          `Content-Transfer-Encoding: base64\r\n\r\n${b64Body(a.content)}`,
      );
    }
    body =
      `Content-Type: multipart/mixed; boundary="${b}"\r\n\r\n` +
      parts.map((p) => `--${b}\r\n${p}\r\n`).join("") +
      `--${b}--\r\n`;
  }

  // body 以自身的 Content-Type 头开头，直接拼在顶层头部之后
  return h.join("\r\n") + "\r\n" + body;
}
