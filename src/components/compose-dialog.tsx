import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Languages, Lock, Paperclip, PenLine, Send, Sparkles, Undo2, WandSparkles, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Kbd } from "@/components/ui/kbd";
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { api, errMsg, type Account, type MessageDetail } from "@/lib/api";
import { fileToBase64, fmtAddr, fmtDate, fmtSize, textToHtml } from "@/lib/format";
import { isForeign } from "@/lib/lang";
import type { AiState } from "@/components/mailbox";

export type ComposeMode = "new" | "reply" | "replyAll" | "forward";

export interface ComposeInit {
  mode: ComposeMode;
  message?: MessageDetail;
  defaultAccountId: string;
}

const TITLES: Record<ComposeMode, string> = { new: "写邮件", reply: "回复", replyAll: "全部回复", forward: "转发" };
const MAX_ATTACH = 20 * 1024 * 1024;

const domain = (email: string) => email.slice(email.lastIndexOf("@") + 1);

interface Draft {
  accountId: string;
  from: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  body: string;
  /** 引用 / 转发的原文，单独显示，发送时追加在正文之后 */
  quote: string;
}

const sigBlock = (acc?: Account) => (acc?.signature ? `\n\n-- \n${acc.signature}` : "");

/** 拆出正文中用户自己写的部分（不含签名） */
function splitSignature(body: string, acc?: Account): [string, string] {
  const sig = sigBlock(acc);
  return sig && body.endsWith(sig) ? [body.slice(0, -sig.length), sig] : [body, ""];
}

function buildDraft(init: ComposeInit, accounts: Account[]): Draft {
  const m = init.message;
  const d: Draft = { accountId: init.defaultAccountId, from: "", to: "", cc: "", bcc: "", subject: "", body: "", quote: "" };
  let quote = "";

  if (m && (init.mode === "reply" || init.mode === "replyAll")) {
    d.accountId = m.account_id;
    d.from = m.reply_from ?? "";
    const sentByMe = m.folder === "sent";
    d.to = sentByMe
      ? m.to.map(fmtAddr).join(", ")
      : m.reply_to || fmtAddr({ email: m.from_addr, name: m.from_name });
    if (init.mode === "replyAll") {
      const acc = accounts.find((a) => a.id === m.account_id);
      const exclude = new Set(
        [m.reply_from, acc?.email, ...(sentByMe ? m.to.map((a) => a.email) : [m.from_addr, m.reply_to])].filter(Boolean),
      );
      d.cc = [...(sentByMe ? [] : m.to), ...m.cc].filter((a) => !exclude.has(a.email)).map(fmtAddr).join(", ");
    }
    d.subject = /^re\s*[:：]/i.test(m.subject) ? m.subject : `Re: ${m.subject}`;
    quote =
      `\n\n在 ${fmtDate(m.date, true)}，${fmtAddr({ email: m.from_addr, name: m.from_name })} 写道：\n` +
      (m.body_text ?? "").split("\n").map((l) => "> " + l).join("\n");
  } else if (m && init.mode === "forward") {
    d.accountId = m.account_id;
    d.from = m.reply_from ?? "";
    d.subject = /^fwd?\s*[:：]/i.test(m.subject) ? m.subject : `Fwd: ${m.subject}`;
    quote =
      `\n\n---------- 转发的邮件 ----------\n发件人：${fmtAddr({ email: m.from_addr, name: m.from_name })}\n` +
      `时间：${fmtDate(m.date, true)}\n主题：${m.subject}\n收件人：${m.to.map(fmtAddr).join(", ")}\n\n${m.body_text ?? ""}`;
  }

  const acc = accounts.find((a) => a.id === d.accountId) ?? accounts[0];
  d.accountId = acc?.id ?? "";
  if (!d.from) d.from = acc?.email ?? "";
  d.body = sigBlock(acc);
  d.quote = quote;
  return d;
}

