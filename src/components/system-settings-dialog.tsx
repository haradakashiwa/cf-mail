import { useEffect, useRef, useState } from "react";
import { Bot, Check, Copy, ImageUp, KeyRound, Palette, Plug, RefreshCw, Trash2, Zap } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Field, FieldContent, FieldDescription, FieldGroup, FieldLabel, FieldSeparator, FieldSet, FieldLegend,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BrandMark } from "@/components/brand-mark";
import { Confirm } from "@/components/confirm-button";
import { api, errMsg, type SystemSettings } from "@/lib/api";
import { useBranding } from "@/lib/branding";
import { LANGUAGES } from "@/lib/lang";

export function SystemSettingsDialog({ open, onOpenChange, onChanged }: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onChanged: (s: SystemSettings) => void;
}) {
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const { reload: reloadBranding } = useBranding();

  useEffect(() => {
    if (!open) return;
    api<SystemSettings>("/settings").then(setSettings).catch((e) => toast.error(errMsg(e)));
  }, [open]);

  function updated(s: SystemSettings) {
    setSettings(s);
    onChanged(s);
    reloadBranding();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92svh] flex-col sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>系统设置</DialogTitle>
          <DialogDescription>品牌外观、管理员密码、大模型与 MCP 接入</DialogDescription>
        </DialogHeader>
        {!settings ? (
          <div className="flex justify-center py-16"><Spinner className="size-6" /></div>
        ) : (
          <Tabs defaultValue="general" className="min-h-0 flex-1">
            <TabsList className="w-full">
              <TabsTrigger value="general"><Palette />常规</TabsTrigger>
              <TabsTrigger value="ai"><Bot />大模型</TabsTrigger>
              <TabsTrigger value="mcp"><Plug />MCP</TabsTrigger>
            </TabsList>
            <div className="min-h-0 overflow-y-auto pt-4 pr-1">
              <TabsContent value="general"><GeneralTab settings={settings} onSaved={updated} /></TabsContent>
              <TabsContent value="ai"><AiTab settings={settings} onSaved={updated} /></TabsContent>
              <TabsContent value="mcp"><McpTab settings={settings} onSaved={updated} /></TabsContent>
            </div>
          </Tabs>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------- 常规 ----------
function GeneralTab({ settings, onSaved }: { settings: SystemSettings; onSaved: (s: SystemSettings) => void }) {
  const [name, setName] = useState(settings.system_name);
  const [busy, setBusy] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  async function saveName(e: React.FormEvent) {
    e.preventDefault();
    setBusy("name");
    try {
      onSaved(await api<SystemSettings>("/settings", { method: "PUT", body: { system_name: name } }));
      toast.success("已保存");
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy("");
    }
  }

  async function upload(file: File) {
    if (file.size > 512 * 1024) return toast.error("Logo 大小需在 512KB 以内");
    setBusy("logo");
    try {
      const res = await fetch("/api/settings/logo", { method: "PUT", headers: { "content-type": file.type }, body: file });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      onSaved(data);
      toast.success("Logo 已更新");
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy("");
    }
  }

  async function removeLogo() {
    try {
      onSaved(await api<SystemSettings>("/settings/logo", { method: "DELETE" }));
      toast.success("已恢复默认 Logo");
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  return (
    <FieldGroup>
      <form onSubmit={saveName}>
        <Field>
          <FieldLabel htmlFor="sys-name">系统名称</FieldLabel>
          <div className="flex gap-2">
            <Input id="sys-name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} required />
            <Button type="submit" disabled={busy === "name" || name.trim() === settings.system_name}>
              {busy === "name" && <Spinner />}保存
            </Button>
          </div>
          <FieldDescription>显示在登录页、侧栏、浏览器标签页标题，以及 MCP 服务名称中</FieldDescription>
        </Field>
      </form>
      <FieldSeparator />
      <Field>
        <FieldLabel>Logo</FieldLabel>
        <div className="flex items-center gap-4">
          <div className="flex size-16 items-center justify-center rounded-lg border bg-muted/40">
            <BrandMark className="size-10" />
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              ref={fileRef}
              type="file"
              hidden
              accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,image/x-icon"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) upload(f);
                e.target.value = "";
              }}
            />
            <Button variant="outline" disabled={busy === "logo"} onClick={() => fileRef.current?.click()}>
              {busy === "logo" ? <Spinner /> : <ImageUp />}上传 Logo
            </Button>
            {settings.logo && (
              <Button variant="ghost" onClick={removeLogo}><Trash2 />恢复默认</Button>
            )}
          </div>
        </div>
        <FieldDescription>建议使用正方形图片（PNG / SVG），512KB 以内。同时用作浏览器标签页图标。</FieldDescription>
      </Field>
      <FieldSeparator />
      <PasswordForm />
    </FieldGroup>
  );
}

function PasswordForm() {
  const empty = { current: "", password: "", confirm: "" };
  const [f, setF] = useState(empty);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (f.password.length < 8) return toast.error("新密码至少 8 位");
    if (f.password !== f.confirm) return toast.error("两次输入的新密码不一致");
    setBusy(true);
    try {
      await api("/password", { body: { current: f.current, password: f.password } });
      setF(empty);
      toast.success("密码已修改，其他设备需重新登录");
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  const input = (k: keyof typeof empty, label: string, auto: string) => (
    <Field>
      <FieldLabel htmlFor={`pw-${k}`}>{label}</FieldLabel>
      <Input id={`pw-${k}`} type="password" autoComplete={auto} value={f[k]} required
        onChange={(e) => setF((p) => ({ ...p, [k]: e.target.value }))} />
    </Field>
  );

  return (
    <form onSubmit={submit}>
      <FieldSet>
        <FieldLegend><KeyRound className="mr-1.5 inline size-4" />管理员密码</FieldLegend>
        <FieldGroup className="gap-4">
          {input("current", "当前密码", "current-password")}
          <div className="grid gap-4 sm:grid-cols-2">
            {input("password", "新密码", "new-password")}
            {input("confirm", "确认新密码", "new-password")}
          </div>
          <div>
            <Button type="submit" variant="outline" disabled={busy || !f.current || !f.password}>
              {busy && <Spinner />}修改密码
            </Button>
          </div>
        </FieldGroup>
      </FieldSet>
    </form>
  );
}

// ---------- 大模型 ----------
const PRESETS = [
  { label: "OpenAI", url: "https://api.openai.com/v1" },
  { label: "DeepSeek", url: "https://api.deepseek.com/v1" },
  { label: "通义千问", url: "https://dashscope.aliyuncs.com/compatible-mode/v1" },
  { label: "Workers AI", url: "https://api.cloudflare.com/client/v4/accounts/<ACCOUNT_ID>/ai/v1" },
];

function AiTab({ settings, onSaved }: { settings: SystemSettings; onSaved: (s: SystemSettings) => void }) {
  const [f, setF] = useState({ ...settings.ai, api_key: "" });
  const [busy, setBusy] = useState("");
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));

  async function save(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy("save");
    try {
      const { has_key: _, ...body } = f;
      const s = await api<SystemSettings>("/settings", { method: "PUT", body: { ai: { ...body, api_key: f.api_key || undefined } } });
      onSaved(s);
      setF({ ...s.ai, api_key: "" });
      toast.success("已保存");
      return true;
    } catch (err) {
      toast.error(errMsg(err));
      return false;
    } finally {
      setBusy("");
    }
  }

  async function test() {
    if (!(await save())) return;
    setBusy("test");
    try {
      const r = await api<{ reply: string; model: string }>("/ai/test", { method: "POST" });
      toast.success(`连接成功（${r.model}）`);
    } catch (err) {
      toast.error("连接失败：" + errMsg(err));
    } finally {
      setBusy("");
    }
  }

  const enabled = f.provider !== "";

  return (
    <form onSubmit={save}>
      <FieldGroup>
        <Field>
          <FieldLabel>模型服务</FieldLabel>
          <Select
            value={f.provider || "none"}
            onValueChange={(v) => {
              const provider = v === "none" ? "" : (v as "openai" | "anthropic");
              setF((p) => ({
                ...p,
                provider,
                model: provider === "anthropic" && !p.model ? "claude-opus-5-5" : p.model,
              }));
            }}
          >
            <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">未启用</SelectItem>
              <SelectItem value="openai">OpenAI 兼容接口</SelectItem>
              <SelectItem value="anthropic">Anthropic Claude</SelectItem>
            </SelectContent>
          </Select>
          <FieldDescription>用于邮件摘要、翻译与 AI 回复。OpenAI 兼容接口支持 OpenAI、DeepSeek、通义千问、Workers AI 等。</FieldDescription>
        </Field>

        {enabled && (
          <>
            <Field>
              <FieldLabel htmlFor="ai-url">API 地址{f.provider === "anthropic" && "（可选）"}</FieldLabel>
              <Input
                id="ai-url"
                value={f.base_url}
                onChange={(e) => set("base_url", e.target.value)}
                placeholder={f.provider === "anthropic" ? "默认 https://api.anthropic.com" : "https://api.openai.com/v1"}
              />
              {f.provider === "openai" && (
                <div className="flex flex-wrap gap-1.5">
                  {PRESETS.map((p) => (
                    <Button key={p.label} type="button" size="xs" variant="outline" onClick={() => set("base_url", p.url)}>
                      {p.label}
                    </Button>
                  ))}
                </div>
              )}
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="ai-key">API Key</FieldLabel>
                <Input
                  id="ai-key"
                  type="password"
                  autoComplete="new-password"
                  value={f.api_key}
                  onChange={(e) => set("api_key", e.target.value)}
                  placeholder={f.has_key ? "已保存，留空则不修改" : ""}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="ai-model">模型</FieldLabel>
                <Input
                  id="ai-model"
                  value={f.model}
                  onChange={(e) => set("model", e.target.value)}
                  placeholder={f.provider === "anthropic" ? "claude-opus-5-5" : "例如 gpt-5 / deepseek-chat"}
                  required
                />
              </Field>
            </div>
          </>
        )}

        <Field>
          <FieldLabel>系统语言</FieldLabel>
          <Select value={f.language} onValueChange={(v) => set("language", v)}>
            <SelectTrigger className="w-full sm:w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              {LANGUAGES.map((l) => <SelectItem key={l} value={l}>{l}</SelectItem>)}
            </SelectContent>
          </Select>
          <FieldDescription>
            摘要与翻译输出为该语言；收到其它语言的邮件可一键翻译。回复时用该语言写的内容，可一键转换为原邮件的语言。
          </FieldDescription>
        </Field>

        <div className="flex justify-end gap-2">
          {enabled && (
            <Button type="button" variant="outline" disabled={!!busy} onClick={test}>
              {busy === "test" ? <Spinner /> : <Zap />}保存并测试
            </Button>
          )}
          <Button type="submit" disabled={!!busy}>{busy === "save" && <Spinner />}保存</Button>
        </div>
      </FieldGroup>
    </form>
  );
}

// ---------- MCP ----------
function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <InputGroupButton
      size="icon-xs"
      aria-label="复制"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <Check /> : <Copy />}
    </InputGroupButton>
  );
}

