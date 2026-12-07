import { useEffect, useMemo, useRef } from "react";

/** 在无脚本沙箱 iframe 中渲染 HTML 邮件；默认通过 CSP 阻止远程资源（防追踪） */
export function HtmlFrame({ html, allowRemote }: { html: string; allowRemote: boolean }) {
  const ref = useRef<HTMLIFrameElement>(null);

  const srcDoc = useMemo(() => {
    const remote = allowRemote ? " https: http:" : "";
    const csp = [
      "default-src 'none'",
      `style-src 'unsafe-inline'${remote}`,
      `img-src data:${remote}`,
      `font-src data:${remote}`,
    ].join("; ");
    const clean = html.replace(/<meta[^>]*http-equiv[^>]*>/gi, "").replace(/<script[\s\S]*?<\/script>/gi, "");
    return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<base target="_blank">
<style>html{color-scheme:light}body{margin:0;padding:20px 24px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC",sans-serif;font-size:14px;line-height:1.6;color:#1d2129;background:#fff;overflow-wrap:anywhere}img{max-width:100%;height:auto}pre{white-space:pre-wrap}</style>
</head><body>${clean}</body></html>`;
  }, [html, allowRemote]);

  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    let observer: ResizeObserver | undefined;
    const fit = () => {
      const doc = frame.contentDocument;
      if (!doc?.documentElement) return;
      frame.style.height = doc.documentElement.scrollHeight + "px";
      observer?.disconnect();
      observer = new ResizeObserver(() => (frame.style.height = doc.documentElement.scrollHeight + "px"));
      observer.observe(doc.body);
    };
    frame.addEventListener("load", fit);
    return () => {
      frame.removeEventListener("load", fit);
      observer?.disconnect();
    };
  }, [srcDoc]);

  return (
    <iframe
      ref={ref}
      title="邮件内容"
      srcDoc={srcDoc}
      // 不给 allow-scripts；allow-same-origin 仅用于读取高度
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      referrerPolicy="no-referrer"
      className="block min-h-48 w-full rounded-lg border bg-white"
    />
  );
}
