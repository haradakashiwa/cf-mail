import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ChatPanel } from "@/components/chat-panel";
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
  const [chatOpen, setChatOpen] = useState(false);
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

  async function logout() {
    await api("/logout", { method: "POST" }).catch(() => {});
    onLogout();
  }

  return (
    <div className={cn("flex h-svh overflow-hidden transition-[padding]", chatOpen && "sm:pr-[420px]")}>
      <MailSidebar
        className="hidden lg:flex"
        accounts={accounts}
        counts={counts}
        folder={folder}
        accountId={accountId}
        onFolder={(f) => { setFolder(f); setSelectedId(null); }}
        onAccount={(id) => { setAccountId(id); setSelectedId(null); }}
        onCompose={() => openCompose()}
        onChat={() => setChatOpen((v) => !v)}
        onSettings={() => setSettingsOpen(true)}
        onSystemSettings={() => setSystemOpen(true)}
        onLogout={logout}
      />
      <MessageList
        className={cn("w-full md:w-[360px] md:shrink-0", selectedId && "hidden md:flex")}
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
        onChat={() => setChatOpen((v) => !v)}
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
      <main className={cn("min-w-0 flex-1 border-l", !selectedId && "hidden md:block")}>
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

      <ChatPanel
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        accounts={accounts}
        accountId={accountId}
        ai={ai}
        onAccount={(id) => { setAccountId(id); setSelectedId(null); }}
        onOpenMessage={(id) => {
          setSelectedId(id);
          // 小屏上面板会盖住阅读区
          if (window.matchMedia("(max-width: 639px)").matches) setChatOpen(false);
        }}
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
