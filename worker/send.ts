import { decryptSecret } from "./crypto";
import { buildMime, newMessageId, type Addr, type OutAttachment } from "./mime";
import { smtpSend } from "./smtp";
import { accountOwns, getAccount, getMessage, resolveThread, type Account, type MessageRow } from "./store";
import { clamp, htmlToText, makeSnippet, newId, normMsgId, parseRefs, stripReplyPrefix } from "./util";

export interface SendInput {
  accountId?: string;
  from?: string;
  to: Addr[];
  cc: Addr[];
  bcc: Addr[];
  subject: string;
  text?: string;
  html?: string;
  attachments: OutAttachment[];
  /** 回复/转发时的原邮件 id；回复时强制使用原邮件所属账户与收件地址发信 */
  replyToMessageId?: string;
}

export class SendError extends Error {}

/**
 * 回复时选择发件地址：
 *  - 原邮件在“已发送”里：沿用当时的发件地址
 *  - 原邮件是收到的：用它实际投递到的地址（catch-all 时即具体别名）
 *  - 再退而求其次：原邮件 To/Cc 中属于本账户的地址 → 账户主地址
 */
export function pickReplyFrom(acc: Account, orig: MessageRow): string {
  if (orig.folder === "sent" && accountOwns(acc, orig.from_addr)) return orig.from_addr;
  if (orig.delivered_to && accountOwns(acc, orig.delivered_to)) return orig.delivered_to;
  const rcpts = [...(JSON.parse(orig.to_json) as Addr[]), ...(JSON.parse(orig.cc_json) as Addr[])];
  return rcpts.find((a) => accountOwns(acc, a.email))?.email ?? acc.email;
}

/** References 头不能超过 2048 字节（Cloudflare 限制），保留首条 + 最近若干条 */
function trimRefs(refs: string[]): string[] {
  const out = [...refs];
  while (out.length > 2 && out.join(" ").length > 1900) out.splice(1, 1);
  return out;
}

export async function sendMessage(env: Env, input: SendInput): Promise<{ id: string; threadId: string }> {
  let acc: Account | null;
  let fromEmail: string;
  let inReplyTo: string | null = null;
  let refs: string[] = [];
  let threadId: string | null = null;

  if (input.replyToMessageId) {
    const orig = await getMessage(env, input.replyToMessageId);
    if (!orig) throw new SendError("原邮件不存在");
    acc = await getAccount(env, orig.account_id);
    if (!acc) throw new SendError("原邮件所属账户已删除");
    fromEmail = pickReplyFrom(acc, orig);
    if (orig.message_id) {
      inReplyTo = orig.message_id;
      refs = trimRefs([...new Set([...parseRefs(orig.refs), orig.message_id])]);
    }
    threadId = orig.thread_id;
  } else {
    acc = input.accountId ? await getAccount(env, input.accountId) : null;
    if (!acc) throw new SendError("请选择发件账户");
    fromEmail = input.from && accountOwns(acc, input.from) ? input.from.toLowerCase() : acc.email;
  }

  if (!input.to.length && !input.cc.length && !input.bcc.length) throw new SendError("至少需要一个收件人");
  const text = input.text ?? (input.html ? htmlToText(input.html) : "");
  const from: Addr = { email: fromEmail, name: acc.display_name || undefined };
  const messageId = newMessageId(fromEmail);

  // 无论走哪个通道都生成一份 MIME 存档（用于“已发送”查看附件）
  const raw = buildMime({
    from, to: input.to, cc: input.cc, subject: input.subject, text, html: input.html,
    messageId, inReplyTo, references: refs, attachments: input.attachments,
  });

  let finalMessageId = messageId;
  if (acc.send_method === "smtp") {
    if (!acc.smtp_host || !acc.smtp_port) throw new SendError("SMTP 未配置");
    await smtpSend(
      {
        host: acc.smtp_host,
        port: acc.smtp_port,
        security: acc.smtp_security ?? "tls",
        user: acc.smtp_user ?? "",
        pass: await decryptSecret(env.APP_SECRET, acc.smtp_pass_enc),
      },
      fromEmail,
      [...input.to, ...input.cc, ...input.bcc].map((a) => a.email),
      raw,
    );
  } else {
    const cf = (a: Addr) => (a.name ? { email: a.email, name: a.name } : a.email);
    const headers: Record<string, string> = {};
    if (inReplyTo) headers["In-Reply-To"] = inReplyTo;
    if (refs.length) headers["References"] = refs.join(" ");
    const msg = {
      from: cf(from),
      ...(input.to.length ? { to: input.to.map(cf) } : {}),
      ...(input.cc.length ? { cc: input.cc.map(cf) } : {}),
      ...(input.bcc.length ? { bcc: input.bcc.map(cf) } : {}),
      subject: input.subject,
      text,
      html: input.html,
      headers: Object.keys(headers).length ? headers : undefined,
      attachments: input.attachments.length
        ? input.attachments.map((a) => ({ content: a.content, filename: a.filename, type: a.type || "application/octet-stream", disposition: "attachment" as const }))
        : undefined,
    } as EmailMessageBuilder; // to/cc/bcc 至少一个已在上方校验
    const res = await env.EMAIL.send(msg);
    // Cloudflare 自动生成 Message-ID，记录下来以便对方回复时归入同一线程
    finalMessageId = normMsgId(res.messageId) ?? messageId;
  }

  // 保存到“已发送”
  const id = newId();
  const rawKey = `raw/${acc.id}/${id}.eml`;
  await env.MAIL_BUCKET.put(rawKey, raw, { httpMetadata: { contentType: "message/rfc822" } });
  threadId ??= await resolveThread(env, acc.id, [], input.subject, false);
  await env.DB.prepare(
    `INSERT INTO messages (id, account_id, folder, thread_id, message_id, in_reply_to, refs, delivered_to,
      from_addr, from_name, to_json, cc_json, subject, subject_norm, snippet, body_text, body_html,
      raw_key, attachments_json, source, seen, starred, date)
     VALUES (?, ?, 'sent', ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'local', 1, 0, ?)`,
  )
    .bind(
      id, acc.id, threadId, finalMessageId, inReplyTo, refs.join(" ") || null,
      fromEmail, acc.display_name, JSON.stringify(input.to), JSON.stringify([...input.cc]),
      input.subject, stripReplyPrefix(input.subject), makeSnippet(text), clamp(text), clamp(input.html ?? null),
      rawKey, JSON.stringify(input.attachments.map((a) => ({ filename: a.filename, type: a.type, size: a.content.byteLength }))),
      new Date().toISOString(),
    )
    .run();
  return { id, threadId };
}

/** 计算回复 / 全部回复的收件人（与前端逻辑一致） */
export function replyRecipients(acc: Account, orig: MessageRow, all: boolean): { to: Addr[]; cc: Addr[] } {
  const origTo = JSON.parse(orig.to_json) as Addr[];
  const origCc = JSON.parse(orig.cc_json) as Addr[];
  const sentByMe = orig.folder === "sent";
  const to: Addr[] = sentByMe
    ? origTo
    : [orig.reply_to ? { email: orig.reply_to } : { email: orig.from_addr, name: orig.from_name || undefined }];
  if (!all) return { to, cc: [] };
  const exclude = new Set([pickReplyFrom(acc, orig), acc.email, ...to.map((a) => a.email)]);
  const cc = [...(sentByMe ? [] : origTo), ...origCc].filter((a) => !exclude.has(a.email) && !accountOwns(acc, a.email));
  return { to, cc };
}
