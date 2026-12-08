import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { BrandMark } from "@/components/brand-mark";
import { api, errMsg } from "@/lib/api";
import { useBranding } from "@/lib/branding";

const MIN_PW = 8;

export function LoginPage({ onLogin, initialError, setup = false }: {
  onLogin: () => void;
  initialError?: string;
  /** 首次使用：设置管理员密码 */
  setup?: boolean;
}) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState(initialError ?? "");
  const [loading, setLoading] = useState(false);
  const { branding } = useBranding();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (setup) {
      if (password.length < MIN_PW) return setError(`密码至少 ${MIN_PW} 位`);
      if (password !== confirm) return setError("两次输入的密码不一致");
    }
    setLoading(true);
    try {
      await api(setup ? "/setup" : "/login", { body: { password } });
      onLogin();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-svh items-center justify-center bg-muted/40 p-6">
      <Card className="w-full max-w-sm">
        <CardHeader className="text-center">
          <BrandMark className="mx-auto mb-2 size-10 rounded-xl" />
          <CardTitle className="text-xl">{branding.name}</CardTitle>
          <CardDescription>{setup ? "首次使用，请设置管理员密码" : "多来源邮件管理"}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit}>
            <FieldGroup>
              <Field data-invalid={!!error || undefined}>
                <FieldLabel htmlFor="password">{setup ? "新密码" : "管理员密码"}</FieldLabel>
                <Input
                  id="password"
                  type="password"
                  autoFocus
                  autoComplete={setup ? "new-password" : "current-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-invalid={!!error || undefined}
                  required
                />
                {setup && <FieldDescription>至少 {MIN_PW} 位。之后可在「系统设置」中修改。</FieldDescription>}
                {!setup && error && <FieldError>{error}</FieldError>}
              </Field>
              {setup && (
                <Field data-invalid={!!error || undefined}>
                  <FieldLabel htmlFor="confirm">确认密码</FieldLabel>
                  <Input
                    id="confirm"
                    type="password"
                    autoComplete="new-password"
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    aria-invalid={!!error || undefined}
                    required
                  />
                  {error && <FieldError>{error}</FieldError>}
                </Field>
              )}
              <Button type="submit" disabled={loading} className="w-full">
                {loading && <Spinner />}
                {setup ? "设置密码并进入" : "登录"}
              </Button>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
