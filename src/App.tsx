import { useEffect, useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import { LoginPage } from "@/components/login-page";
import { Mailbox } from "@/components/mailbox";
import { api, ApiError, errMsg, onUnauthorized } from "@/lib/api";

type AuthState = "checking" | "in" | "out";

export default function App() {
  const [auth, setAuth] = useState<AuthState>("checking");
  const [error, setError] = useState("");

  useEffect(() => {
    onUnauthorized(() => setAuth("out"));
    api("/me")
      .then(() => setAuth("in"))
      .catch((e) => {
        if (!(e instanceof ApiError && e.status === 401)) setError(errMsg(e));
        setAuth("out");
      });
  }, []);

  if (auth === "checking") {
    return (
      <div className="flex h-svh items-center justify-center">
        <Spinner className="size-6" />
      </div>
    );
  }
  if (auth === "out") return <LoginPage initialError={error} onLogin={() => setAuth("in")} />;
  return <Mailbox onLogout={() => setAuth("out")} />;
}
