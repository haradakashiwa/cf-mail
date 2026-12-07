/**
 * MCP 服务（Streamable HTTP，无状态，纯 JSON 响应）
 * 端点：POST /mcp，认证：Authorization: Bearer <令牌>
 */
import { sendMessage, replyRecipients } from "./send";
import { getSettings, sha256Hex, type Settings } from "./settings";
import { getAccount, getMessage, listMessages, type Account } from "./store";
import { htmlToText } from "./util";
import { addressParser } from "postal-mime";
import type { Addr } from "./mime";

interface RpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

const SUPPORTED_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

interface Tool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: Record<string, unknown>;
  send?: boolean; // 需要“允许发信”
  run: (env: Env, args: Record<string, unknown>) => Promise<unknown>;
}

const str = (v: unknown) => (typeof v === "string" ? v : undefined);

function parseAddrs(v: unknown): Addr[] {
  const s = Array.isArray(v) ? v.join(", ") : str(v);
  if (!s?.trim()) return [];
  return addressParser(s, { flatten: true })
    .filter((a) => a.address)
    .map((a) => ({ email: a.address!.toLowerCase(), name: a.name || undefined }));
}

const pubAccount = (a: Account) => ({
  id: a.id,
  name: a.name,
  email: a.email,
  catch_all: !!a.catch_all,
  send_method: a.send_method,
  receive: ["cloudflare", ...(a.imap_enabled ? ["imap"] : [])],
});

const TOOLS: Tool[] = [
  {
    name: "list_accounts",
    description: "List all mailboxes (mail sources) configured in the system.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    async run(env) {
      const { results } = await env.DB.prepare("SELECT * FROM accounts ORDER BY created_at").all<Account>();
      return results.map(pubAccount);
    },
  },
  {
    name: "search_messages",
    description:
      "List or search messages, newest first. Returns summaries (id, from, subject, snippet, date, flags). Use get_message for the full body.",
    inputSchema: {
      type: "object",
      properties: {
        folder: { type: "string", enum: ["inbox", "unread", "starred", "sent", "trash"], description: "Default: inbox" },
        account_id: { type: "string", description: "Only this account (see list_accounts)" },
        query: { type: "string", description: "Keyword matched against subject, sender, recipients and snippet" },
        limit: { type: "integer", minimum: 1, maximum: 50, description: "Default 20" },
        cursor: { type: "string", description: "next_cursor from a previous call" },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async run(env, a) {
      const r = await listMessages(env, {
        folder: str(a.folder), account: str(a.account_id), q: str(a.query), cursor: str(a.cursor),
        limit: Math.min(Number(a.limit) || 20, 50),
      });
      return {
        messages: r.items.map((m) => ({
          id: m.id, account_id: m.account_id, folder: m.folder, thread_id: m.thread_id,
          from: m.from_name ? `${m.from_name} <${m.from_addr}>` : m.from_addr,
          to: m.to.map((t) => t.email), subject: m.subject, snippet: m.snippet, date: m.date,
          unread: !m.seen, starred: !!m.starred, has_attachments: !!m.has_attachments,
        })),
        next_cursor: r.nextCursor,
      };
    },
  },
  {
    name: "get_message",
    description: "Get the full content of a message (headers, plain-text body, attachment list) and its thread.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        mark_read: { type: "boolean", description: "Mark as read. Default false" },
      },
      required: ["id"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false },
    async run(env, a) {
      const m = await getMessage(env, String(a.id));
      if (!m) throw new Error("message not found");
      if (a.mark_read) await env.DB.prepare("UPDATE messages SET seen = 1 WHERE id = ?").bind(m.id).run();
      const { results: thread } = await env.DB.prepare(
        "SELECT id, folder, from_addr, subject, date FROM messages WHERE thread_id = ? AND folder != 'trash' ORDER BY date",
      ).bind(m.thread_id).all();
      return {
        id: m.id, account_id: m.account_id, folder: m.folder, date: m.date,
        from: m.from_name ? `${m.from_name} <${m.from_addr}>` : m.from_addr,
        reply_to: m.reply_to, delivered_to: m.delivered_to,
        to: JSON.parse(m.to_json), cc: JSON.parse(m.cc_json), subject: m.subject,
        body: m.body_text?.trim() || (m.body_html ? htmlToText(m.body_html) : ""),
        attachments: JSON.parse(m.attachments_json).map((x: { filename: string; type: string; size: number }) => ({
          filename: x.filename, type: x.type, size: x.size,
        })),
        unread: !m.seen, starred: !!m.starred, thread,
      };
    },
  },
  {
    name: "update_message",
    description: "Mark a message read/unread, star/unstar it, or move it to another folder (moving to trash deletes it softly).",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        read: { type: "boolean" },
        starred: { type: "boolean" },
        folder: { type: "string", enum: ["inbox", "sent", "trash"] },
      },
      required: ["id"],
      additionalProperties: false,
    },
    annotations: { destructiveHint: false, idempotentHint: true },
    async run(env, a) {
      const sets: string[] = [];
      const vals: unknown[] = [];
      if (typeof a.read === "boolean") sets.push("seen = ?"), vals.push(a.read ? 1 : 0);
      if (typeof a.starred === "boolean") sets.push("starred = ?"), vals.push(a.starred ? 1 : 0);
      if (a.folder) sets.push("folder = ?"), vals.push(a.folder);
      if (!sets.length) return { ok: true };
      const r = await env.DB.prepare(`UPDATE messages SET ${sets.join(", ")} WHERE id = ?`).bind(...vals, String(a.id)).run();
      if (!r.meta.changes) throw new Error("message not found");
      return { ok: true };
    },
  },
  {
    name: "send_email",
    description:
      "Send a new email from one of the configured accounts. The sender address is the account's address (or, for catch-all accounts, any alias on the same domain given in `from`).",
    inputSchema: {
      type: "object",
      properties: {
        account_id: { type: "string" },
        from: { type: "string", description: "Optional alias for catch-all accounts" },
        to: { type: "array", items: { type: "string" }, description: 'Addresses, e.g. "a@x.com" or "Name <a@x.com>"' },
        cc: { type: "array", items: { type: "string" } },
        bcc: { type: "array", items: { type: "string" } },
        subject: { type: "string" },
        body: { type: "string", description: "Plain-text body" },
      },
      required: ["account_id", "to", "subject", "body"],
      additionalProperties: false,
    },
    annotations: { destructiveHint: false, openWorldHint: true },
    send: true,
    async run(env, a) {
      const r = await sendMessage(env, {
        accountId: String(a.account_id), from: str(a.from),
        to: parseAddrs(a.to), cc: parseAddrs(a.cc), bcc: parseAddrs(a.bcc),
        subject: String(a.subject ?? ""), text: String(a.body ?? ""), attachments: [],
      });
      return { ok: true, message_id: r.id };
    },
  },
  {
    name: "reply_to_message",
    description:
      "Reply to a message. The reply is always sent from the same mailbox/address that received the original, with proper threading headers. Write the body in the language of the original email.",
    inputSchema: {
      type: "object",
      properties: {
        message_id: { type: "string" },
        body: { type: "string", description: "Plain-text reply body (the original is quoted automatically)" },
        reply_all: { type: "boolean", description: "Default false" },
      },
      required: ["message_id", "body"],
      additionalProperties: false,
    },
    annotations: { destructiveHint: false, openWorldHint: true },
    send: true,
    async run(env, a) {
      const orig = await getMessage(env, String(a.message_id));
      if (!orig) throw new Error("message not found");
      const acc = await getAccount(env, orig.account_id);
      if (!acc) throw new Error("account not found");
      const { to, cc } = replyRecipients(acc, orig, !!a.reply_all);
      const origText = orig.body_text?.trim() || (orig.body_html ? htmlToText(orig.body_html) : "");
      const quote = `\n\nOn ${orig.date}, ${orig.from_addr} wrote:\n` + origText.split("\n").map((l) => "> " + l).join("\n");
      const subject = /^re\s*:/i.test(orig.subject) ? orig.subject : `Re: ${orig.subject}`;
      const r = await sendMessage(env, {
        replyToMessageId: orig.id, to, cc, bcc: [], subject,
        text: String(a.body ?? "") + quote, attachments: [],
      });
      return { ok: true, message_id: r.id, to: to.map((x) => x.email), cc: cc.map((x) => x.email) };
    },
  },
];

