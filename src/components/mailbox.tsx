import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ChatPage } from "@/components/chat-page";
import { ComposeDialog, type ComposeInit } from "@/components/compose-dialog";
import { MailSidebar } from "@/components/mail-sidebar";
import { MessageList } from "@/components/message-list";
import { MessageView } from "@/components/message-view";
import { SettingsDialog } from "@/components/settings-dialog";
import { SystemSettingsDialog } from "@/components/system-settings-dialog";
import { api, errMsg, type Account, type Folder, type SystemSettings } from "@/lib/api";

export interface AiState {
  enabled: boolean;
  language: string;
}
import { cn } from "@/lib/utils";

export function Mailbox({ onLogout }: { onLogout: () => void }) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [folder, setFolder] = useState<Folder>("inbox");
  const [accountId, setAccountId] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [listVersion, setListVersion] = useState(0);
  const [viewVersion, setViewVersion] = useState(0);
  const [compose, setCompose] = useState<ComposeInit | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [systemOpen, setSystemOpen] = useState(false);
  const [view, setView] = useState<"mail" | "chat">(() => (location.hash === "#chat" ? "chat" : "mail"));
  const [ai, setAi] = useState<AiState>({ enabled: false, language: "简体中文" });

  const applySystem = useCallback((s: SystemSettings) => {
    setAi({ enabled: !!s.ai.provider, language: s.ai.language });
  }, []);

  const loadMeta = useCallback(async () => {
    try {
      const [a, c] = await Promise.all([api<Account[]>("/accounts"), api<Record<string, number>>("/counts")]);
      setAccounts(a);
      setCounts(c);
    } catch (e) {
      toast.error(errMsg(e));
    }
  }, []);

  const refreshAll = useCallback(() => {
    loadMeta();
    setListVersion((v) => v + 1);
  }, [loadMeta]);

  useEffect(() => {
    api<SystemSettings>("/settings").then(applySystem).catch(() => {});
  }, [applySystem]);

  useEffect(() => {
    loadMeta();
    const t = setInterval(() => document.visibilityState === "visible" && refreshAll(), 60_000);
    return () => clearInterval(t);
  }, [loadMeta, refreshAll]);

  function openCompose(init: Omit<ComposeInit, "defaultAccountId"> = { mode: "new" }) {
    if (!accounts.length) {
      toast.error("请先在“账户设置”中添加邮件来源");
      setSettingsOpen(true);
      return;
    }
    setCompose({ ...init, defaultAccountId: accountId || accounts[0].id });
  }

  // 视图与地址栏 #chat 同步，支持浏览器前进后退
  useEffect(() => {
    const onHash = () => setView(location.hash === "#chat" ? "chat" : "mail");
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  function go(v: "mail" | "chat") {
    if (v === view) return;
    if (v === "chat") location.hash = "chat";
    else history.pushState(null, "", location.pathname + location.search);
    setView(v);
  }

  async function logout() {
    await api("/logout", { method: "POST" }).catch(() => {});
    onLogout();
  }

  return (
    <div className="flex h-svh overflow-hidden">
      <MailSidebar
        className="hidden lg:flex"
        accounts={accounts}
        counts={counts}
        folder={folder}
        accountId={accountId}
        chatActive={view === "chat"}
        onFolder={(f) => { setFolder(f); setSelectedId(null); go("mail"); }}
        onAccount={(id) => { setAccountId(id); setSelectedId(null); }}
        onCompose={() => openCompose()}
        onChat={() => go("chat")}
        onSettings={() => setSettingsOpen(true)}
        onSystemSettings={() => setSystemOpen(true)}
        onLogout={logout}
      />
      <MessageList
        className={cn("w-full md:w-[360px] md:shrink-0", (selectedId || view === "chat") && "hidden", selectedId && view === "mail" && "md:flex")}
        accounts={accounts}
        counts={counts}
        folder={folder}
        accountId={accountId}
        version={listVersion}
        selectedId={selectedId}
        onSelect={setSelectedId}
        onRefresh={refreshAll}
        onFolder={(f) => { setFolder(f); setSelectedId(null); }}
        onAccount={(id) => { setAccountId(id); setSelectedId(null); }}
        onCompose={() => openCompose()}
        onChat={() => go("chat")}
        onSettings={() => setSettingsOpen(true)}
        onSystemSettings={() => setSystemOpen(true)}
        onItemChanged={(id, change) => {
          loadMeta();
          if (id !== selectedId) return;
          // 当前打开的邮件：被移走或标为未读则关闭（重新打开会自动标为已读），否则刷新详情
          if (change.removed || change.unread) setSelectedId(null);
          else setViewVersion((v) => v + 1);
        }}
      />
      <main className={cn("min-w-0 flex-1 border-l", (!selectedId || view === "chat") && "hidden", !selectedId && view === "mail" && "md:block")}>
        <MessageView
          id={selectedId}
          version={viewVersion}
          accounts={accounts}
          ai={ai}
          onBack={() => setSelectedId(null)}
          onOpen={setSelectedId}
          onChanged={(closed) => {
            if (closed) setSelectedId(null);
            refreshAll();
          }}
          onRead={loadMeta}
          onCompose={(mode, message) => openCompose({ mode, message })}
        />
      </main>

      <ChatPage
        className={cn("min-w-0 flex-1", view !== "chat" && "hidden")}
        active={view === "chat"}
        onBack={() => go("mail")}
        accounts={accounts}
        accountId={accountId}
        ai={ai}
        onAccount={(id) => { setAccountId(id); setSelectedId(null); }}
        onOpenMessage={(id) => { setSelectedId(id); go("mail"); }}
        onSent={refreshAll}
        onSystemSettings={() => setSystemOpen(true)}
      />
      <ComposeDialog
        init={compose}
        accounts={accounts}
        ai={ai}
        onClose={() => setCompose(null)}
        onSent={() => {
          setCompose(null);
          refreshAll();
        }}
      />
      <SystemSettingsDialog open={systemOpen} onOpenChange={setSystemOpen} onChanged={applySystem} />
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} accounts={accounts} onChanged={refreshAll} />
    </div>
  );
}
