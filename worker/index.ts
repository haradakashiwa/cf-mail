import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import PostalMime, { addressParser } from "postal-mime";
import {
  checkPassword, createSession, decryptSecret, encryptSecret, hashPassword, verifyPasswordHash, verifySession,
} from "./crypto";
import type { Addr, OutAttachment } from "./mime";
import { sendMessage, SendError, pickReplyFrom } from "./send";
import { smtpVerify } from "./smtp";
import { AiError, chat, composeEmail, summarize, translate, writeReply } from "./ai";
import { handleMcp } from "./mcp";
import { runAssistant, type ChatTurn } from "./assistant";
import { getAiConfig, getSettings, LOGO_KEY, setSettings, sha256Hex, type Settings } from "./settings";
import {
  deleteMessage, findAccountForAddress, getAccount, getMessage, ingestRaw, listMessages, type Account, type MessageRow,
} from "./store";
import { syncAll, syncImapAccount } from "./sync";
import { b64url, base64ToBytes, bytesToBase64, newId } from "./util";

const COOKIE = "cfm_session";
const app = new Hono<{ Bindings: Env }>().basePath("/api");

app.onError((err, c) => {
  if (err instanceof SendError) return c.json({ error: err.message }, 400);
  if (err instanceof AiError) return c.json({ error: err.message }, 502);
  console.error(err);
  const code = (err as { code?: string }).code;
  return c.json({ error: code ? `${code}: ${err.message}` : err.message }, 500);
});

// ---------- 认证 ----------
// 管理员密码首次访问时由用户设置，哈希保存在 settings 表（不走 getSettings/setSettings，避免被设置接口读写）。
// 兼容旧部署：数据库里还没有密码时，若配置了 ADMIN_PASSWORD 环境变量则用它登录。
const PW_KEY = "admin_password_hash";
const MIN_PW = 8;

type Auth =
  | { mode: "setup" }
  | { mode: "db"; hash: string; ver: string }
  | { mode: "env"; password: string; ver: string };

async function getAuth(env: Env): Promise<Auth> {
  const hash = await env.DB.prepare("SELECT value FROM settings WHERE key = ?").bind(PW_KEY).first<string>("value");
  if (hash) return { mode: "db", hash, ver: hash };
  const legacy = (env as { ADMIN_PASSWORD?: string }).ADMIN_PASSWORD;
  if (legacy) return { mode: "env", password: legacy, ver: "env" };
  return { mode: "setup" };
}

async function checkAdminPassword(env: Env, auth: Auth, input: string): Promise<boolean> {
  if (auth.mode === "db") return verifyPasswordHash(input, auth.hash);
  if (auth.mode === "env") return checkPassword(env.APP_SECRET, input, auth.password);
  return false;
}

function validatePassword(pw: unknown): string {
  if (typeof pw !== "string" || pw.length < MIN_PW) throw new SendError(`密码至少 ${MIN_PW} 位`);
  if (pw.length > 256) throw new SendError("密码过长");
  return pw;
}

async function startSession(c: Context<{ Bindings: Env }>, ver: string) {
  setCookie(c, COOKIE, await createSession(c.env.APP_SECRET, ver), {
    httpOnly: true, secure: true, sameSite: "Strict", path: "/api", maxAge: 7 * 24 * 3600,
  });
}

const failDelay = () => new Promise((r) => setTimeout(r, 800));

app.use("*", async (c, next) => {
  // 跨站写请求拦截（配合 SameSite=Strict）
  if (c.req.method !== "GET") {
    const origin = c.req.header("origin");
    if (origin && new URL(origin).host !== new URL(c.req.url).host) return c.json({ error: "bad origin" }, 403);
  }
  if (c.req.path.startsWith("/api/public/")) return next();
  if (!c.env.APP_SECRET) return c.json({ error: "服务端未配置 APP_SECRET" }, 500);
  if (c.req.path === "/api/login" || c.req.path === "/api/setup") return next();
  const auth = await getAuth(c.env);
  if (auth.mode === "setup") return c.json({ error: "请先设置管理员密码", setup: true }, 401);
  if (!(await verifySession(c.env.APP_SECRET, getCookie(c, COOKIE), auth.ver))) return c.json({ error: "unauthorized" }, 401);
  return next();
});