export function ComposeDialog({ init, accounts, ai, onClose, onSent }: {
  init: ComposeInit | null;
  accounts: Account[];
  ai: AiState;
  onClose: () => void;
  onSent: () => void;
}) {
  const [d, setD] = useState<Draft>({ accountId: "", from: "", to: "", cc: "", bcc: "", subject: "", body: "", quote: "" });
  const [showQuote, setShowQuote] = useState(false);
  const [aiBusy, setAiBusy] = useState<"" | "generate" | "convert" | "write" | "polish">("");
  const [aiLang, setAiLang] = useState("");
  const [aiHint, setAiHint] = useState("");
  const [hintOpen, setHintOpen] = useState(false);
  const [undo, setUndo] = useState<{ body: string; subject: string } | null>(null);
  const [showCc, setShowCc] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const toRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!init) return;
    const draft = buildDraft(init, accounts);
    setD(draft);
    setShowCc(!!draft.cc);
    setFiles([]);
    setShowQuote(false);
    setAiHint("");
    setAiLang("");
    setUndo(null);
    // 回复时光标放在正文开头，其它情况聚焦收件人
    setTimeout(() => {
      if (init.mode === "reply" || init.mode === "replyAll") {
        bodyRef.current?.focus();
        bodyRef.current?.setSelectionRange(0, 0);
        bodyRef.current?.scrollTo(0, 0);
      } else toRef.current?.focus();
    }, 50);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [init]);

  const locked = !!init?.message && (init.mode === "reply" || init.mode === "replyAll");
  const account = accounts.find((a) => a.id === d.accountId);
  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setD((prev) => ({ ...prev, [k]: e.target.value }));

  function changeAccount(id: string) {
    const acc = accounts.find((a) => a.id === id);
    setD((prev) => {
      const oldAcc = accounts.find((a) => a.id === prev.accountId);
      // 替换签名
      const [own] = splitSignature(prev.body, oldAcc);
      return { ...prev, accountId: id, from: acc?.email ?? "", body: own + sigBlock(acc) };
    });
  }

  function addFiles(list: FileList | null) {
    if (!list) return;
    const next = [...files, ...Array.from(list)];
    if (next.reduce((s, f) => s + f.size, 0) > MAX_ATTACH) {
      toast.error("附件总大小不能超过 20MB");
      return;
    }
    setFiles(next);
  }

  const replying = locked && !!init?.message;
  const originalForeign =
    replying && !!init?.message && isForeign(`${init.message.subject}\n${init.message.body_text ?? ""}`, ai.language);

  async function runAi(mode: "generate" | "convert") {
    if (!init?.message) return;
    const [own, sig] = splitSignature(d.body, account);
    if (mode === "convert" && !own.trim()) return toast.error("请先写下回复内容");
    setAiBusy(mode);
    try {
      const r = await api<{ text: string }>("/ai/reply", {
        body: { message_id: init.message.id, mode, input: mode === "convert" ? own : aiHint },
      });
      setUndo({ body: d.body, subject: d.subject });
      setD((prev) => ({ ...prev, body: r.text.trim() + sig }));
      setHintOpen(false);
      toast.success(mode === "convert" ? "已转换为原邮件语言" : "已生成回复草稿，请检查后发送");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setAiBusy("");
    }
  }

  /** 写新邮件 / 转发说明（write），或润色当前草稿（polish） */
  async function runCompose(mode: "write" | "polish") {
    const [own, sig] = splitSignature(d.body, account);
    if (mode === "polish" && !own.trim()) return toast.error("请先写下邮件内容");
    const forwarding = init?.mode === "forward";
    if (mode === "write" && !aiHint.trim() && !forwarding) return toast.error("请写下邮件要点");
    setAiBusy(mode);
    try {
      const r = await api<{ subject: string; body: string }>("/ai/compose", {
        body: {
          mode,
          account_id: d.accountId,
          input: mode === "polish" ? own : aiHint,
          to: d.to,
          subject: d.subject,
          language: aiLang || ai.language,
          message_id: forwarding ? init?.message?.id : undefined,
          forwarding,
        },
      });
      setUndo({ body: d.body, subject: d.subject });
      setD((prev) => ({ ...prev, body: r.body.trim() + sig, subject: r.subject || prev.subject }));
      setHintOpen(false);
      toast.success(mode === "polish" ? "已润色，请检查后发送" : "已生成邮件草稿，请检查后发送");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setAiBusy("");
    }
  }

  async function send() {
    if (sending) return;
    if (!d.to.trim() && !d.cc.trim() && !d.bcc.trim()) {
      toast.error("请填写收件人");
      return;
    }
    setSending(true);
    try {
      const attachments = await Promise.all(
        files.map(async (f) => ({ filename: f.name, type: f.type || "application/octet-stream", data: await fileToBase64(f) })),
      );
      await api("/send", {
        body: {
          account_id: d.accountId,
          from: d.from,
          to: d.to,
          cc: d.cc,
          bcc: d.bcc,
          subject: d.subject,
          text: d.body + d.quote,
          html: textToHtml(d.body + d.quote),
          reply_to_message_id: locked ? init?.message?.id : undefined,
          attachments,
        },
      });
      toast.success("已发送");
      onSent();
    } catch (e) {
      toast.error("发送失败：" + errMsg(e));
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open={!!init} onOpenChange={(o) => !o && !sending && onClose()}>
      <DialogContent
        className="flex max-h-[92svh] flex-col gap-3 sm:max-w-3xl"
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            send();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{init ? TITLES[init.mode] : ""}</DialogTitle>
          <DialogDescription className="sr-only">撰写并发送邮件</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-2">
          {/* 发件人 */}
          <div className="flex flex-col gap-2 sm:flex-row">
            <Select value={d.accountId} onValueChange={changeAccount} disabled={locked}>
              <SelectTrigger className="w-full sm:w-64">
                <SelectValue placeholder="选择发件账户" />
              </SelectTrigger>
              <SelectContent>
                {accounts.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.name}
                    <span className="text-muted-foreground">{a.send_method === "smtp" ? "SMTP" : "Cloudflare"}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <InputGroup className="flex-1">
              <InputGroupAddon><InputGroupText className="whitespace-nowrap">发件人</InputGroupText></InputGroupAddon>
              <InputGroupInput
                value={d.from}
                onChange={set("from")}
                disabled={locked || !account?.catch_all}
                title={account?.catch_all ? `可使用任意 @${domain(account.email)} 地址` : undefined}
              />
              {locked && <InputGroupAddon align="inline-end"><Lock /></InputGroupAddon>}
            </InputGroup>
          </div>
          {locked && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Lock className="size-3" />
              回复将通过「{account?.name}」以 {d.from} 发出（{account?.send_method === "smtp" ? "SMTP" : "Cloudflare"}），与原邮件收件地址一致
            </p>
          )}
          {!locked && !!account?.catch_all && (
            <p className="text-xs text-muted-foreground">Catch-all 账户：可将发件地址改为任意 @{domain(account.email)} 别名</p>
          )}

          <InputGroup>
            <InputGroupAddon><InputGroupText className="w-12 whitespace-nowrap">收件人</InputGroupText></InputGroupAddon>
            <InputGroupInput ref={toRef} value={d.to} onChange={set("to")} placeholder="a@example.com, 张三 <b@example.com>" />
            {!showCc && (
              <InputGroupAddon align="inline-end">
                <InputGroupButton size="xs" onClick={() => setShowCc(true)}>抄送/密送</InputGroupButton>
              </InputGroupAddon>
            )}
          </InputGroup>
          {showCc && (
            <>
              <InputGroup>
                <InputGroupAddon><InputGroupText className="w-12 whitespace-nowrap">抄送</InputGroupText></InputGroupAddon>
                <InputGroupInput value={d.cc} onChange={set("cc")} />
              </InputGroup>
              <InputGroup>
                <InputGroupAddon><InputGroupText className="w-12 whitespace-nowrap">密送</InputGroupText></InputGroupAddon>
                <InputGroupInput value={d.bcc} onChange={set("bcc")} />
              </InputGroup>
            </>
          )}
          <Input value={d.subject} onChange={set("subject")} placeholder="主题" />
        </div>

        {ai.enabled && (
          <div className="flex flex-wrap items-center gap-2">
            {replying ? (
              <Popover open={hintOpen} onOpenChange={setHintOpen}>
                <PopoverTrigger asChild>
                  <Button size="sm" variant="outline" disabled={!!aiBusy}>
                    {aiBusy === "generate" ? <Spinner /> : <Sparkles />}AI 生成回复
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-80">
                  <PopoverHeader>
                    <PopoverTitle>AI 生成回复</PopoverTitle>
                    <PopoverDescription>回复会使用原邮件的语言。要点可以用{ai.language}写，留空则自动拟稿。</PopoverDescription>
                  </PopoverHeader>
                  <Textarea
                    rows={3}
                    value={aiHint}
                    onChange={(e) => setAiHint(e.target.value)}
                    placeholder="例如：感谢询价，报价下周一发出"
                    className="mt-2"
                  />
                  <Button size="sm" className="mt-2 w-full" disabled={!!aiBusy} onClick={() => runAi("generate")}>
                    {aiBusy === "generate" && <Spinner />}生成
                  </Button>
                </PopoverContent>
              </Popover>
            ) : (
              <Popover open={hintOpen} onOpenChange={setHintOpen}>
                <PopoverTrigger asChild>
                  <Button size="sm" variant="outline" disabled={!!aiBusy}>
                    {aiBusy === "write" ? <Spinner /> : <PenLine />}
                    {init?.mode === "forward" ? "AI 写转发说明" : "AI 撰写"}
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-80">
                  <PopoverHeader>
                    <PopoverTitle>{init?.mode === "forward" ? "AI 写转发说明" : "AI 撰写邮件"}</PopoverTitle>
                    <PopoverDescription>
                      {init?.mode === "forward"
                        ? "AI 会参考被转发的邮件，要点留空则自动拟写。"
                        : "写下要点即可，主题为空时会一并生成。"}
                      当前正文会被替换，可撤销。
                    </PopoverDescription>
                  </PopoverHeader>
                  <Textarea
                    rows={4}
                    value={aiHint}
                    onChange={(e) => setAiHint(e.target.value)}
                    placeholder={
                      init?.mode === "forward"
                        ? "例如：请财务确认这笔付款"
                        : "例如：约李经理下周二下午开会，讨论 Q3 预算，请他确认时间"
                    }
                    className="mt-2"
                  />
                  <InputGroup className="mt-2">
                    <InputGroupAddon><InputGroupText className="whitespace-nowrap">语言</InputGroupText></InputGroupAddon>
                    <InputGroupInput value={aiLang} onChange={(e) => setAiLang(e.target.value)} placeholder={ai.language} />
                  </InputGroup>
                  <Button size="sm" className="mt-2 w-full" disabled={!!aiBusy} onClick={() => runCompose("write")}>
                    {aiBusy === "write" && <Spinner />}生成
                  </Button>
                </PopoverContent>
              </Popover>
            )}
            <Button size="sm" variant="outline" disabled={!!aiBusy} onClick={() => runCompose("polish")} title="修正错别字和语病，让表达更得体，保持原语言">
              {aiBusy === "polish" ? <Spinner /> : <WandSparkles />}润色
            </Button>
            {originalForeign && (
              <Button size="sm" variant="outline" disabled={!!aiBusy} onClick={() => runAi("convert")} title="把你用系统语言写的内容改写为原邮件语言">
                {aiBusy === "convert" ? <Spinner /> : <Languages />}转换为原邮件语言
              </Button>
            )}
            {undo !== null && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setD((prev) => ({ ...prev, ...undo }));
                  setUndo(null);
                }}
              >
                <Undo2 />撤销
              </Button>
            )}
            {originalForeign && (
              <span className="text-xs text-muted-foreground">原邮件不是{ai.language}，可用{ai.language}写好后一键转换</span>
            )}
          </div>
        )}

        <Textarea
          ref={bodyRef}
          value={d.body}
          onChange={set("body")}
          placeholder="正文"
          className="min-h-56 flex-1 resize-none font-sans leading-relaxed"
        />

        {d.quote && (
          <div className="flex flex-col gap-1">
            <Button variant="ghost" size="xs" className="w-fit text-muted-foreground" onClick={() => setShowQuote((v) => !v)}>
              {showQuote ? <ChevronUp /> : <ChevronDown />}
              {init?.mode === "forward" ? "转发的原邮件" : "引用的原邮件"}
            </Button>
            {showQuote && (
              <pre className="max-h-48 overflow-y-auto rounded-md border bg-muted/40 p-3 font-sans text-xs whitespace-pre-wrap text-muted-foreground">
                {d.quote.trim()}
              </pre>
            )}
          </div>
        )}

        {files.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {files.map((f, i) => (
              <Badge key={i} variant="secondary" className="h-7 gap-1 pr-1 font-normal">
                <Paperclip />
                <span className="max-w-48 truncate">{f.name}</span>
                <span className="text-muted-foreground">{fmtSize(f.size)}</span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="移除附件"
                  onClick={() => setFiles(files.filter((_, j) => j !== i))}
                >
                  <X />
                </Button>
              </Badge>
            ))}
          </div>
        )}

        <DialogFooter className="flex-row items-center sm:justify-between">
          <input
            ref={fileInput}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <Button variant="outline" onClick={() => fileInput.current?.click()}>
            <Paperclip />添加附件
          </Button>
          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-muted-foreground sm:inline">
              <Kbd>⌘</Kbd> + <Kbd>Enter</Kbd> 发送
            </span>
            <Button onClick={send} disabled={sending}>
              {sending ? <Spinner /> : <Send />}发送
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
