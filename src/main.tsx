import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import App from "./App";
import { BrandingProvider } from "@/lib/branding";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <TooltipProvider delayDuration={300}>
        <BrandingProvider>
          <App />
        </BrandingProvider>
        <Toaster position="bottom-center" richColors />
      </TooltipProvider>
    </ThemeProvider>
  </StrictMode>,
);
