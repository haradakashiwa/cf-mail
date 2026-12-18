export type Folder = "inbox" | "unread" | "starred" | "sent" | "trash";

export interface Addr {
  email: string;
  name?: string;
}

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
  imap_enabled: number;
  imap_host: string | null;
  imap_port: number | null;
  imap_user: string | null;
  imap_last_sync: string | null;
  imap_last_error: string | null;
  forward_to: string | null;
  signature: string;
  has_smtp_pass: boolean;
  has_imap_pass: boolean;
}

export interface MessageSummary {
  id: string;
  account_id: string;
  folder: string;
  thread_id: string;
  from_addr: string;
  from_name: string;
  to: Addr[];
  subject: string;
  snippet: string;
  seen: number;
  starred: number;
  date: string;
  has_attachments: number;
  source: "cloudflare" | "imap" | "local";
}

export interface AttachmentMeta {
  filename: string;
  type: string;
  size: number;
  contentId?: string;
  inline?: boolean;
}

export interface ThreadItem {
  id: string;
  folder: string;
  from_addr: string;
  from_name: string;
  subject: string;
  snippet: string;
  date: string;
}

export interface MessageDetail extends Omit<MessageSummary, "has_attachments" | "source"> {
  cc: Addr[];
  reply_to: string | null;
  delivered_to: string | null;
  message_id: string | null;
  source: "cloudflare" | "imap" | "local";
  body_text: string | null;
  body_html: string | null;
  attachments: AttachmentMeta[];
  account: { id: string; name: string; email: string; send_method: "cloudflare" | "smtp" } | null;
  /** 回复时服务端将使用的发件地址 */
  reply_from: string | null;
  thread: ThreadItem[];
  ai: { summary: string | null; translation: Translation | null };
}

export interface Translation {
  subject: string;
  body: string;
}

export interface SystemSettings {
  system_name: string;
  logo: string | null;
  ai: { provider: "" | "openai" | "anthropic"; base_url: string; model: string; language: string; has_key: boolean };
  mcp: { enabled: boolean; allow_send: boolean; has_token: boolean; endpoint: string };
}

export interface ChatRef {
  id: string;
  account_id: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
}

export interface ChatDraft {
  account_id: string;
  from: string;
  to: string;
  cc: string;
  subject: string;
  body: string;
  reply_to_message_id?: string;
  quote?: string;
}

export interface ChatResult {
  reply: string;
  account_id: string;
  refs: ChatRef[];
  drafts: ChatDraft[];
}

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

let unauthorizedHandler: () => void = () => {};
export const onUnauthorized = (fn: () => void) => {
  unauthorizedHandler = fn;
};

export async function api<T = { ok: true }>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch("/api" + path, {
    method: opts.method ?? (opts.body ? "POST" : "GET"),
    headers: opts.body ? { "content-type": "application/json" } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== "/login") unauthorizedHandler();
  if (!res.ok) throw new ApiError(data.error || `HTTP ${res.status}`, res.status);
  return data as T;
}

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