/** 登录页用：是否需要首次设置密码 */
app.get("/public/auth", async (c) => c.json({ setup: (await getAuth(c.env)).mode === "setup" }));

/** 首次设置管理员密码（仅在尚未设置时可用） */
app.post("/setup", async (c) => {
  const { password } = await c.req.json<{ password?: string }>();
  const pw = validatePassword(password);
  if ((await getAuth(c.env)).mode !== "setup") return c.json({ error: "管理员密码已设置，请直接登录" }, 409);
  const hash = await hashPassword(pw);
  // DO NOTHING 防止并发请求互相覆盖：只有第一个设置成功
  const r = await c.env.DB.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING").bind(PW_KEY, hash).run();
  if (!r.meta.changes) return c.json({ error: "管理员密码已设置，请直接登录" }, 409);
  await startSession(c, hash);
  return c.json({ ok: true });
});

app.post("/login", async (c) => {
  const { password } = await c.req.json<{ password: string }>();
  const auth = await getAuth(c.env);
  if (auth.mode === "setup") return c.json({ error: "请先设置管理员密码", setup: true }, 409);
  if (!(await checkAdminPassword(c.env, auth, password ?? ""))) {
    await failDelay();
    return c.json({ error: "密码错误" }, 401);
  }
  await startSession(c, auth.ver);
  return c.json({ ok: true });
});

app.post("/logout", (c) => {
  deleteCookie(c, COOKIE, { path: "/api" });
  return c.json({ ok: true });
});

/** 修改管理员密码；其他设备上的登录会失效 */
app.post("/password", async (c) => {
  const { current, password } = await c.req.json<{ current?: string; password?: string }>();
  const pw = validatePassword(password);
  const auth = await getAuth(c.env);
  if (!(await checkAdminPassword(c.env, auth, current ?? ""))) {
    await failDelay();
    return c.json({ error: "当前密码不正确" }, 400);
  }
  const hash = await hashPassword(pw);
  await c.env.DB.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(PW_KEY, hash).run();
  await startSession(c, hash);
  return c.json({ ok: true });
});

app.get("/me", (c) => c.json({ ok: true }));

// ---------- 账户 ----------
function publicAccount(a: Account) {
  const { smtp_pass_enc, imap_pass_enc, ...rest } = a;
  return { ...rest, has_smtp_pass: !!smtp_pass_enc, has_imap_pass: !!imap_pass_enc };
}

interface AccountInput {
  name?: string;
  email?: string;
  display_name?: string;
  catch_all?: boolean;
  send_method?: "cloudflare" | "smtp";
  smtp_host?: string;
  smtp_port?: number;
  smtp_security?: "tls" | "starttls";
  smtp_user?: string;
  smtp_pass?: string;
  imap_enabled?: boolean;
  imap_host?: string;
  imap_port?: number;
  imap_user?: string;
  imap_pass?: string;
  forward_to?: string;
  signature?: string;
}

const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

async function accountFields(env: Env, b: AccountInput, existing?: Account) {
  const email = (b.email ?? existing?.email ?? "").trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw new SendError("邮箱地址无效");
  const send_method = b.send_method ?? existing?.send_method ?? "cloudflare";
  if (send_method === "smtp" && !(b.smtp_host ?? existing?.smtp_host)) throw new SendError("SMTP 需要填写服务器地址");
  if (b.imap_enabled && !(b.imap_host ?? existing?.imap_host)) throw new SendError("IMAP 需要填写服务器地址");
  const enc = async (v: string | undefined, old: string | null | undefined) =>
    v ? await encryptSecret(env.APP_SECRET, v) : (old ?? null);
  return {
    name: (b.name ?? existing?.name ?? email).trim() || email,
    email,
    display_name: (b.display_name ?? existing?.display_name ?? "").trim(),
    catch_all: (b.catch_all ?? !!existing?.catch_all) ? 1 : 0,
    send_method,
    smtp_host: b.smtp_host?.trim() || existing?.smtp_host || null,
    smtp_port: Number(b.smtp_port ?? existing?.smtp_port ?? 465) || 465,
    smtp_security: b.smtp_security ?? existing?.smtp_security ?? "tls",
    smtp_user: b.smtp_user?.trim() ?? existing?.smtp_user ?? null,
    smtp_pass_enc: await enc(b.smtp_pass, existing?.smtp_pass_enc),
    imap_enabled: (b.imap_enabled ?? !!existing?.imap_enabled) ? 1 : 0,
    imap_host: b.imap_host?.trim() || existing?.imap_host || null,
    imap_port: Number(b.imap_port ?? existing?.imap_port ?? 993) || 993,
    imap_user: b.imap_user?.trim() ?? existing?.imap_user ?? null,
    imap_pass_enc: await enc(b.imap_pass, existing?.imap_pass_enc),
    forward_to: b.forward_to !== undefined ? b.forward_to.trim() || null : (existing?.forward_to ?? null),
    signature: b.signature ?? existing?.signature ?? "",
  };
}

