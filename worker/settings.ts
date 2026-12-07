import { decryptSecret } from "./crypto";

export interface Settings {
  system_name: string;
  logo_type: string; // 为空表示未上传
  logo_version: string;
  ai_provider: "" | "openai" | "anthropic";
  ai_base_url: string;
  ai_model: string;
  ai_key_enc: string;
  ai_language: string;
  mcp_enabled: string; // "1" | ""
  mcp_allow_send: string; // "1" | ""
  mcp_token_hash: string;
}

const DEFAULTS: Settings = {
  system_name: "CF Mail",
  logo_type: "",
  logo_version: "0",
  ai_provider: "",
  ai_base_url: "",
  ai_model: "",
  ai_key_enc: "",
  ai_language: "简体中文",
  mcp_enabled: "",
  mcp_allow_send: "",
  mcp_token_hash: "",
};

export const LOGO_KEY = "branding/logo";

export async function getSettings(env: Env): Promise<Settings> {
  const { results } = await env.DB.prepare("SELECT key, value FROM settings").all<{ key: string; value: string }>();
  const s = { ...DEFAULTS };
  for (const r of results) if (r.key in s) (s as Record<string, string>)[r.key] = r.value;
  return s;
}

export async function setSettings(env: Env, patch: Partial<Settings>): Promise<void> {
  const entries = Object.entries(patch).filter(([k, v]) => k in DEFAULTS && v !== undefined);
  if (!entries.length) return;
  await env.DB.batch(
    entries.map(([k, v]) =>
      env.DB.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(k, String(v)),
    ),
  );
}

export interface AiConfig {
  provider: "openai" | "anthropic";
  baseUrl: string;
  apiKey: string;
  model: string;
  language: string;
}

export async function getAiConfig(env: Env, s?: Settings): Promise<AiConfig | null> {
  s ??= await getSettings(env);
  if (!s.ai_provider) return null;
  return {
    provider: s.ai_provider,
    baseUrl: s.ai_base_url,
    apiKey: await decryptSecret(env.APP_SECRET, s.ai_key_enc || null),
    model: s.ai_model || (s.ai_provider === "anthropic" ? "claude-opus-5-5" : ""),
    language: s.ai_language || DEFAULTS.ai_language,
  };
}

export async function sha256Hex(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
}
