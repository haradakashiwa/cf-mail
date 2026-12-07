import { Conn, type Security } from "./net";
import { bytesToBase64, utf8 } from "./util";

export interface SmtpConfig {
  host: string;
  port: number;
  security: Security;
  user: string;
  pass: string;
}

interface Reply {
  code: number;
  lines: string[];
}

async function readReply(c: Conn): Promise<Reply> {
  const lines: string[] = [];
  for (;;) {
    const line = await c.readLine();
    lines.push(line.slice(4));
    if (line.length < 4 || line[3] !== "-") return { code: parseInt(line.slice(0, 3), 10), lines };
  }
}

async function cmd(c: Conn, line: string, expect: number[], label = line.split(" ")[0]): Promise<Reply> {
  await c.write(line + "\r\n");
  const r = await readReply(c);
  if (!expect.includes(r.code)) throw new Error(`SMTP ${label} failed: ${r.code} ${r.lines.join(" ")}`);
  return r;
}

async function hello(c: Conn): Promise<string[]> {
  const r = await cmd(c, "EHLO cf-mail.workers.dev", [250], "EHLO");
  return r.lines.map((l) => l.toUpperCase());
}

async function openSession(cfg: SmtpConfig): Promise<Conn> {
  if (cfg.port === 25) throw new Error("Cloudflare Workers 禁止出站 25 端口，请使用 465 (TLS) 或 587 (STARTTLS)");
  let c = await Conn.open(cfg.host, cfg.port, cfg.security);
  try {
    const greet = await readReply(c);
    if (greet.code !== 220) throw new Error(`SMTP greeting: ${greet.code} ${greet.lines.join(" ")}`);
    let ext = await hello(c);
    if (cfg.security === "starttls") {
      await cmd(c, "STARTTLS", [220]);
      c = c.upgrade();
      ext = await hello(c);
    }
    if (cfg.user) {
      const auth = ext.find((l) => l.startsWith("AUTH")) ?? "";
      if (auth.includes("PLAIN") || !auth.includes("LOGIN")) {
        const token = bytesToBase64(utf8(`\0${cfg.user}\0${cfg.pass}`));
        await cmd(c, `AUTH PLAIN ${token}`, [235], "AUTH");
      } else {
        await cmd(c, "AUTH LOGIN", [334], "AUTH");
        await cmd(c, bytesToBase64(utf8(cfg.user)), [334], "AUTH(user)");
        await cmd(c, bytesToBase64(utf8(cfg.pass)), [235], "AUTH(pass)");
      }
    }
    return c;
  } catch (e) {
    await c.close();
    throw e;
  }
}

/** 仅验证连接与认证 */
export async function smtpVerify(cfg: SmtpConfig): Promise<void> {
  const c = await openSession(cfg);
  await cmd(c, "QUIT", [221]).catch(() => {});
  await c.close();
}

export async function smtpSend(cfg: SmtpConfig, envelopeFrom: string, rcpts: string[], rawMime: string): Promise<void> {
  const c = await openSession(cfg);
  try {
    await cmd(c, `MAIL FROM:<${envelopeFrom}>`, [250], "MAIL FROM");
    for (const r of rcpts) await cmd(c, `RCPT TO:<${r}>`, [250, 251], `RCPT TO <${r}>`);
    await cmd(c, "DATA", [354]);
    // 点填充（dot-stuffing）
    const data = rawMime.replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..");
    await c.write(data + (data.endsWith("\r\n") ? "" : "\r\n") + ".\r\n");
    const r = await readReply(c);
    if (r.code !== 250) throw new Error(`SMTP DATA rejected: ${r.code} ${r.lines.join(" ")}`);
    await cmd(c, "QUIT", [221]).catch(() => {});
  } finally {
    await c.close();
  }
}