app.get("/accounts", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT * FROM accounts ORDER BY created_at").all<Account>();
  return c.json(results.map(publicAccount));
});

app.post("/accounts", async (c) => {
  const f = await accountFields(c.env, await c.req.json<AccountInput>());
  const id = newId();
  const cols = Object.keys(f);
  try {
    await c.env.DB.prepare(`INSERT INTO accounts (id, ${cols.join(",")}) VALUES (?, ${cols.map(() => "?").join(",")})`)
      .bind(id, ...Object.values(f))
      .run();
  } catch (e) {
    if (String(e).includes("UNIQUE")) throw new SendError("该邮箱已存在");
    throw e;
  }
  return c.json(publicAccount((await getAccount(c.env, id))!));
});

app.put("/accounts/:id", async (c) => {
  const existing = await getAccount(c.env, c.req.param("id"));
  if (!existing) return c.json({ error: "not found" }, 404);
  const f = await accountFields(c.env, await c.req.json<AccountInput>(), existing);
  const cols = Object.keys(f);
  await c.env.DB.prepare(`UPDATE accounts SET ${cols.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`)
    .bind(...Object.values(f), existing.id)
    .run();
  return c.json(publicAccount((await getAccount(c.env, existing.id))!));
});

app.delete("/accounts/:id", async (c) => {
  const id = c.req.param("id");
  // 删除 R2 原始邮件
  let cursor: string | undefined;
  do {
    const list = await c.env.MAIL_BUCKET.list({ prefix: `raw/${id}/`, cursor });
    if (list.objects.length) await c.env.MAIL_BUCKET.delete(list.objects.map((o) => o.key));
    cursor = list.truncated ? list.cursor : undefined;
  } while (cursor);
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM ai_cache WHERE message_id IN (SELECT id FROM messages WHERE account_id = ?)").bind(id),
    c.env.DB.prepare("DELETE FROM messages WHERE account_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(id),
  ]);
  return c.json({ ok: true });
});

app.post("/accounts/:id/sync", async (c) => {
  const acc = await getAccount(c.env, c.req.param("id"));
  if (!acc) return c.json({ error: "not found" }, 404);
  if (!acc.imap_enabled) return c.json({ error: "该账户未启用 IMAP 收信" }, 400);
  return c.json(await syncImapAccount(c.env, acc));
});

app.post("/accounts/:id/test", async (c) => {
  const acc = await getAccount(c.env, c.req.param("id"));
  if (!acc) return c.json({ error: "not found" }, 404);
  if (acc.send_method !== "smtp") return c.json({ ok: true, note: "Cloudflare 发信无需测试连接" });
  await smtpVerify({
    host: acc.smtp_host!, port: acc.smtp_port ?? 465, security: acc.smtp_security ?? "tls",
    user: acc.smtp_user ?? "", pass: await decryptSecret(c.env.APP_SECRET, acc.smtp_pass_enc),
  });
  return c.json({ ok: true });
});

// ---------- 邮件 ----------
app.get("/messages", async (c) => {
  const q = c.req.query();
  return c.json(await listMessages(c.env, { folder: q.folder, account: q.account, q: q.q, cursor: q.cursor, limit: Number(q.limit) || 50 }));
});

app.get("/counts", async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT account_id, COUNT(*) AS unread FROM messages WHERE folder = 'inbox' AND seen = 0 GROUP BY account_id",
  ).all<{ account_id: string; unread: number }>();
  return c.json(Object.fromEntries(results.map((r) => [r.account_id, r.unread])));
});

