import { useEffect, useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import { LoginPage } from "@/components/login-page";
import { Mailbox } from "@/components/mailbox";
import { api, ApiError, errMsg, onUnauthorized } from "@/lib/api";

type AuthState = "checking" | "in" | "out" | "setup";

export default function App() {
  const [auth, setAuth] = useState<AuthState>("checking");
  const [error, setError] = useState("");

  useEffect(() => {
    // 未登录时再区分：是否还没设置过管理员密码
    const signedOut = () =>
      api<{ setup: boolean }>("/public/auth")
        .then((r) => setAuth(r.setup ? "setup" : "out"))
        .catch(() => setAuth("out"));
    onUnauthorized(signedOut);
    api("/me")
      .then(() => setAuth("in"))
      .catch((e) => {
        if (!(e instanceof ApiError && e.status === 401)) {
          setError(errMsg(e));
          setAuth("out");
        } else signedOut();
      });
  }, []);

  if (auth === "checking") {
    return (
      <div className="flex h-svh items-center justify-center">
        <Spinner className="size-6" />
      </div>
    );
  }
  if (auth === "out" || auth === "setup") {
    return <LoginPage key={auth} setup={auth === "setup"} initialError={error} onLogin={() => setAuth("in")} />;
  }
  return <Mailbox onLogout={() => setAuth("out")} />;
}