function CodeBlock({ label, code }: { label: string; code: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{label}</span>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={async () => {
            await navigator.clipboard.writeText(code);
            setDone(true);
            setTimeout(() => setDone(false), 1500);
          }}
        >
          {done ? <Check /> : <Copy />}复制
        </Button>
      </div>
      <pre className="overflow-x-auto rounded-md border bg-muted/50 p-3 font-mono text-xs leading-relaxed">{code}</pre>
    </div>
  );
}

function McpTab({ settings, onSaved }: { settings: SystemSettings; onSaved: (s: SystemSettings) => void }) {
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mcp = settings.mcp;
  const endpoint = mcp.endpoint;
  const tokenText = token ?? "<你的令牌>";
  const serverName = "cf-mail";

  async function update(patch: Partial<SystemSettings["mcp"]>) {
    try {
      onSaved(await api<SystemSettings>("/settings", { method: "PUT", body: { mcp: patch } }));
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  async function generate() {
    setBusy(true);
    try {
      const r = await api<{ token: string }>("/settings/mcp-token", { method: "POST" });
      setToken(r.token);
      onSaved(await api<SystemSettings>("/settings"));
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  const jsonConfig = JSON.stringify(
    { mcpServers: { [serverName]: { type: "http", url: endpoint, headers: { Authorization: `Bearer ${tokenText}` } } } },
    null,
    2,
  );

  return (
    <FieldGroup>
      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor="mcp-on">启用 MCP 服务</FieldLabel>
          <FieldDescription>让 Claude、Cursor 等 AI 客户端通过 MCP 查看、搜索和处理邮件</FieldDescription>
        </FieldContent>
        <Switch id="mcp-on" checked={mcp.enabled} onCheckedChange={(v) => update({ enabled: v })} />
      </Field>
      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor="mcp-send">允许发信</FieldLabel>
          <FieldDescription>开启后提供 send_email 与 reply_to_message 工具（回复始终使用原收件邮箱）。关闭则为只读 + 标记。</FieldDescription>
        </FieldContent>
        <Switch id="mcp-send" checked={mcp.allow_send} onCheckedChange={(v) => update({ allow_send: v })} />
      </Field>

      <FieldSeparator />

      <FieldSet>
        <FieldLegend variant="label">接入信息</FieldLegend>
        <Field>
          <FieldLabel>服务地址（Streamable HTTP）</FieldLabel>
          <InputGroup>
            <InputGroupInput readOnly value={endpoint} className="font-mono text-xs" />
            <InputGroupAddon align="inline-end"><CopyButton text={endpoint} /></InputGroupAddon>
          </InputGroup>
        </Field>
        <Field>
          <FieldLabel className="flex items-center gap-2">
            访问令牌
            {mcp.has_token ? <Badge variant="secondary">已设置</Badge> : <Badge variant="outline">未生成</Badge>}
          </FieldLabel>
          {token ? (
            <>
              <InputGroup>
                <InputGroupInput readOnly value={token} className="font-mono text-xs" />
                <InputGroupAddon align="inline-end"><CopyButton text={token} /></InputGroupAddon>
              </InputGroup>
              <FieldDescription className="text-amber-600 dark:text-amber-500">
                令牌只显示这一次，请立即复制保存。服务端只保存其哈希值。
              </FieldDescription>
            </>
          ) : mcp.has_token ? (
            <div>
            <Confirm
              title="重置 MCP 令牌？"
              description="旧令牌会立即失效，已接入的客户端需要更新配置。"
              action="重置"
              onConfirm={generate}
            >
              <Button variant="outline" className="w-fit" disabled={busy}>
                {busy ? <Spinner /> : <RefreshCw />}重置令牌
              </Button>
            </Confirm>
            </div>
          ) : (
            <div>
              <Button variant="outline" disabled={busy} onClick={generate}>
                {busy ? <Spinner /> : <KeyRound />}生成令牌
              </Button>
            </div>
          )}
        </Field>
        {!mcp.enabled && (
          <p className="text-xs text-muted-foreground">MCP 服务当前未启用，客户端连接会返回 404。</p>
        )}
      </FieldSet>

      <FieldSeparator />

      <FieldSet>
        <FieldLegend variant="label">客户端配置</FieldLegend>
        <CodeBlock
          label="Claude Code"
          code={`claude mcp add --transport http ${serverName} ${endpoint} \\\n  --header "Authorization: Bearer ${tokenText}"`}
        />
        <CodeBlock label="通用 JSON 配置（Cursor / Claude Desktop 等）" code={jsonConfig} />
        <FieldDescription>
          可用工具：list_accounts、search_messages、get_message、update_message
          {mcp.allow_send && "、send_email、reply_to_message"}
        </FieldDescription>
      </FieldSet>
    </FieldGroup>
  );
}
