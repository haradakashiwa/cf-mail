import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUp, Bot, Check, Mail, RotateCcw, Send, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import type { AiState } from "@/components/mailbox";
import { api, errMsg, type Account, type ChatDraft, type ChatRef, type ChatResult } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";

interface DraftState extends ChatDraft {
  status: "editing" | "sending" | "sent" | "discarded";
}

interface Turn {
  role: "user" | "assistant";
  content: string;
  refs?: ChatRef[];
  drafts?: DraftState[];
  error?: boolean;
}

const ALL = "__all__";

const SUGGESTIONS = [
  "最近有哪些未读邮件？",
  "找一下上周关于发票的邮件",
  "切换到全部账户",
  "给 someone@example.com 写封邮件，约下周二开会",
];

interface Props {
  /** 页面当前可见（隐藏时保持挂载以保留对话） */
  active: boolean;
  onBack: () => void;
  className?: string;
  accounts: Account[];
  accountId: string;
  ai: AiState;
  onAccount: (id: string) => void;
  onOpenMessage: (id: string) => void;
  onSent: () => void;
  onSystemSettings: () => void;
}

/** AI 助手对话页 */
export function ChatPage(p: Props) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [turns, busy]);

  useEffect(() => {
    if (p.active) setTimeout(() => inputRef.current?.focus(), 50);
  }, [p.active]);

  const accName = (id: string) => p.accounts.find((a) => a.id === id)?.name ?? "";

  async function send(text = input) {
    const q = text.trim();
    if (!q || busy) return;
    const history: Turn[] = [...turns.filter((t) => !t.error), { role: "user", content: q }];
    setTurns((prev) => [...prev, { role: "user", content: q }]);
    setInput("");
    setBusy(true);
    try {
      const r = await api<ChatResult>("/ai/chat", {
        body: {
          account_id: p.accountId,
          messages: history.map((t) => ({
            role: t.role,
            content: t.content,
            refs: t.refs?.map(({ id, subject, from }) => ({ id, subject, from })),
          })),
        },
      });
      if (r.account_id !== p.accountId) p.onAccount(r.account_id);
      setTurns((prev) => [
        ...prev,
        { role: "assistant", content: r.reply, refs: r.refs, drafts: r.drafts.map((d) => ({ ...d, status: "editing" })) },
      ]);
    } catch (e) {
      setTurns((prev) => [...prev, { role: "assistant", content: errMsg(e), error: true }]);
    } finally {
      setBusy(false);
    }
  }

  function updateDraft(ti: number, di: number, patch: Partial<DraftState>) {
    setTurns((prev) =>
      prev.map((t, i) => (i !== ti || !t.drafts ? t : { ...t, drafts: t.drafts.map((d, j) => (j === di ? { ...d, ...patch } : d)) })),
    );
  }

  async function sendDraft(ti: number, di: number, d: DraftState) {
    if (!d.to.trim() && !d.cc.trim()) return toast.error("请填写收件人");
    updateDraft(ti, di, { status: "sending" });
    try {
      await api("/send", {
        body: {
          account_id: d.account_id,
          from: d.from,
          to: d.to,
          cc: d.cc,
          subject: d.subject,
          text: d.body + (d.quote ?? ""),
          reply_to_message_id: d.reply_to_message_id,
        },
      });
      updateDraft(ti, di, { status: "sent" });
      toast.success("已发送");
      p.onSent();
    } catch (e) {
      updateDraft(ti, di, { status: "editing" });
      toast.error("发送失败：" + errMsg(e));
    }
  }

  return (
    <section className={cn("flex h-full min-h-0 flex-col bg-background", p.className)}>
      <header className="flex items-center gap-2 border-b p-3">
        <Button variant="ghost" size="icon-sm" className="lg:hidden" aria-label="返回邮件" title="返回邮件" onClick={p.onBack}>
          <ArrowLeft />
        </Button>
        <Sparkles className="hidden size-4 text-muted-foreground lg:block" />
        <h1 className="text-base font-semibold">AI 助手</h1>
        <Select value={p.accountId || ALL} onValueChange={(v) => p.onAccount(v === ALL ? "" : v)}>
          <SelectTrigger size="sm" className="ml-auto max-w-52" aria-label="当前账户">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            <SelectItem value={ALL}>全部账户</SelectItem>
            {p.accounts.map((a) => (
              <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="ghost" size="sm" disabled={!turns.length || busy} onClick={() => setTurns([])}>
          <RotateCcw /><span className="hidden sm:inline">新对话</span>
        </Button>
      </header>

      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6">
          {!p.ai.enabled ? (
            <div className="mt-10 flex flex-col items-center gap-3 text-center text-sm text-muted-foreground">
              <Bot className="size-8" />
              <p>使用 AI 助手前，请先在系统设置中配置大模型。</p>
              <Button size="sm" variant="outline" onClick={p.onSystemSettings}>打开系统设置</Button>
            </div>
          ) : !turns.length ? (
            <div className="mt-[12vh] flex flex-col items-center gap-6 text-center">
              <div className="flex size-12 items-center justify-center rounded-full bg-muted">
                <Sparkles className="size-6 text-muted-foreground" />
              </div>
              <div className="flex flex-col gap-1.5">
                <h2 className="text-xl font-semibold">有什么可以帮你？</h2>
                <p className="text-sm text-muted-foreground">
                  切换账户、搜索和总结邮件、起草新邮件或回复。草稿需要你确认后才会发出。
                </p>
              </div>
              <div className="grid w-full gap-2 sm:grid-cols-2">
                {SUGGESTIONS.map((s) => (
                  <Button key={s} variant="outline" className="h-auto justify-start px-3 py-2.5 text-left font-normal whitespace-normal" onClick={() => send(s)}>
                    {s}
                  </Button>
                ))}
              </div>
            </div>
          ) : (
            turns.map((t, ti) =>
              t.role === "user" ? (
                <div key={ti} className="ml-12 self-end rounded-2xl rounded-br-sm bg-primary px-3 py-2 text-sm whitespace-pre-wrap text-primary-foreground">
                  {t.content}
                </div>
              ) : (
                <div key={ti} className="flex flex-col gap-2">
                  <div className={cn("text-sm leading-relaxed whitespace-pre-wrap", t.error && "text-destructive")}>{t.content}</div>
                  {!!t.refs?.length && (
                    <div className="grid gap-1.5 sm:grid-cols-2">
                      {t.refs.map((r) => (
                        <RefCard key={r.id} r={r} account={p.accountId ? "" : accName(r.account_id)} onOpen={() => p.onOpenMessage(r.id)} />
                      ))}
                    </div>
                  )}
                  {t.drafts?.map((d, di) => (
                    <DraftCard
                      key={di}
                      d={d}
                      accounts={p.accounts}
                      onChange={(patch) => updateDraft(ti, di, patch)}
                      onSend={() => sendDraft(ti, di, d)}
                    />
                  ))}
                </div>
              ),
            )
          )}
          {busy && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner />思考中…
            </div>
          )}
          <div ref={bottom} />
        </div>
      </ScrollArea>

      <form
        className="mx-auto flex w-full max-w-3xl items-end gap-2 px-4 pt-2 pb-4"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <Textarea
          ref={inputRef}
          rows={1}
          value={input}
          disabled={!p.ai.enabled}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          placeholder={p.accountId ? `问问 ${accName(p.accountId)} 的邮件…` : "搜索邮件、切换账户、写邮件…"}
          className="max-h-48 min-h-11 resize-none rounded-xl py-2.5"
        />
        <Button type="submit" size="icon-lg" className="rounded-xl" aria-label="发送" disabled={busy || !input.trim() || !p.ai.enabled}>
          <ArrowUp />
        </Button>
      </form>
    </section>
  );
}

function RefCard({ r, account, onOpen }: { r: ChatRef; account: string; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-start gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs hover:bg-muted"
    >
      <Mail className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{r.subject || "（无主题）"}</span>
        <span className="block truncate text-muted-foreground">
          {r.from} · {fmtDate(r.date)}{account && ` · ${account}`}
        </span>
      </span>
    </button>
  );
}

function DraftCard({ d, accounts, onChange, onSend }: {
  d: DraftState;
  accounts: Account[];
  onChange: (patch: Partial<DraftState>) => void;
  onSend: () => void;
}) {
  const locked = d.status !== "editing";
  const isReply = !!d.reply_to_message_id;

  if (d.status === "discarded") {
    return <div className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">草稿已丢弃：{d.subject}</div>;
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-muted/30 p-3 text-sm">
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        {d.status === "sent" ? <Check className="size-3.5" /> : <Send className="size-3.5" />}
        {d.status === "sent" ? "已发送" : isReply ? "回复草稿 · 确认后发送" : "邮件草稿 · 确认后发送"}
      </div>
      <Row label="发件">
        {isReply ? (
          <span className="truncate text-xs">{d.from}</span>
        ) : (
          <Select
            value={d.account_id}
            disabled={locked}
            onValueChange={(v) => onChange({ account_id: v, from: accounts.find((a) => a.id === v)?.email ?? "" })}
          >
            <SelectTrigger size="sm" className="h-7 w-full text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              {accounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.name} &lt;{a.id === d.account_id ? d.from : a.email}&gt;</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </Row>
      <Row label="收件">
        <Input className="h-7 text-xs" value={d.to} disabled={locked} onChange={(e) => onChange({ to: e.target.value })} />
      </Row>
      {(d.cc || !locked) && (
        <Row label="抄送">
          <Input className="h-7 text-xs" value={d.cc} disabled={locked} onChange={(e) => onChange({ cc: e.target.value })} />
        </Row>
      )}
      <Row label="主题">
        <Input className="h-7 text-xs" value={d.subject} disabled={locked} onChange={(e) => onChange({ subject: e.target.value })} />
      </Row>
      <Textarea
        className="min-h-32 text-sm"
        value={d.body}
        disabled={locked}
        onChange={(e) => onChange({ body: e.target.value })}
      />
      {isReply && <p className="text-xs text-muted-foreground">发送时会附上原邮件引用。</p>}
      {d.status !== "sent" && (
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" disabled={locked} onClick={() => onChange({ status: "discarded" })}>
            <Trash2 />丢弃
          </Button>
          <Button size="sm" disabled={locked} onClick={onSend}>
            {d.status === "sending" ? <Spinner /> : <Send />}发送
          </Button>
        </div>
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-8 shrink-0 text-xs text-muted-foreground">{label}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
