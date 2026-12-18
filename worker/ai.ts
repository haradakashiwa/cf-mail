import Anthropic from "@anthropic-ai/sdk";
import type { AiConfig } from "./settings";
import type { MessageRow } from "./store";
import { htmlToText } from "./util";

export class AiError extends Error {}

const MAX_INPUT_CHARS = 40_000;

// 这些模型支持 output_config.effort
const EFFORT_MODELS = /^claude-(fable|mythos|opus-5|opus-4-[678]|sonnet-5|sonnet-4-6|haiku-5)/;
// 这些模型支持服务端拒答回退（fallbacks: "default"）
const FALLBACK_MODELS = /^claude-(fable-5-[12]|opus-5|sonnet-5-5)/;

type Effort = "low" | "medium";

/** 按模型附加 effort 与拒答回退参数 */
export function modelExtras(model: string, effort: Effort) {
  return {
    ...(EFFORT_MODELS.test(model) ? { output_config: { effort } } : {}),
    // 拒答时由服务端自动换模型重试
    ...(FALLBACK_MODELS.test(model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
  };
}

/** 单次对话调用，返回纯文本 */
export async function chat(cfg: AiConfig, system: string, user: string, effort: Effort = "low"): Promise<string> {
  if (!cfg.model) throw new AiError("未配置模型名称");
  if (cfg.provider === "anthropic") return anthropicChat(cfg, system, user, effort);
  return openaiChat(cfg, system, user);
}

async function anthropicChat(cfg: AiConfig, system: string, user: string, effort: Effort): Promise<string> {
  if (!cfg.apiKey) throw new AiError("未配置 API Key");
  const client = new Anthropic({ apiKey: cfg.apiKey, baseURL: cfg.baseUrl || undefined, maxRetries: 2 });
  try {
    const res = await client.beta.messages.create({
      model: cfg.model,
      max_tokens: 16000,
      system,
      messages: [{ role: "user", content: user }],
      ...modelExtras(cfg.model, effort),
    });
    if (res.stop_reason === "refusal") throw new AiError("模型拒绝了该请求");
    const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("").trim();
    if (!text) throw new AiError("模型没有返回内容");
    return text;
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new AiError("API Key 无效");
    if (e instanceof Anthropic.NotFoundError) throw new AiError(`模型不存在：${cfg.model}`);
    if (e instanceof Anthropic.RateLimitError) throw new AiError("触发频率限制，请稍后再试");
    if (e instanceof Anthropic.APIError) throw new AiError(`Anthropic API 错误 ${e.status ?? ""}：${e.message}`);
    throw e;
  }
}

/** OpenAI 兼容接口（OpenAI / DeepSeek / 通义 / Workers AI 等） */
async function openaiChat(cfg: AiConfig, system: string, user: string): Promise<string> {
  if (!cfg.baseUrl) throw new AiError("未配置 API 地址");
  const res = await fetch(cfg.baseUrl.replace(/\/+$/, "") + "/chat/completions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(cfg.apiKey ? { authorization: `Bearer ${cfg.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: cfg.model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  const data = (await res.json().catch(() => null)) as {
    choices?: { message?: { content?: string } }[];
    error?: { message?: string } | string;
  } | null;
  if (!res.ok) {
    const msg = typeof data?.error === "string" ? data.error : data?.error?.message;
    throw new AiError(`模型接口错误 ${res.status}：${msg ?? res.statusText}`);
  }
  const text = data?.choices?.[0]?.message?.content?.trim();
  if (!text) throw new AiError("模型没有返回内容");
  return text;
}

// ---------- 提示词 ----------

function emailBody(m: MessageRow): string {
  const text = m.body_text?.trim() || (m.body_html ? htmlToText(m.body_html) : "");
  return text.length > MAX_INPUT_CHARS ? text.slice(0, MAX_INPUT_CHARS) + "\n[……正文过长，已截断]" : text;
}

function emailBlock(m: MessageRow): string {
  const from = m.from_name ? `${m.from_name} <${m.from_addr}>` : m.from_addr;
  return `<email>\nFrom: ${from}\nDate: ${m.date}\nSubject: ${m.subject}\n\n${emailBody(m)}\n</email>`;
}

export function summarize(cfg: AiConfig, m: MessageRow): Promise<string> {
  return chat(
    cfg,
    `你是邮件助理。请用${cfg.language}为用户总结邮件，不论邮件原文是什么语言。` +
      `格式：第一行用一句话概括；然后用"- "列出 2~5 个要点；如果邮件要求收件人做什么或有截止时间，最后加一行"待办："并列出。` +
      `只输出总结本身，不要客套话，不要使用 Markdown 标题或加粗。`,
    emailBlock(m),
  );
}

/** 翻译为系统语言，返回 { subject, body } */
export async function translate(cfg: AiConfig, m: MessageRow): Promise<{ subject: string; body: string }> {
  const out = await chat(
    cfg,
    `你是专业译者。把用户给出的邮件主题和正文翻译成${cfg.language}。` +
      `保留原有段落、换行、列表、人名、数字、链接和代码，不要增删内容，不要解释。` +
      `输出格式严格为：第一行是翻译后的主题，第二行留空，之后是翻译后的正文。`,
    `主题：${m.subject}\n\n${emailBody(m)}`,
  );
  const [first, ...rest] = out.split("\n");
  return { subject: first.replace(/^(主题|Subject)\s*[:：]\s*/i, "").trim(), body: rest.join("\n").trim() };
}

/**
 * 生成回复正文，语言与原邮件一致。
 * - instructions：用户给的要点（可为系统语言，例如中文）
 * - draft：用户已写的草稿（可为系统语言），存在时改写为原邮件语言的正式回复
 */
export function writeReply(
  cfg: AiConfig,
  m: MessageRow,
  opts: { senderName: string; instructions?: string; draft?: string },
): Promise<string> {
  const system =
    `你代表 ${opts.senderName} 撰写邮件回复。` +
    `回复必须使用原邮件（<email> 中的内容）所使用的语言，即使用户的要点或草稿是用${cfg.language}写的。` +
    `语气自然、礼貌、简洁，符合该语言的商务邮件习惯。` +
    `只输出回复正文：不要主题行，不要引用原文，不要签名档，不要任何解释或前言。`;
  let user = emailBlock(m);
  if (opts.draft?.trim()) {
    user +=
      `\n\n<draft>\n${opts.draft.trim()}\n</draft>\n\n` +
      `请把 <draft> 中用户写的回复改写成原邮件语言的回复：忠实保留用户的意思，不要添加用户没说的承诺或事实。`;
  } else {
    user += opts.instructions?.trim()
      ? `\n\n回复要点：\n${opts.instructions.trim()}`
      : `\n\n请根据邮件内容写一封得体的回复。如果需要用户决定的信息（日期、价格等），用 [待填写] 占位。`;
  }
  return chat(cfg, system, user, "medium");
}

/**
 * 撰写新邮件 / 转发说明，或润色已有草稿。
 * - write：按要点写邮件；subject 为空时一并生成主题
 * - polish：润色草稿，保持草稿原语言和原意
 * - context：转发时的原邮件，作为背景
 */
export async function composeEmail(
  cfg: AiConfig,
  opts: {
    mode: "write" | "polish";
    senderName: string;
    input: string;
    to?: string;
    subject?: string;
    language?: string;
    context?: MessageRow;
    forwarding?: boolean;
  },
): Promise<{ subject: string; body: string }> {
  const wantSubject = opts.mode === "write" && !opts.subject?.trim();
  const lang = opts.language?.trim() || cfg.language;
  let system = `你代表 ${opts.senderName} 撰写邮件。语气自然、礼貌、简洁，符合该语言的商务邮件习惯。不要签名档，不要任何解释或前言。`;
  if (opts.mode === "polish") {
    system +=
      `用户会给出一份草稿（<draft>）。请润色它：修正错别字和语病，让表达更清晰得体，` +
      `保持草稿原来的语言、意思和大致长度，不要添加用户没说的承诺或事实。只输出润色后的正文。`;
  } else {
    system +=
      `使用${lang}书写。如果需要用户决定的信息（日期、价格、名字等），用 [待填写] 占位，不要编造。` +
      (wantSubject
        ? `输出格式严格为：第一行是邮件主题（不要加"主题："前缀），第二行留空，之后是正文。`
        : `只输出正文，不要主题行。`);
  }

  let user = "";
  if (opts.context) {
    user +=
      (opts.forwarding ? `用户要把下面这封邮件转发出去，请写转发时附在上方的说明：\n` : `背景邮件：\n`) +
      emailBlock(opts.context) + "\n\n";
  }
  if (opts.to?.trim()) user += `收件人：${opts.to.trim()}\n`;
  if (opts.subject?.trim()) user += `主题：${opts.subject.trim()}\n`;
  if (opts.mode === "polish") {
    user += `\n<draft>\n${opts.input.trim()}\n</draft>`;
  } else {
    user += opts.input.trim()
      ? `\n邮件要点：\n${opts.input.trim()}`
      : `\n${opts.forwarding ? "请写一段简短的转发说明。" : "请根据以上信息写一封得体的邮件。"}`;
  }

  const out = await chat(cfg, system, user.trim(), "medium");
  if (!wantSubject) return { subject: "", body: out };
  const [first, ...rest] = out.split("\n");
  return { subject: first.replace(/^(主题|Subject)\s*[:：]\s*/i, "").trim(), body: rest.join("\n").trim() };
}
