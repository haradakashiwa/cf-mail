import { useEffect, useRef, useState } from "react";
import {
  ArchiveRestore, Inbox, Mail, MailOpen, Menu, Paperclip, RefreshCw, Search, Settings, SlidersHorizontal, Sparkles, SquarePen, Star, StarOff, Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Spinner } from "@/components/ui/spinner";
import { FOLDERS } from "@/components/mail-sidebar";
import { api, errMsg, type Account, type Folder, type MessageSummary } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";

interface Props {
  accounts: Account[];
  counts: Record<string, number>;
  folder: Folder;
  accountId: string;
  version: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onRefresh: () => void;
  onFolder: (f: Folder) => void;
  onAccount: (id: string) => void;
  onCompose: () => void;
  onChat: () => void;
  onSettings: () => void;
  onSystemSettings: () => void;
  /** 右键操作改动了某封邮件：removed = 已移出当前列表；unread = 被标为未读 */
  onItemChanged: (id: string, change: { removed?: boolean; unread?: boolean }) => void;
  className?: string;
}

type Patch = { seen?: boolean; starred?: boolean; folder?: string };

export function MessageList(p: Props) {
  const [items, setItems] = useState<MessageSummary[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const reqId = useRef(0);
  const [pendingDelete, setPendingDelete] = useState<MessageSummary | null>(null);

  // 搜索防抖
  useEffect(() => {
    const t = setTimeout(() => setQuery(input.trim()), 300);
    return () => clearTimeout(t);
  }, [input]);

  async function load(more: boolean) {
    const id = ++reqId.current;
    const params = new URLSearchParams({ folder: p.folder });
    if (p.accountId) params.set("account", p.accountId);
    if (query) params.set("q", query);
    if (more && cursor) params.set("cursor", cursor);
    more ? setLoadingMore(true) : setLoading(true);
    try {
      const data = await api<{ items: MessageSummary[]; nextCursor: string | null }>("/messages?" + params);
      if (id !== reqId.current) return; // 丢弃过期请求
      setItems((prev) => (more ? [...prev, ...data.items] : data.items));
      setCursor(data.nextCursor);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      if (id === reqId.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }

  useEffect(() => {
    load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.folder, p.accountId, query, p.version]);

  function select(id: string) {
    setItems((prev) => prev.map((m) => (m.id === id ? { ...m, seen: 1 } : m)));
    p.onSelect(id);
  }

  /** 是否仍属于当前文件夹视图 */
  function inView(m: MessageSummary): boolean {
    if (p.folder === "starred") return !!m.starred && m.folder !== "trash";
    if (p.folder === "unread") return !m.seen && m.folder === "inbox";
    return m.folder === p.folder;
  }

  /** 本地更新列表，返回该邮件是否已移出当前视图 */
  function applyLocal(id: string, patch: Patch | "deleted"): boolean {
    const m = items.find((x) => x.id === id);
    if (!m) return false;
    const next: MessageSummary | null =
      patch === "deleted"
        ? null
        : {
            ...m,
            ...(patch.seen !== undefined && { seen: patch.seen ? 1 : 0 }),
            ...(patch.starred !== undefined && { starred: patch.starred ? 1 : 0 }),
            ...(patch.folder && { folder: patch.folder }),
          };
    const keep = !!next && inView(next);
    setItems((prev) => (keep ? prev.map((x) => (x.id === id ? next! : x)) : prev.filter((x) => x.id !== id)));
    return !keep;
  }

  async function update(m: MessageSummary, patch: Patch, msg?: string) {
    try {
      await api("/messages/" + m.id, { method: "PATCH", body: patch });
      const removed = applyLocal(m.id, patch);
      p.onItemChanged(m.id, { removed, unread: patch.seen === false });
      if (msg) toast.success(msg);
    } catch (e) {
      toast.error(errMsg(e));
    }
  }

  async function remove(m: MessageSummary) {
    try {
      await api("/messages/" + m.id, { method: "DELETE" });
      applyLocal(m.id, "deleted");
      p.onItemChanged(m.id, { removed: true });
      toast.success(m.folder === "trash" ? "已彻底删除" : "已移到垃圾箱");
    } catch (e) {
      toast.error(errMsg(e));
    }
  }

  const accName = (id: string) => p.accounts.find((a) => a.id === id)?.name;
  const folderLabel = FOLDERS.find((f) => f.id === p.folder)?.label;
  const title = p.accountId ? `${folderLabel} · ${accName(p.accountId) ?? ""}` : folderLabel;

  return (
    <section className={cn("flex h-full min-h-0 flex-col bg-background", p.className)}>
      <header className="flex flex-col gap-2 border-b p-3">
        <div className="flex items-center gap-1">
          {/* 小屏导航 */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" className="lg:hidden" aria-label="菜单"><Menu /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56">
              <DropdownMenuItem onClick={p.onCompose}><SquarePen />写邮件</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>文件夹</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={p.folder} onValueChange={(v) => p.onFolder(v as Folder)}>
                {FOLDERS.map((f) => <DropdownMenuRadioItem key={f.id} value={f.id}>{f.label}</DropdownMenuRadioItem>)}
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>账户</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={p.accountId} onValueChange={p.onAccount}>
                <DropdownMenuRadioItem value="">全部账户</DropdownMenuRadioItem>
                {p.accounts.map((a) => (
                  <DropdownMenuRadioItem key={a.id} value={a.id}>
                    {a.name}
                    {!!p.counts[a.id] && <span className="ml-auto text-xs text-muted-foreground">{p.counts[a.id]}</span>}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={p.onSettings}><Settings />账户设置</DropdownMenuItem>
              <DropdownMenuItem onClick={p.onSystemSettings}><SlidersHorizontal />系统设置</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <h1 className="truncate text-base font-semibold">{title}</h1>
          <Button variant="ghost" size="icon-sm" className="ml-auto lg:hidden" onClick={p.onChat} aria-label="AI 助手" title="AI 助手">
            <Sparkles />
          </Button>
          <Button variant="ghost" size="icon-sm" className="lg:ml-auto" onClick={p.onRefresh} aria-label="刷新" title="刷新">
            <RefreshCw className={cn(loading && "animate-spin")} />
          </Button>
        </div>
        <InputGroup>
          <InputGroupAddon><Search /></InputGroupAddon>
          <InputGroupInput placeholder="搜索主题、发件人、内容…" value={input} onChange={(e) => setInput(e.target.value)} />
        </InputGroup>
      </header>

      <ScrollArea className="min-h-0 flex-1">
        {!loading && !items.length ? (
          <Empty className="mt-10 border-0">
            <EmptyHeader>
              <EmptyMedia variant="icon"><Inbox /></EmptyMedia>
              <EmptyTitle>没有邮件</EmptyTitle>
              <EmptyDescription>{query ? "换个关键词试试" : "这里还是空的"}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="flex flex-col">
            {items.map((m) => (
              <li key={m.id}>
              <ContextMenu>
                <ContextMenuTrigger asChild>
                  <MessageItem
                    m={m}
                    active={m.id === p.selectedId}
                    accountName={!p.accountId ? accName(m.account_id) : undefined}
                    onClick={() => select(m.id)}
                  />
                </ContextMenuTrigger>
                <ContextMenuContent className="w-44">
                  <ContextMenuItem onSelect={() => select(m.id)}><Mail />打开</ContextMenuItem>
                  <ContextMenuSeparator />
                  {m.seen ? (
                    <ContextMenuItem onSelect={() => update(m, { seen: false })}><MailOpen />标为未读</ContextMenuItem>
                  ) : (
                    <ContextMenuItem onSelect={() => update(m, { seen: true })}><MailOpen />标为已读</ContextMenuItem>
                  )}
                  {m.starred ? (
                    <ContextMenuItem onSelect={() => update(m, { starred: false })}><StarOff />取消星标</ContextMenuItem>
                  ) : (
                    <ContextMenuItem onSelect={() => update(m, { starred: true })}><Star />添加星标</ContextMenuItem>
                  )}
                  <ContextMenuSeparator />
                  {m.folder === "trash" ? (
                    <>
                      <ContextMenuItem onSelect={() => update(m, { folder: m.source === "local" ? "sent" : "inbox" }, "已恢复")}>
                        <ArchiveRestore />恢复
                      </ContextMenuItem>
                      <ContextMenuItem variant="destructive" onSelect={() => setPendingDelete(m)}>
                        <Trash2 />彻底删除
                      </ContextMenuItem>
                    </>
                  ) : (
                    <ContextMenuItem variant="destructive" onSelect={() => remove(m)}>
                      <Trash2 />移到垃圾箱
                    </ContextMenuItem>
                  )}
                </ContextMenuContent>
              </ContextMenu>
              </li>
            ))}
          </ul>
        )}
        {cursor && (
          <div className="p-3">
            <Button variant="outline" className="w-full" disabled={loadingMore} onClick={() => load(true)}>
              {loadingMore && <Spinner />}加载更多
            </Button>
          </div>
        )}
      </ScrollArea>

      <AlertDialog open={!!pendingDelete} onOpenChange={(o) => !o && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>彻底删除这封邮件？</AlertDialogTitle>
            <AlertDialogDescription>「{pendingDelete?.subject || "(无主题)"}」将被永久删除，无法恢复。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => pendingDelete && remove(pendingDelete)}>
              彻底删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

/** 需要把 ContextMenuTrigger 传入的 props / ref 透传给 button */
function MessageItem({ m, active, accountName, className, ...rest }: React.ComponentProps<"button"> & {
  m: MessageSummary; active: boolean; accountName?: string;
}) {
  const sent = m.folder === "sent";
  const who = sent
    ? "发给：" + (m.to.map((a) => a.name || a.email).join(", ") || "-")
    : m.from_name || m.from_addr;
  const unread = !m.seen;
  return (
      <button
        {...rest}
        className={cn(
          "flex w-full flex-col gap-1 border-b px-4 py-3 text-left transition-colors hover:bg-muted/60",
          "data-[state=open]:bg-muted/80",
          active && "bg-muted shadow-[inset_3px_0_0_var(--primary)]",
          className,
        )}
      >
        <div className="flex w-full items-center gap-2">
          {unread && <span className="size-2 shrink-0 rounded-full bg-primary" aria-label="未读" />}
          <span className={cn("truncate text-sm", unread ? "font-semibold" : "text-foreground/90")}>{who}</span>
          <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">{fmtDate(m.date)}</span>
        </div>
        <div className="flex w-full items-center gap-1.5">
          {!!m.starred && <Star className="size-3.5 shrink-0 fill-amber-400 text-amber-400" />}
          <span className={cn("truncate text-sm", unread && "font-medium")}>{m.subject || "(无主题)"}</span>
        </div>
        <p className="line-clamp-2 text-xs text-muted-foreground">{m.snippet}</p>
        {(accountName || !!m.has_attachments) && (
          <div className="flex gap-1.5">
            {accountName && <Badge variant="outline" className="h-5 px-1.5 text-[11px] font-normal">{accountName}</Badge>}
            {!!m.has_attachments && (
              <Badge variant="outline" className="h-5 px-1.5 text-[11px] font-normal"><Paperclip />附件</Badge>
            )}
          </div>
        )}
      </button>
  );
}