const rpcResult = (id: RpcRequest["id"], result: unknown) => ({ jsonrpc: "2.0", id, result });
const rpcError = (id: RpcRequest["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

async function handle(env: Env, s: Settings, req: RpcRequest) {
  const tools = TOOLS.filter((t) => !t.send || s.mcp_allow_send === "1");
  switch (req.method) {
    case "initialize": {
      const asked = str(req.params?.protocolVersion);
      return rpcResult(req.id, {
        protocolVersion: asked && SUPPORTED_VERSIONS.includes(asked) ? asked : SUPPORTED_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: s.system_name || "cf-mail", version: "0.1.0" },
        instructions:
          `Mailbox manager "${s.system_name}". Use list_accounts and search_messages to browse, get_message to read. ` +
          (s.mcp_allow_send === "1"
            ? "reply_to_message always replies from the mailbox that received the original."
            : "Sending is disabled for this MCP connection."),
      });
    }
    case "ping":
      return rpcResult(req.id, {});
    case "tools/list":
      return rpcResult(req.id, {
        tools: tools.map(({ name, description, inputSchema, annotations }) => ({ name, description, inputSchema, annotations })),
      });
    case "tools/call": {
      const name = str(req.params?.name);
      const tool = tools.find((t) => t.name === name);
      if (!tool) return rpcError(req.id, -32602, `Unknown tool: ${name}`);
      try {
        const out = await tool.run(env, (req.params?.arguments as Record<string, unknown>) ?? {});
        return rpcResult(req.id, { content: [{ type: "text", text: JSON.stringify(out, null, 2) }], structuredContent: out });
      } catch (e) {
        return rpcResult(req.id, { content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }], isError: true });
      }
    }
    default:
      return rpcError(req.id, -32601, `Method not found: ${req.method}`);
  }
}

export async function handleMcp(request: Request, env: Env): Promise<Response> {
  const s = await getSettings(env);
  if (s.mcp_enabled !== "1" || !s.mcp_token_hash) return new Response("MCP is disabled", { status: 404 });

  const auth = request.headers.get("authorization") ?? "";
  const token = auth.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!token || (await sha256Hex(token)) !== s.mcp_token_hash) {
    return Response.json(rpcError(null, -32001, "Unauthorized"), {
      status: 401,
      headers: { "www-authenticate": 'Bearer realm="mcp"' },
    });
  }
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(rpcError(null, -32700, "Parse error"), { status: 400 });
  }
  const batch = Array.isArray(body);
  const reqs = (batch ? body : [body]) as RpcRequest[];
  const out = [];
  for (const r of reqs) {
    if (!r || typeof r.method !== "string") {
      out.push(rpcError(null, -32600, "Invalid Request"));
      continue;
    }
    if (r.id === undefined) continue; // 通知：无需响应
    out.push(await handle(env, s, r));
  }
  if (!out.length) return new Response(null, { status: 202 });
  return Response.json(batch ? out : out[0]);
}
