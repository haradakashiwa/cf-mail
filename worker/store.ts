import PostalMime, { type Address, type Email } from "postal-mime";
import type { Addr } from "./mime";
import { clamp, domainOf, makeSnippet, newId, normMsgId, parseRefs, stripReplyPrefix } from "./util";

export interface Account {
  id: string;
  name: string;
  email: string;
  display_name: string;
  catch_all: number;
  send_method: "cloudflare" | "smtp";
  smtp_host: string | null;
  smtp_port: number | null;
  smtp_security: "tls" | "starttls" | null;
  smtp_user: string | null;
  smtp_pass_enc: string | null;
  imap_enabled: number;
  imap_host: string | null;
  imap_port: number | null;
  imap_user: string | null;
  imap_pass_enc: string | null;
  imap_last_uid: number;
  imap_uidvalidity: number;
  imap_last_sync: string | null;
  imap_last_error: string | null;
  forward_to: string | null;
  signature: string;
  created_at: string;
}

export interface MessageRow {
  id: string;
  account_id: string;
  folder: string;
  thread_id: string;
  message_id: string | null;
  in_reply_to: string | null;
  refs: string | null;
  delivered_to: string | null;
  from_addr: string;
  from_name: string;
  reply_to: string | null;
  to_json: string;
  cc_json: string;
  subject: string;
  subject_norm: string;
  snippet: string;
  body_text: string | null;
  body_html: string | null;
  raw_key: string | null;
  attachments_json: string;
  source: string;
  seen: number;
  starred: number;
  date: string;
}

export interface AttachmentMeta {
  filename: string;
  type: string;
  size: number;
  contentId?: string;
  inline?: boolean;
}

export const getAccount = (env: Env, id: string) =>
  env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(id).first<Account>();

export const getMessage = (env: Env, id: string) =>
  env.DB.prepare("SELECT * FROM messages WHERE id = ?").bind(id).first<MessageRow>();

/** 地址是否属于该账户（精确匹配，或 catch-all 同域名） */
export function accountOwns(acc: Account, addr: string): boolean {
  const a = addr.toLowerCase();
  return a === acc.email || (!!acc.catch_all && domainOf(a) === domainOf(acc.email));
}

/** 收信路由：先精确匹配，再匹配 catch-all 域名 */
export async function findAccountForAddress(env: Env, addr: string): Promise<Account | null> {
  const a = addr.toLowerCase();
  const exact = await env.DB.prepare("SELECT * FROM accounts WHERE email = ?").bind(a).first<Account>();
  if (exact) return exact;
  const { results } = await env.DB.prepare("SELECT * FROM accounts WHERE catch_all = 1").all<Account>();
  return results.find((acc) => domainOf(acc.email) === domainOf(a)) ?? null;
}

export function flatten(list: Address[] | undefined): Addr[] {
  const out: Addr[] = [];
  for (const a of list ?? []) {
    if (a.group) out.push(...a.group.map((m) => ({ email: m.address.toLowerCase(), name: m.name || undefined })));
    else if (a.address) out.push({ email: a.address.toLowerCase(), name: a.name || undefined });
  }
  return out;
}

/** 线程归并：先按 In-Reply-To/References，再按主题兜底（仅回复类邮件，60 天内） */
export async function resolveThread(
  env: Env,
  accountId: string,
  ids: string[],
  subject: string,
  isReply: boolean,
): Promise<string> {
  const uniq = [...new Set(ids.filter(Boolean))].slice(-30);
  if (uniq.length) {
    const ph = uniq.map(() => "?").join(",");
    const hit = await env.DB.prepare(
      `SELECT thread_id FROM messages WHERE account_id = ? AND message_id IN (${ph}) LIMIT 1`,
    )
      .bind(accountId, ...uniq)
      .first<{ thread_id: string }>();
    if (hit) return hit.thread_id;
  }
  const norm = stripReplyPrefix(subject);
  if (isReply && norm) {
    const hit = await env.DB.prepare(
      `SELECT thread_id FROM messages WHERE account_id = ? AND subject_norm = ? AND date > ? ORDER BY date DESC LIMIT 1`,
    )
      .bind(accountId, norm, new Date(Date.now() - 60 * 864e5).toISOString())
      .first<{ thread_id: string }>();
    if (hit) return hit.thread_id;
  }
  return newId();
}

export function attachmentMeta(parsed: Email): AttachmentMeta[] {
  return parsed.attachments.map((a, i) => ({
    filename: a.filename || `attachment-${i + 1}`,
    type: a.mimeType,
    size: typeof a.content === "string" ? a.content.length : a.content.byteLength,
    contentId: a.contentId?.replace(/^<|>$/g, ""),
    inline: a.disposition === "inline" || !!a.related,
  }));
}

