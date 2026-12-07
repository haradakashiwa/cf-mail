import { createContext, useCallback, useContext, useEffect, useState } from "react";

export interface Branding {
  name: string;
  logo: string | null;
}

const DEFAULT: Branding = { name: "CF Mail", logo: null };

const Ctx = createContext<{ branding: Branding; reload: () => Promise<void> }>({
  branding: DEFAULT,
  reload: async () => {},
});

function applyToDocument(b: Branding) {
  document.title = b.name;
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    document.head.append(link);
  }
  link.href = b.logo ?? "/favicon.svg";
}

export function BrandingProvider({ children }: { children: React.ReactNode }) {
  const [branding, setBranding] = useState<Branding>(DEFAULT);

  const reload = useCallback(async () => {
    try {
      const res = await fetch("/api/public/branding");
      if (res.ok) setBranding(await res.json());
    } catch {
      /* 保持默认 */
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  useEffect(() => applyToDocument(branding), [branding]);

  return <Ctx.Provider value={{ branding, reload }}>{children}</Ctx.Provider>;
}

export const useBranding = () => useContext(Ctx);
