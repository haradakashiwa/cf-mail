import { Mail } from "lucide-react";
import { useBranding } from "@/lib/branding";
import { cn } from "@/lib/utils";

/** 系统 Logo：未上传时显示默认图标 */
export function BrandMark({ className }: { className?: string }) {
  const { branding } = useBranding();
  if (branding.logo) {
    return <img src={branding.logo} alt="" className={cn("size-8 shrink-0 rounded-lg object-contain", className)} />;
  }
  return (
    <div className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg bg-orange-500 text-white", className)}>
      <Mail className="size-1/2" />
    </div>
  );
}