/** 解析并保存一封收到的邮件（Cloudflare Email Routing 或 IMAP） */
export async function ingestRaw(
  env: Env,
  acc: Account,
  raw: Uint8Array,
  opts: { source: "cloudflare" | "imap"; deliveredTo?: string },
): Promise<string | null> {
  const parsed = await PostalMime.parse(raw);
  const messageId = normMsgId(parsed.messageId) ?? `<${newId()}@cf-mail.local>`;

  const dup = await env.DB.prepare("SELECT id FROM messages WHERE account_id = ? AND folder = 'inbox' AND message_id = ?")
    .bind(acc.id, messageId)
    .first();
  if (dup) return null;

  const to = flatten(parsed.to);
  const cc = flatten(parsed.cc);
  const from = flatten(parsed.from ? [parsed.from] : [])[0] ?? { email: "" };
  const replyTo = flatten(parsed.replyTo)[0]?.email ?? null;

  // 实际投递地址：信封地址 > 收件人中属于本账户的地址 > 账户主地址
  const deliveredTo =
    opts.deliveredTo?.toLowerCase() ??
    [...to, ...cc].find((a) => accountOwns(acc, a.email))?.email ??
    (parsed.deliveredTo && accountOwns(acc, parsed.deliveredTo) ? parsed.deliveredTo.toLowerCase() : acc.email);

  const inReplyTo = normMsgId(parsed.inReplyTo);
  const refs = parseRefs(parsed.references);
  const subject = parsed.subject ?? "";
  const threadId = await resolveThread(env, acc.id, [...refs, inReplyTo ?? ""], subject, !!inReplyTo || stripReplyPrefix(subject) !== subject);

  const id = newId();
  const rawKey = `raw/${acc.id}/${id}.eml`;
  await env.MAIL_BUCKET.put(rawKey, raw, { httpMetadata: { contentType: "message/rfc822" } });

  const date = parsed.date && !isNaN(Date.parse(parsed.date)) ? new Date(parsed.date).toISOString() : new Date().toISOString();
  const text = parsed.text ?? "";

  await env.DB.prepare(
    `INSERT INTO messages (id, account_id, folder, thread_id, message_id, in_reply_to, refs, delivered_to,
      from_addr, from_name, reply_to, to_json, cc_json, subject, subject_norm, snippet, body_text, body_html,
      raw_key, attachments_json, source, seen, starred, date)
     VALUES (?, ?, 'inbox', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`,
  )
    .bind(
      id, acc.id, threadId, messageId, inReplyTo, refs.join(" ") || null, deliveredTo,
      from.email, from.name ?? "", replyTo, JSON.stringify(to), JSON.stringify(cc),
      subject, stripReplyPrefix(subject), makeSnippet(text || parsed.html?.replace(/<[^>]+>/g, " ")),
      clamp(text), clamp(parsed.html), rawKey, JSON.stringify(attachmentMeta(parsed)), opts.source, date,
    )
    .run();
  return id;
}

export interface ListOptions {
  folder?: string;
  account?: string;
  q?: string;
  cursor?: string;
  limit?: number;
}

const LIST_COLS =
  "id, account_id, folder, thread_id, from_addr, from_name, to_json, subject, snippet, seen, starred, date, source, attachments_json != '[]' AS has_attachments";

export type ListedMessage = Omit<MessageRow, "to_json"> & { to: Addr[]; has_attachments: number };

export async function listMessages(env: Env, o: ListOptions): Promise<{ items: ListedMessage[]; nextCursor: string | null }> {
  const where: string[] = [];
  const args: unknown[] = [];
  if (o.folder === "starred") where.push("starred = 1 AND folder != 'trash'");
  else if (o.folder === "unread") where.push("seen = 0 AND folder = 'inbox'");
  else {
    where.push("folder = ?");
    args.push(o.folder || "inbox");
  }
  if (o.account) {
    where.push("account_id = ?");
    args.push(o.account);
  }
  if (o.q) {
    const like = `%${o.q.replace(/[%_]/g, "")}%`;
    where.push("(subject LIKE ? OR from_addr LIKE ? OR from_name LIKE ? OR snippet LIKE ? OR to_json LIKE ?)");
    args.push(like, like, like, like, like);
  }
  if (o.cursor) {
    const [d, id] = o.cursor.split("|");
    where.push("(date < ? OR (date = ? AND id < ?))");
    args.push(d, d, id);
  }
  const limit = Math.min(Math.max(Number(o.limit) || 50, 1), 100);
  const { results } = await env.DB.prepare(
    `SELECT ${LIST_COLS} FROM messages WHERE ${where.join(" AND ")} ORDER BY date DESC, id DESC LIMIT ?`,
  )
    .bind(...args, limit)
    .all<MessageRow & { has_attachments: number }>();
  const last = results[results.length - 1];
  return {
    items: results.map(({ to_json, ...m }) => ({ ...m, to: JSON.parse(to_json) as Addr[] })),
    nextCursor: results.length === limit && last ? `${last.date}|${last.id}` : null,
  };
}

/** 删除邮件（含 R2 原文与 AI 缓存） */
export async function deleteMessage(env: Env, m: MessageRow): Promise<void> {
  if (m.raw_key) await env.MAIL_BUCKET.delete(m.raw_key);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM ai_cache WHERE message_id = ?").bind(m.id),
    env.DB.prepare("DELETE FROM messages WHERE id = ?").bind(m.id),
  ]);
}
