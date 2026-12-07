import { useState } from "react";
import { Languages, RefreshCw, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { AiState } from "@/components/mailbox";
import { api, errMsg, type MessageDetail, type Translation } from "@/lib/api";
import { isForeign } from "@/lib/lang";

export interface TranslationView {
  data: Translation | null;
  show: boolean;
}

/** 阅读区的 AI 工具条：摘要 + 翻译切换 */
export function AiToolbar({ m, ai, summary, setSummary, translation, setTranslation }: {
  m: MessageDetail;
  ai: AiState;
  summary: { text: string | null; open: boolean };
  setSummary: (s: { text: string | null; open: boolean }) => void;
  translation: TranslationView;
  setTranslation: (t: TranslationView) => void;
}) {
  const [busy, setBusy] = useState<"" | "summary" | "translate">("");
  const foreign = isForeign(`${m.subject}\n${m.body_text ?? ""}`, ai.language);

  async function runSummary(refresh = false) {
    if (summary.text && !refresh) return setSummary({ ...summary, open: !summary.open });
    setBusy("summary");
    try {
      const r = await api<{ summary: string }>("/ai/summary", { body: { message_id: m.id, refresh } });
      setSummary({ text: r.summary, open: true });
    } catch (e) {
      toast.error("摘要失败：" + errMsg(e));
    } finally {
      setBusy("");
    }
  }

  async function runTranslate() {
    if (translation.data) return setTranslation({ ...translation, show: !translation.show });
    setBusy("translate");
    try {
      const r = await api<Translation>("/ai/translate", { body: { message_id: m.id } });
      setTranslation({ data: r, show: true });
    } catch (e) {
      toast.error("翻译失败：" + errMsg(e));
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" disabled={!!busy} onClick={() => runSummary()}>
          {busy === "summary" ? <Spinner /> : <Sparkles />}
          {summary.open ? "收起摘要" : "AI 摘要"}
        </Button>
        <Button size="sm" variant={foreign && !translation.show ? "secondary" : "outline"} disabled={!!busy} onClick={runTranslate}>
          {busy === "translate" ? <Spinner /> : <Languages />}
          {translation.show ? "显示原文" : `翻译为${ai.language}`}
        </Button>
        {foreign && !translation.show && (
          <span className="text-xs text-muted-foreground">这封邮件不是{ai.language}</span>
        )}
      </div>

      {summary.open && summary.text && (
        <div className="relative rounded-lg border bg-muted/40 p-4 pr-16 text-sm">
          <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Sparkles className="size-3.5" />AI 摘要
          </div>
          <p className="leading-relaxed whitespace-pre-wrap">{summary.text}</p>
          <div className="absolute top-2 right-2 flex">
            <Button variant="ghost" size="icon-xs" aria-label="重新生成" title="重新生成" disabled={!!busy} onClick={() => runSummary(true)}>
              <RefreshCw className={busy === "summary" ? "animate-spin" : ""} />
            </Button>
            <Button variant="ghost" size="icon-xs" aria-label="收起" onClick={() => setSummary({ ...summary, open: false })}>
              <X />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
