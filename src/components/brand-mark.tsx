import { Mail } from "lucide-react";
import { useBranding } from "@/lib/branding";
import { cn } from "@/lib/utils";

/** 系统 Logo：未上传时显示默认图标 */
export function BrandMark({ className }: { className?: string }) {
  const { branding } = useBranding();
  if (branding.logo) {
    return <img src={branding.logo} alt="" className={cn("size-7 shrink-0 rounded-md object-contain", className)} />;
  }
  return (
    <div className={cn("flex size-7 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground", className)}>
      <Mail className="size-[60%]" />
    </div>
  );
}
