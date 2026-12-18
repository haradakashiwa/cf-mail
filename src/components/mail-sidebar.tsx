import { Inbox, LogOut, MailOpen, Send, Settings, SlidersHorizontal, Sparkles, SquarePen, Star, Trash2, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { BrandMark } from "@/components/brand-mark";
import { ThemeToggle } from "@/components/theme-toggle";
import { useBranding } from "@/lib/branding";
import type { Account, Folder } from "@/lib/api";
import { cn } from "@/lib/utils";

export const FOLDERS: { id: Folder; label: string; icon: LucideIcon }[] = [
  { id: "inbox", label: "收件箱", icon: Inbox },
  { id: "unread", label: "未读", icon: MailOpen },
  { id: "starred", label: "星标", icon: Star },
  { id: "sent", label: "已发送", icon: Send },
  { id: "trash", label: "垃圾箱", icon: Trash2 },
];

interface Props {
  accounts: Account[];
  counts: Record<string, number>;
  folder: Folder;
  accountId: string;
  onFolder: (f: Folder) => void;
  onAccount: (id: string) => void;
  onCompose: () => void;
  onChat: () => void;
  chatActive: boolean;
  onSettings: () => void;
  onSystemSettings: () => void;
  onLogout: () => void;
  className?: string;
}

function NavItem({ active, icon: Icon, label, count, onClick, title }: {
  active: boolean; icon?: LucideIcon; label: string; count?: number; onClick: () => void; title?: string;
}) {
  return (
    <Button
      variant="ghost"
      title={title}
      onClick={onClick}
      className={cn("h-8 w-full justify-start gap-2 px-2 font-normal", active && "bg-muted font-medium text-foreground")}
    >
      {Icon && <Icon className="text-muted-foreground" />}
      <span className="truncate">{label}</span>
      {!!count && <Badge variant="secondary" className="ml-auto h-5 px-1.5 tabular-nums">{count}</Badge>}
    </Button>
  );
}

export function MailSidebar(p: Props) {
  const totalUnread = Object.values(p.counts).reduce((s, n) => s + n, 0);
  const { branding } = useBranding();
  return (
    <aside className={cn("flex h-full w-60 shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground", p.className)}>
      <div className="flex items-center gap-2 px-4 pt-4 pb-3">
        <BrandMark />
        <span className="truncate font-semibold" title={branding.name}>{branding.name}</span>
      </div>
      <div className="px-3 pb-3">
        <Button className="w-full" onClick={p.onCompose}>
          <SquarePen />写邮件
        </Button>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <nav className="flex flex-col gap-0.5 px-3">
          <NavItem active={p.chatActive} icon={Sparkles} label="AI 助手" onClick={p.onChat} />
          <Separator className="my-2" />
          {FOLDERS.map((f) => (
            <NavItem
              key={f.id}
              active={!p.chatActive && p.folder === f.id}
              icon={f.icon}
              label={f.label}
              count={f.id === "inbox" ? (p.accountId ? p.counts[p.accountId] : totalUnread) : undefined}
              onClick={() => p.onFolder(f.id)}
            />
          ))}
        </nav>
        <Separator className="my-3" />
        <div className="px-5 pb-1 text-xs font-medium text-muted-foreground">账户</div>
        <nav className="flex flex-col gap-0.5 px-3 pb-3">
          <NavItem active={p.accountId === ""} label="全部账户" count={totalUnread} onClick={() => p.onAccount("")} />
          {p.accounts.map((a) => (
            <NavItem
              key={a.id}
              active={p.accountId === a.id}
              label={a.name}
              title={a.email}
              count={p.counts[a.id]}
              onClick={() => p.onAccount(a.id)}
            />
          ))}
          {!p.accounts.length && (
            <Button variant="link" size="sm" className="justify-start px-2" onClick={p.onSettings}>
              + 添加邮件来源
            </Button>
          )}
        </nav>
      </ScrollArea>
      <div className="flex flex-col gap-0.5 border-t p-2">
        <Button variant="ghost" size="sm" className="justify-start" onClick={p.onSettings}>
          <Settings />账户设置
        </Button>
        <Button variant="ghost" size="sm" className="justify-start" onClick={p.onSystemSettings}>
          <SlidersHorizontal />系统设置
        </Button>
      </div>
      <div className="flex items-center gap-1 border-t p-2">
        <span className="flex-1" />
        <ThemeToggle />
        <Button variant="ghost" size="icon-sm" onClick={p.onLogout} aria-label="退出登录" title="退出登录">
          <LogOut />
        </Button>
      </div>
    </aside>
  );
}
