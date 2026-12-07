import { useEffect, useState } from "react";
import { AlertCircle, Cloud, Plus, RefreshCw, Server, Trash2, Zap } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Field, FieldContent, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSeparator, FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Confirm } from "@/components/confirm-button";
import { api, errMsg, type Account } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";

interface Form {
  name: string;
  email: string;
  display_name: string;
  catch_all: boolean;
  send_method: "cloudflare" | "smtp";
  smtp_host: string;
  smtp_port: string;
  smtp_security: "tls" | "starttls";
  smtp_user: string;
  smtp_pass: string;
  imap_enabled: boolean;
  imap_host: string;
  imap_port: string;
  imap_user: string;
  imap_pass: string;
  forward_to: string;
  signature: string;
}

const EMPTY: Form = {
  name: "", email: "", display_name: "", catch_all: false, send_method: "cloudflare",
  smtp_host: "", smtp_port: "465", smtp_security: "tls", smtp_user: "", smtp_pass: "",
  imap_enabled: false, imap_host: "", imap_port: "993", imap_user: "", imap_pass: "",
  forward_to: "", signature: "",
};

function toForm(a: Account | null): Form {
  if (!a) return EMPTY;
  return {
    name: a.name,
    email: a.email,
    display_name: a.display_name,
    catch_all: !!a.catch_all,
    send_method: a.send_method,
    smtp_host: a.smtp_host ?? "",
    smtp_port: String(a.smtp_port ?? 465),
    smtp_security: a.smtp_security ?? "tls",
    smtp_user: a.smtp_user ?? "",
    smtp_pass: "",
    imap_enabled: !!a.imap_enabled,
    imap_host: a.imap_host ?? "",
    imap_port: String(a.imap_port ?? 993),
    imap_user: a.imap_user ?? "",
    imap_pass: "",
    forward_to: a.forward_to ?? "",
    signature: a.signature,
  };
}