/** 把 HTML 中的 cid: 内联图片替换为 data: URI（iframe 沙箱内无法带 cookie 拉取） */
async function inlineCids(env: Env, m: MessageRow): Promise<string | null> {
  if (!m.body_html || !m.raw_key || !/cid:/i.test(m.body_html)) return m.body_html;
  const obj = await env.MAIL_BUCKET.get(m.raw_key);
  if (!obj) return m.body_html;
  const parsed = await PostalMime.parse(await obj.arrayBuffer());
  const map = new Map<string, string>();
  for (const a of parsed.attachments) {
    if (!a.contentId || typeof a.content === "string" || a.content.byteLength > 2_000_000) continue;
    const bytes = a.content instanceof Uint8Array ? a.content : new Uint8Array(a.content);
    map.set(a.contentId.replace(/^<|>$/g, "").toLowerCase(), `data:${a.mimeType};base64,${bytesToBase64(bytes)}`);
  }
  return m.body_html.replace(/cid:([^"'\s)>]+)/gi, (all, id: string) => map.get(id.toLowerCase()) ?? all);
}

app.get("/messages/:id", async (c) => {
  const m = await getMessage(c.env, c.req.param("id"));
  if (!m) return c.json({ error: "not found" }, 404);
  if (!m.seen) await c.env.DB.prepare("UPDATE messages SET seen = 1 WHERE id = ?").bind(m.id).run();
  const acc = await getAccount(c.env, m.account_id);
  const { results: thread } = await c.env.DB.prepare(
    `SELECT id, folder, from_addr, from_name, subject, snippet, date FROM messages
     WHERE thread_id = ? AND folder != 'trash' ORDER BY date`,
  )
    .bind(m.thread_id)
    .all();
  const { raw_key, to_json, cc_json, attachments_json, ...rest } = m;
  return c.json({
    ...rest,
    seen: 1,
    body_html: await inlineCids(c.env, m),
    to: JSON.parse(to_json),
    cc: JSON.parse(cc_json),
    attachments: JSON.parse(attachments_json),
    account: acc ? { id: acc.id, name: acc.name, email: acc.email, send_method: acc.send_method } : null,
    // 回复时将使用的发件地址（前端仅展示，服务端发送时会再次强制）
    reply_from: acc ? pickReplyFrom(acc, m) : null,
    thread,
    ai: await cachedAi(c.env, m.id),
  });
});

app.patch("/messages/:id", async (c) => {
  const b = await c.req.json<{ seen?: boolean; starred?: boolean; folder?: string }>();
  const sets: string[] = [];
  const args: unknown[] = [];
  if (b.seen !== undefined) sets.push("seen = ?"), args.push(b.seen ? 1 : 0);
  if (b.starred !== undefined) sets.push("starred = ?"), args.push(b.starred ? 1 : 0);
  if (b.folder && ["inbox", "sent", "trash"].includes(b.folder)) sets.push("folder = ?"), args.push(b.folder);
  if (!sets.length) return c.json({ ok: true });
  await c.env.DB.prepare(`UPDATE messages SET ${sets.join(", ")} WHERE id = ?`).bind(...args, c.req.param("id")).run();
  return c.json({ ok: true });
});

app.delete("/messages/:id", async (c) => {
  const m = await getMessage(c.env, c.req.param("id"));
  if (!m) return c.json({ error: "not found" }, 404);
  if (m.folder !== "trash") {
    await c.env.DB.prepare("UPDATE messages SET folder = 'trash' WHERE id = ?").bind(m.id).run();
    return c.json({ ok: true, trashed: true });
  }
  await deleteMessage(c.env, m);
  return c.json({ ok: true, deleted: true });
});

app.get("/messages/:id/raw", async (c) => {
  const m = await getMessage(c.env, c.req.param("id"));
  const obj = m?.raw_key ? await c.env.MAIL_BUCKET.get(m.raw_key) : null;
  if (!obj) return c.json({ error: "not found" }, 404);
  return new Response(obj.body, {
    headers: { "content-type": "message/rfc822", "content-disposition": `attachment; filename="${m!.id}.eml"` },
  });
});

app.get("/messages/:id/attachments/:idx", async (c) => {
  const m = await getMessage(c.env, c.req.param("id"));
  const obj = m?.raw_key ? await c.env.MAIL_BUCKET.get(m.raw_key) : null;
  if (!obj) return c.json({ error: "not found" }, 404);
  const parsed = await PostalMime.parse(await obj.arrayBuffer());
  const a = parsed.attachments[Number(c.req.param("idx"))];
  if (!a || typeof a.content === "string") return c.json({ error: "not found" }, 404);
  const name = a.filename || "attachment";
  return new Response(a.content, {
    headers: {
      "content-type": "application/octet-stream",
      "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
      "x-content-type-options": "nosniff",
    },
  });
});

// ---------- 发信 ----------
function parseAddrs(s: string | undefined): Addr[] {
  if (!s?.trim()) return [];
  const out: Addr[] = [];
  for (const a of addressParser(s, { flatten: true })) {
    if (!a.address || !EMAIL_RE.test(a.address)) throw new SendError(`无效地址：${a.address || a.name}`);
    out.push({ email: a.address.toLowerCase(), name: a.name || undefined });
  }
  return out;
}

app.post("/send", async (c) => {
  const b = await c.req.json<{
    account_id?: string;
    from?: string;
    to?: string;
    cc?: string;
    bcc?: string;
    subject?: string;
    text?: string;
    html?: string;
    reply_to_message_id?: string;
    attachments?: { filename: string; type: string; data: string }[];
  }>();
  const attachments: OutAttachment[] = (b.attachments ?? []).map((a) => ({
    filename: a.filename,
    type: a.type || "application/octet-stream",
    content: base64ToBytes(a.data),
  }));
  const res = await sendMessage(c.env, {
    accountId: b.account_id,
    from: b.from,
    to: parseAddrs(b.to),
    cc: parseAddrs(b.cc),
    bcc: parseAddrs(b.bcc),
    subject: b.subject ?? "",
    text: b.text,
    html: b.html,
    attachments,
    replyToMessageId: b.reply_to_message_id || undefined,
  });
  return c.json({ ok: true, ...res });
});


// ---------- 品牌（公开，登录页也需要） ----------
app.get("/public/branding", async (c) => {
  const s = await getSettings(c.env);
  return c.json({ name: s.system_name, logo: s.logo_type ? `/api/public/logo?v=${s.logo_version}` : null });
});

app.get("/public/logo", async (c) => {
  const s = await getSettings(c.env);
  const obj = s.logo_type ? await c.env.MAIL_BUCKET.get(LOGO_KEY) : null;
  if (!obj) return c.body(null, 404);
  return new Response(obj.body, {
    headers: {
      "content-type": s.logo_type,
      "cache-control": "public, max-age=86400",
      // SVG 可能含脚本：禁止执行
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      "x-content-type-options": "nosniff",
    },
  });
});

// ---------- 系统设置 ----------
function publicSettings(s: Settings, origin: string) {
  return {
    system_name: s.system_name,
    logo: s.logo_type ? `/api/public/logo?v=${s.logo_version}` : null,
    ai: {
      provider: s.ai_provider,
      base_url: s.ai_base_url,
      model: s.ai_model,
      language: s.ai_language,
      has_key: !!s.ai_key_enc,
    },
    mcp: {
      enabled: s.mcp_enabled === "1",
      allow_send: s.mcp_allow_send === "1",
      has_token: !!s.mcp_token_hash,
      endpoint: `${origin}/mcp`,
    },
  };
}

app.get("/settings", async (c) => c.json(publicSettings(await getSettings(c.env), new URL(c.req.url).origin)));

app.put("/settings", async (c) => {
  const b = await c.req.json<{
    system_name?: string;
    ai?: { provider?: Settings["ai_provider"]; base_url?: string; model?: string; language?: string; api_key?: string };
    mcp?: { enabled?: boolean; allow_send?: boolean };
  }>();
  const patch: Partial<Settings> = {};
  if (b.system_name !== undefined) {
    const name = b.system_name.trim();
    if (!name || name.length > 40) throw new SendError("系统名称需为 1~40 个字符");
    patch.system_name = name;
  }
  if (b.ai) {
    if (b.ai.provider !== undefined) {
      if (!["", "openai", "anthropic"].includes(b.ai.provider)) throw new SendError("不支持的模型服务商");
      patch.ai_provider = b.ai.provider;
    }
    if (b.ai.base_url !== undefined) {
      const u = b.ai.base_url.trim();
      if (u && !/^https?:\/\//.test(u)) throw new SendError("API 地址需以 http(s):// 开头");
      patch.ai_base_url = u;
    }
    if (b.ai.model !== undefined) patch.ai_model = b.ai.model.trim();
    if (b.ai.language !== undefined) patch.ai_language = b.ai.language.trim() || "简体中文";
    if (b.ai.api_key) patch.ai_key_enc = await encryptSecret(c.env.APP_SECRET, b.ai.api_key.trim());
  }
  if (b.mcp) {
    if (b.mcp.enabled !== undefined) patch.mcp_enabled = b.mcp.enabled ? "1" : "";
    if (b.mcp.allow_send !== undefined) patch.mcp_allow_send = b.mcp.allow_send ? "1" : "";
  }
  await setSettings(c.env, patch);
  return c.json(publicSettings(await getSettings(c.env), new URL(c.req.url).origin));
});

const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml", "image/x-icon"];

app.put("/settings/logo", async (c) => {
  const type = (c.req.header("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!LOGO_TYPES.includes(type)) throw new SendError("仅支持 PNG / JPG / WebP / GIF / SVG / ICO");
  const buf = await c.req.arrayBuffer();
  if (!buf.byteLength || buf.byteLength > 512 * 1024) throw new SendError("Logo 大小需在 512KB 以内");
  await c.env.MAIL_BUCKET.put(LOGO_KEY, buf, { httpMetadata: { contentType: type } });
  await setSettings(c.env, { logo_type: type, logo_version: String(Date.now()) });
  return c.json(publicSettings(await getSettings(c.env), new URL(c.req.url).origin));
});

app.delete("/settings/logo", async (c) => {
  await c.env.MAIL_BUCKET.delete(LOGO_KEY);
  await setSettings(c.env, { logo_type: "", logo_version: String(Date.now()) });
  return c.json(publicSettings(await getSettings(c.env), new URL(c.req.url).origin));
});

/** 生成新的 MCP 令牌（只返回一次，服务端仅存哈希） */
app.post("/settings/mcp-token", async (c) => {
  const token = "cfm_" + b64url(crypto.getRandomValues(new Uint8Array(32)));
  await setSettings(c.env, { mcp_token_hash: await sha256Hex(token) });
  return c.json({ token });
});

// ---------- AI ----------
async function requireAi(env: Env) {
  const cfg = await getAiConfig(env);
  if (!cfg) throw new SendError("尚未在系统设置中配置大模型");
  return cfg;
}

async function cachedAi(env: Env, id: string) {
  const { results } = await env.DB.prepare("SELECT kind, value FROM ai_cache WHERE message_id = ?").bind(id).all<{ kind: string; value: string }>();
  const s = await getSettings(env);
  const summary = results.find((r) => r.kind === `summary:${s.ai_language}`)?.value;
  const tr = results.find((r) => r.kind === `translation:${s.ai_language}`)?.value;
  return { summary: summary ?? null, translation: tr ? (JSON.parse(tr) as { subject: string; body: string }) : null };
}

async function putCache(env: Env, id: string, kind: string, value: string) {
  await env.DB.prepare(
    "INSERT INTO ai_cache (message_id, kind, value) VALUES (?, ?, ?) ON CONFLICT(message_id, kind) DO UPDATE SET value = excluded.value, created_at = datetime('now')",
  ).bind(id, kind, value).run();
}

app.post("/ai/test", async (c) => {
  const cfg = await requireAi(c.env);
  const out = await chat(cfg, "Reply with exactly: OK", "ping");
  return c.json({ ok: true, reply: out.slice(0, 100), model: cfg.model });
});

app.post("/ai/summary", async (c) => {
  const { message_id, refresh } = await c.req.json<{ message_id: string; refresh?: boolean }>();
  const m = await getMessage(c.env, message_id);
  if (!m) return c.json({ error: "not found" }, 404);
  const cfg = await requireAi(c.env);
  const kind = `summary:${cfg.language}`;
  if (!refresh) {
    const hit = await c.env.DB.prepare("SELECT value FROM ai_cache WHERE message_id = ? AND kind = ?").bind(m.id, kind).first<{ value: string }>();
    if (hit) return c.json({ summary: hit.value, cached: true });
  }
  const summary = await summarize(cfg, m);
  await putCache(c.env, m.id, kind, summary);
  return c.json({ summary });
});

app.post("/ai/translate", async (c) => {
  const { message_id, refresh } = await c.req.json<{ message_id: string; refresh?: boolean }>();
  const m = await getMessage(c.env, message_id);
  if (!m) return c.json({ error: "not found" }, 404);
  const cfg = await requireAi(c.env);
  const kind = `translation:${cfg.language}`;
  if (!refresh) {
    const hit = await c.env.DB.prepare("SELECT value FROM ai_cache WHERE message_id = ? AND kind = ?").bind(m.id, kind).first<{ value: string }>();
    if (hit) return c.json({ ...JSON.parse(hit.value), language: cfg.language, cached: true });
  }
  const t = await translate(cfg, m);
  await putCache(c.env, m.id, kind, JSON.stringify(t));
  return c.json({ ...t, language: cfg.language });
});

/** 生成回复：mode=generate 按要点生成；mode=convert 把用户草稿改写为原邮件语言 */
app.post("/ai/reply", async (c) => {
  const b = await c.req.json<{ message_id: string; mode: "generate" | "convert"; input?: string }>();
  const m = await getMessage(c.env, b.message_id);
  if (!m) return c.json({ error: "not found" }, 404);
  if (b.mode === "convert" && !b.input?.trim()) throw new SendError("请先写下回复内容");
  const cfg = await requireAi(c.env);
  const acc = await getAccount(c.env, m.account_id);
  const text = await writeReply(cfg, m, {
    senderName: acc?.display_name || acc?.name || "me",
    instructions: b.mode === "generate" ? b.input : undefined,
    draft: b.mode === "convert" ? b.input : undefined,
  });
  return c.json({ text });
});

/** 撰写邮件：mode=write 按要点写（可生成主题）；mode=polish 润色草稿 */
app.post("/ai/compose", async (c) => {
  const b = await c.req.json<{
    mode: "write" | "polish";
    account_id?: string;
    input?: string;
    to?: string;
    subject?: string;
    language?: string;
    message_id?: string;
    forwarding?: boolean;
  }>();
  if (b.mode === "polish" && !b.input?.trim()) throw new SendError("请先写下邮件内容");
  if (b.mode === "write" && !b.input?.trim() && !b.message_id) throw new SendError("请写下邮件要点");
  const cfg = await requireAi(c.env);
  const acc = b.account_id ? await getAccount(c.env, b.account_id) : null;
  const context = b.message_id ? await getMessage(c.env, b.message_id) : null;
  const r = await composeEmail(cfg, {
    mode: b.mode === "polish" ? "polish" : "write",
    senderName: acc?.display_name || acc?.name || "me",
    input: b.input ?? "",
    to: b.to,
    subject: b.subject,
    language: b.language,
    context: context ?? undefined,
    forwarding: !!b.forwarding,
  });
  return c.json(r);
});

/** AI 助手对话：切换账户、检索邮件、起草邮件（发送需用户在界面确认） */
app.post("/ai/chat", async (c) => {
  const b = await c.req.json<{ messages?: ChatTurn[]; account_id?: string }>();
  if (!Array.isArray(b.messages)) throw new SendError("缺少对话内容");
  const s = await getSettings(c.env);
  const cfg = await requireAi(c.env);
  return c.json(await runAssistant(c.env, cfg, { systemName: s.system_name, turns: b.messages, accountId: b.account_id ?? "" }));
});

// ---------- Worker 入口 ----------
export default {
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname === "/mcp") return handleMcp(request, env);
    return app.fetch(request, env, ctx);
  },

  /** Cloudflare Email Routing 收信 */
  async email(message, env) {
    const acc = await findAccountForAddress(env, message.to);
    if (!acc) {
      message.setReject("Unknown recipient");
      return;
    }
    const raw = new Uint8Array(await new Response(message.raw).arrayBuffer());
    await ingestRaw(env, acc, raw, { source: "cloudflare", deliveredTo: message.to });
    if (acc.forward_to) {
      await message.forward(acc.forward_to).catch((e) => console.error("forward failed", e));
    }
  },

  /** 定时拉取 IMAP */
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(syncAll(env));
  },
} satisfies ExportedHandler<Env>;
