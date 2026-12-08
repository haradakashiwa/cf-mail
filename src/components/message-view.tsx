import { useEffect, useRef, useState } from "react";
import {
  ArchiveRestore, ArrowLeft, Languages, Download, EllipsisVertical, FileText, Forward, ImageOff, Mail, MailMinus,
  Paperclip, Reply, ReplyAll, Star, Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { AiToolbar, type TranslationView } from "@/components/ai-panel";
import type { ComposeMode } from "@/components/compose-dialog";
import type { AiState } from "@/components/mailbox";
import { Confirm } from "@/components/confirm-button";
import { HtmlFrame } from "@/components/html-frame";
import { api, errMsg, type Account, type MessageDetail } from "@/lib/api";
import { fmtAddr, fmtDate, fmtSize, initials } from "@/lib/format";
import { cn } from "@/lib/utils";

interface Props {
  id: string | null;
  /** 外部改动后递增以重新加载详情 */
  version: number;
  accounts: Account[];
  ai: AiState;
  onBack: () => void;
  onOpen: (id: string) => void;
  onChanged: (closed: boolean) => void;
  onRead: () => void;
  onCompose: (mode: ComposeMode, message: MessageDetail) => void;
}

const SOURCE_LABEL = { cloudflare: "Cloudflare", imap: "IMAP", local: "本地发送" } as const;

function IconAction({ label, onClick, children, className }: {
  label: string; onClick?: () => void; children: React.ReactNode; className?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick} className={className}>{children}</Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function MessageView({ id, version, ai, onBack, onOpen, onChanged, onRead, onCompose }: Props) {
  const [m, setM] = useState<MessageDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [showImages, setShowImages] = useState(false);
  const [summary, setSummary] = useState<{ text: string | null; open: boolean }>({ text: null, open: false });
  const [translation, setTranslation] = useState<TranslationView>({ data: null, show: false });
  const seededId = useRef<string | null>(null);

  useEffect(() => setShowImages(false), [id]);

  useEffect(() => {
    if (!id) return setM(null);
    let cancelled = false;
    setLoading(true);
    api<MessageDetail>("/messages/" + id)
      .then((d) => {
        if (cancelled) return;
        if (seededId.current !== d.id) {
          // 切换邮件：用缓存的 AI 结果初始化（摘要直接展开，译文默认不显示）
          seededId.current = d.id;
          setSummary({ text: d.ai?.summary ?? null, open: !!d.ai?.summary });
          setTranslation({ data: d.ai?.translation ?? null, show: false });
        }
        setM(d);
        onRead();
      })
      .catch((e) => toast.error(errMsg(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, version]);

  if (!id) {
    return (
      <Empty className="h-full border-0">
        <EmptyHeader>
          <EmptyMedia variant="icon"><Mail /></EmptyMedia>
          <EmptyTitle>选择一封邮件</EmptyTitle>
          <EmptyDescription>从左侧列表中选择邮件查看内容</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  if (!m || (loading && m.id !== id)) {
    return <div className="flex h-full items-center justify-center"><Spinner className="size-6" /></div>;
  }

  async function run(fn: () => Promise<unknown>, msg?: string, closed = false) {
    try {
      await fn();
      if (msg) toast.success(msg);
      onChanged(closed);
    } catch (e) {
      toast.error(errMsg(e));
    }
  }

  const patch = (body: object) => api("/messages/" + m.id, { method: "PATCH", body });

  const toggleStar = () =>
    run(async () => {
      await patch({ starred: !m.starred });
      setM({ ...m, starred: m.starred ? 0 : 1 });
    });

  const inTrash = m.folder === "trash";
  const hasRemote = !!m.body_html && /(src|background)\s*=\s*["']?https?:|url\(\s*["']?https?:/i.test(m.body_html);
  const visibleAttachments = m.attachments
    .map((a, i) => ({ ...a, index: i }))
    .filter((a) => !(a.inline && a.contentId && m.body_html?.includes(a.contentId)));

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* 工具栏 */}
      <div className="flex items-center gap-1 border-b px-3 py-2">
        <Button variant="ghost" size="icon-sm" className="md:hidden" onClick={onBack} aria-label="返回"><ArrowLeft /></Button>
        <Button size="sm" onClick={() => onCompose("reply", m)}><Reply />回复</Button>
        <Button size="sm" variant="outline" onClick={() => onCompose("replyAll", m)} aria-label="全部回复">
          <ReplyAll /><span className="hidden sm:inline">全部回复</span>
        </Button>
        <Button size="sm" variant="outline" onClick={() => onCompose("forward", m)} aria-label="转发">
          <Forward /><span className="hidden sm:inline">转发</span>
        </Button>
        <div className="ml-auto flex items-center gap-0.5">
          <IconAction label={m.starred ? "取消星标" : "星标"} onClick={toggleStar}>
            <Star className={cn(m.starred && "fill-amber-400 text-amber-400")} />
          </IconAction>
          <IconAction label="标为未读" onClick={() => run(() => patch({ seen: false }), "已标为未读", true)}>
            <MailMinus />
          </IconAction>
          {inTrash ? (
            <>
              <IconAction label="恢复" onClick={() => run(() => patch({ folder: m.source === "local" ? "sent" : "inbox" }), "已恢复", true)}>
                <ArchiveRestore />
              </IconAction>
              <Confirm
                title="彻底删除这封邮件？"
                description="邮件及其原始文件将被永久删除，无法恢复。"
                action="彻底删除"
                onConfirm={() => run(() => api("/messages/" + m.id, { method: "DELETE" }), "已彻底删除", true)}
              >
                <Button variant="ghost" size="icon-sm" aria-label="彻底删除" className="text-destructive"><Trash2 /></Button>
              </Confirm>
            </>
          ) : (
            <IconAction label="删除" onClick={() => run(() => api("/messages/" + m.id, { method: "DELETE" }), "已移到垃圾箱", true)}>
              <Trash2 />
            </IconAction>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="更多"><EllipsisVertical /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild>
                <a href={`/api/messages/${m.id}/raw`}><FileText />下载原始邮件 (.eml)</a>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <article className="mx-auto flex max-w-4xl flex-col gap-5 p-6">
          <h2 className="text-xl font-semibold break-words">
            {(translation.show && translation.data?.subject) || m.subject || "(无主题)"}
          </h2>

          {/* 发件人信息 */}
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted font-medium">
              {initials(m.from_name || m.from_addr)}
            </div>
            <div className="min-w-0 flex-1 text-sm">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-medium">{m.from_name || m.from_addr}</span>
                {m.from_name && <span className="text-muted-foreground">&lt;{m.from_addr}&gt;</span>}
                <span className="ml-auto text-xs text-muted-foreground">{fmtDate(m.date, true)}</span>
              </div>
              <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-muted-foreground">
                <dt>收件人</dt><dd className="break-all">{m.to.map(fmtAddr).join(", ") || "-"}</dd>
                {m.cc.length > 0 && (<><dt>抄送</dt><dd className="break-all">{m.cc.map(fmtAddr).join(", ")}</dd></>)}
                {m.reply_to && (<><dt>回复至</dt><dd className="break-all">{m.reply_to}</dd></>)}
              </dl>
              {m.account && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <Badge variant="secondary">{m.account.name}</Badge>
                  <Badge variant="outline" className="font-normal">{m.delivered_to || m.account.email}</Badge>
                  <Badge variant="outline" className="font-normal">{SOURCE_LABEL[m.source]}</Badge>
                </div>
              )}
            </div>
          </div>

          {ai.enabled && (
            <AiToolbar
              m={m}
              ai={ai}
              summary={summary}
              setSummary={setSummary}
              translation={translation}
              setTranslation={setTranslation}
            />
          )}

          {/* 会话 */}
          {m.thread.length > 1 && (
            <div className="rounded-lg border">
              <div className="px-3 py-2 text-xs font-medium text-muted-foreground">会话 · {m.thread.length} 封</div>
              <Separator />
              <ul className="py-1">
                {m.thread.map((t) => (
                  <li key={t.id}>
                    <button
                      disabled={t.id === m.id}
                      onClick={() => onOpen(t.id)}
                      className={cn(
                        "flex w-full items-center gap-3 px-3 py-1.5 text-left text-sm hover:bg-muted/60 disabled:cursor-default",
                        t.id === m.id ? "font-medium" : "text-muted-foreground",
                      )}
                    >
                      <span className="w-24 shrink-0 truncate">{t.folder === "sent" ? "我" : t.from_name || t.from_addr}</span>
                      <span className="min-w-0 flex-1 truncate">{t.snippet}</span>
                      <span className="shrink-0 text-xs tabular-nums">{fmtDate(t.date)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* 远程图片提示 */}
          {hasRemote && !showImages && !translation.show && (
            <div className="flex items-center gap-3 rounded-lg border bg-muted/40 px-3 py-2 text-sm">
              <ImageOff className="size-4 text-muted-foreground" />
              <span className="flex-1 text-muted-foreground">为保护隐私，已阻止加载远程图片。</span>
              <Button size="xs" variant="outline" onClick={() => setShowImages(true)}>显示图片</Button>
            </div>
          )}

          {/* 正文 */}
          {translation.show && translation.data ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Languages className="size-3.5" />以下为 AI 翻译（{ai.language}），原文已保留
                <Button variant="link" size="xs" className="h-auto p-0" onClick={() => setTranslation({ ...translation, show: false })}>
                  显示原文
                </Button>
              </div>
              <pre className="font-sans text-sm leading-relaxed break-words whitespace-pre-wrap">{translation.data.body}</pre>
            </div>
          ) : m.body_html ? (
            <HtmlFrame html={m.body_html} allowRemote={showImages} />
          ) : (
            <pre className="font-sans text-sm leading-relaxed break-words whitespace-pre-wrap">{m.body_text}</pre>
          )}

          {/* 附件 */}
          {visibleAttachments.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-1.5 text-sm font-medium">
                <Paperclip className="size-4" />附件 ({visibleAttachments.length})
              </div>
              <div className="flex flex-wrap gap-2">
                {visibleAttachments.map((a) => (
                  <Button key={a.index} variant="outline" size="sm" asChild>
                    <a href={`/api/messages/${m.id}/attachments/${a.index}`}>
                      <Download />
                      <span className="max-w-48 truncate">{a.filename}</span>
                      <span className="text-muted-foreground">{fmtSize(a.size)}</span>
                    </a>
                  </Button>
                ))}
              </div>
            </div>
          )}
        </article>
      </ScrollArea>
    </div>
  );
}