export function SettingsDialog({ open, onOpenChange, accounts, onChanged }: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  accounts: Account[];
  onChanged: () => void;
}) {
  // null = 新建
  const [editingId, setEditingId] = useState<string | null>(null);

  useEffect(() => {
    if (open) setEditingId(accounts[0]?.id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const editing = accounts.find((a) => a.id === editingId) ?? null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92svh] flex-col sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>账户设置</DialogTitle>
          <DialogDescription>管理邮件来源：每个账户可独立配置发信与收信方式。</DialogDescription>
        </DialogHeader>
        <div className="grid min-h-0 flex-1 gap-4 md:grid-cols-[230px_1fr]">
          <div className="flex min-h-0 flex-col gap-2">
            <ScrollArea className="max-h-40 md:max-h-[62svh]">
              <div className="flex flex-col gap-1.5">
                {accounts.map((a) => (
                  <AccountCard key={a.id} a={a} active={a.id === editingId} onClick={() => setEditingId(a.id)} />
                ))}
              </div>
            </ScrollArea>
            <Button variant={editingId === null ? "secondary" : "outline"} onClick={() => setEditingId(null)}>
              <Plus />添加邮件来源
            </Button>
          </div>
          <ScrollArea className="min-h-0 md:max-h-[62svh]">
            <AccountForm
              // 新建后账户列表刷新前用临时 key，刷新后重新挂载以载入数据
              key={editing?.id ?? (editingId ? `pending-${editingId}` : "new")}
              account={editing}
              onSaved={(id) => {
                setEditingId(id);
                onChanged();
              }}
              onDeleted={() => {
                setEditingId(accounts.find((a) => a.id !== editingId)?.id ?? null);
                onChanged();
              }}
              onChanged={onChanged}
            />
          </ScrollArea>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function AccountCard({ a, active, onClick }: { a: Account; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex flex-col gap-1 rounded-lg border p-2.5 text-left text-sm transition-colors hover:bg-muted/60",
        active && "border-primary/40 bg-muted",
      )}
    >
      <span className="truncate font-medium">{a.name}</span>
      <span className="truncate text-xs text-muted-foreground">{a.email}</span>
      <div className="flex flex-wrap gap-1">
        <Badge variant="outline" className="h-5 px-1.5 text-[11px] font-normal">
          {a.send_method === "smtp" ? <Server /> : <Cloud />}
          {a.send_method === "smtp" ? "SMTP" : "Cloudflare"}
        </Badge>
        {!!a.imap_enabled && <Badge variant="outline" className="h-5 px-1.5 text-[11px] font-normal">IMAP</Badge>}
        {!!a.catch_all && <Badge variant="outline" className="h-5 px-1.5 text-[11px] font-normal">Catch-all</Badge>}
      </div>
      {a.imap_last_error && (
        <span className="flex items-center gap-1 text-xs text-destructive">
          <AlertCircle className="size-3" />IMAP 同步失败
        </span>
      )}
    </button>
  );
}

function AccountForm({ account, onSaved, onDeleted, onChanged }: {
  account: Account | null;
  onSaved: (id: string) => void;
  onDeleted: () => void;
  onChanged: () => void;
}) {
  const [f, setF] = useState<Form>(() => toForm(account));
  const [busy, setBusy] = useState<"" | "save" | "test" | "sync">("");

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((prev) => ({ ...prev, [k]: v }));
  const bind = (k: keyof Form) => ({
    value: f[k] as string,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(k, e.target.value as never),
  });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy("save");
    try {
      const body: Record<string, unknown> = { ...f, smtp_port: Number(f.smtp_port), imap_port: Number(f.imap_port) };
      if (!f.smtp_pass) delete body.smtp_pass;
      if (!f.imap_pass) delete body.imap_pass;
      const saved = account
        ? await api<Account>("/accounts/" + account.id, { method: "PUT", body })
        : await api<Account>("/accounts", { method: "POST", body });
      toast.success("已保存");
      setF((prev) => ({ ...prev, smtp_pass: "", imap_pass: "" }));
      onSaved(saved.id);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy("");
    }
  }

  async function action(kind: "test" | "sync") {
    if (!account) return;
    setBusy(kind);
    try {
      const r = await api<{ fetched?: number }>(`/accounts/${account.id}/${kind}`, { method: "POST" });
      toast.success(kind === "test" ? "SMTP 连接与认证成功" : `同步完成，新邮件 ${r.fetched ?? 0} 封`);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy("");
      onChanged();
    }
  }

  async function remove() {
    if (!account) return;
    try {
      await api("/accounts/" + account.id, { method: "DELETE" });
      toast.success("已删除");
      onDeleted();
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  const passHint = (has?: boolean) => (has ? "已保存，留空则不修改" : "");

  return (
    <form onSubmit={save} className="pr-3">
      <FieldGroup>
        <FieldSet>
          <FieldLegend>{account ? `编辑：${account.name}` : "添加邮件来源"}</FieldLegend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="acc-email">邮箱地址</FieldLabel>
              <Input id="acc-email" type="email" required placeholder="me@example.com" {...bind("email")} />
            </Field>
            <Field>
              <FieldLabel htmlFor="acc-name">名称</FieldLabel>
              <Input id="acc-name" placeholder="工作邮箱" {...bind("name")} />
            </Field>
            <Field>
              <FieldLabel htmlFor="acc-display">发件人名称</FieldLabel>
              <Input id="acc-display" placeholder="张三" {...bind("display_name")} />
            </Field>
          </div>
          <Field orientation="horizontal">
            <FieldContent>
              <FieldLabel htmlFor="acc-catchall">Catch-all</FieldLabel>
              <FieldDescription>接收该域名下所有地址；回复时使用对方实际发送到的地址</FieldDescription>
            </FieldContent>
            <Switch id="acc-catchall" checked={f.catch_all} onCheckedChange={(v) => set("catch_all", v)} />
          </Field>
        </FieldSet>

        <FieldSeparator />

        <FieldSet>
          <FieldLegend variant="label">发信方式</FieldLegend>
          <RadioGroup
            value={f.send_method}
            onValueChange={(v) => set("send_method", v as Form["send_method"])}
            className="grid gap-3 sm:grid-cols-2"
          >
            <FieldLabel htmlFor="sm-cf">
              <Field orientation="horizontal">
                <FieldContent>
                  <span className="flex items-center gap-1.5 font-medium"><Cloud className="size-4" />Cloudflare</span>
                  <FieldDescription>Email Sending，域名需先开通</FieldDescription>
                </FieldContent>
                <RadioGroupItem value="cloudflare" id="sm-cf" />
              </Field>
            </FieldLabel>
            <FieldLabel htmlFor="sm-smtp">
              <Field orientation="horizontal">
                <FieldContent>
                  <span className="flex items-center gap-1.5 font-medium"><Server className="size-4" />SMTP</span>
                  <FieldDescription>Gmail、企业邮箱等</FieldDescription>
                </FieldContent>
                <RadioGroupItem value="smtp" id="sm-smtp" />
              </Field>
            </FieldLabel>
          </RadioGroup>

          {f.send_method === "smtp" && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="smtp-host">SMTP 服务器</FieldLabel>
                <Input id="smtp-host" placeholder="smtp.gmail.com" {...bind("smtp_host")} />
              </Field>
              <div className="grid grid-cols-[1fr_7rem] gap-2">
                <Field>
                  <FieldLabel>加密</FieldLabel>
                  <Select
                    value={f.smtp_security}
                    onValueChange={(v) => {
                      set("smtp_security", v as Form["smtp_security"]);
                      set("smtp_port", v === "tls" ? "465" : "587");
                    }}
                  >
                    <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="tls">SSL/TLS</SelectItem>
                      <SelectItem value="starttls">STARTTLS</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel htmlFor="smtp-port">端口</FieldLabel>
                  <Input id="smtp-port" type="number" {...bind("smtp_port")} />
                </Field>
              </div>
              <Field>
                <FieldLabel htmlFor="smtp-user">用户名</FieldLabel>
                <Input id="smtp-user" autoComplete="off" {...bind("smtp_user")} />
              </Field>
              <Field>
                <FieldLabel htmlFor="smtp-pass">密码</FieldLabel>
                <Input id="smtp-pass" type="password" autoComplete="new-password" placeholder={passHint(account?.has_smtp_pass)} {...bind("smtp_pass")} />
              </Field>
            </div>
          )}
        </FieldSet>

        <FieldSeparator />

        <FieldSet>
          <FieldLegend variant="label">收信方式</FieldLegend>
          <FieldDescription>
            Cloudflare Email Routing：在控制台把该地址（或 catch-all）路由到本 Worker 即可自动收信。
          </FieldDescription>
          <Field orientation="horizontal">
            <FieldContent>
              <FieldLabel htmlFor="imap-on">IMAP 拉取</FieldLabel>
              <FieldDescription>每 5 分钟从邮件服务器拉取收件箱</FieldDescription>
            </FieldContent>
            <Switch id="imap-on" checked={f.imap_enabled} onCheckedChange={(v) => set("imap_enabled", v)} />
          </Field>
          {f.imap_enabled && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid grid-cols-[1fr_6rem] gap-2">
                <Field>
                  <FieldLabel htmlFor="imap-host">IMAP 服务器</FieldLabel>
                  <Input id="imap-host" placeholder="imap.gmail.com" {...bind("imap_host")} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="imap-port">端口</FieldLabel>
                  <Input id="imap-port" type="number" {...bind("imap_port")} />
                </Field>
              </div>
              <Field>
                <FieldLabel htmlFor="imap-user">用户名</FieldLabel>
                <Input id="imap-user" autoComplete="off" placeholder="默认同邮箱地址" {...bind("imap_user")} />
              </Field>
              <Field>
                <FieldLabel htmlFor="imap-pass">密码</FieldLabel>
                <Input id="imap-pass" type="password" autoComplete="new-password" placeholder={passHint(account?.has_imap_pass)} {...bind("imap_pass")} />
              </Field>
            </div>
          )}
          {account?.imap_enabled ? (
            <p className={cn("text-xs", account.imap_last_error ? "text-destructive" : "text-muted-foreground")}>
              {account.imap_last_error
                ? `上次同步失败：${account.imap_last_error}`
                : account.imap_last_sync
                  ? `上次同步：${fmtDate(account.imap_last_sync, true)}`
                  : "尚未同步"}
            </p>
          ) : null}
          <Field>
            <FieldLabel htmlFor="fwd">转发副本到</FieldLabel>
            <Input id="fwd" type="email" placeholder="可选" {...bind("forward_to")} />
            <FieldDescription>Cloudflare 收信时同时转发一份，目标地址需在 Email Routing 中验证</FieldDescription>
          </Field>
        </FieldSet>

        <FieldSeparator />

        <Field>
          <FieldLabel htmlFor="sig">签名</FieldLabel>
          <Textarea id="sig" rows={3} {...bind("signature")} />
        </Field>

        <div className="flex flex-wrap items-center gap-2">
          {account && (
            <Confirm
              title={`删除账户「${account.name}」？`}
              description="该账户下的所有邮件也会被永久删除，无法恢复。"
              action="删除"
              onConfirm={remove}
            >
              <Button type="button" variant="destructive"><Trash2 />删除</Button>
            </Confirm>
          )}
          {account?.send_method === "smtp" && (
            <Button type="button" variant="outline" disabled={!!busy} onClick={() => action("test")}>
              {busy === "test" ? <Spinner /> : <Zap />}测试 SMTP
            </Button>
          )}
          {!!account?.imap_enabled && (
            <Button type="button" variant="outline" disabled={!!busy} onClick={() => action("sync")}>
              {busy === "sync" ? <Spinner /> : <RefreshCw />}立即同步
            </Button>
          )}
          <Button type="submit" className="ml-auto" disabled={!!busy}>
            {busy === "save" && <Spinner />}保存
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
