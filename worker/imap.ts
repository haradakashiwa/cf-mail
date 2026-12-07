import { Conn, type Security } from "./net";

export interface ImapConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
}

interface Untagged {
  text: string;
  literals: Uint8Array[];
}

const quote = (s: string) => `"${s.replace(/[\\"]/g, "\\$&")}"`;

/** 极简 IMAP4rev1 客户端：LOGIN / SELECT / UID SEARCH / UID FETCH */
export class ImapClient {
  private tag = 0;
  private constructor(private c: Conn) {}

  static async connect(cfg: ImapConfig): Promise<ImapClient> {
    const security: Security = cfg.port === 143 ? "starttls" : "tls";
    let c = await Conn.open(cfg.host, cfg.port, security);
    const greet = await c.readLine();
    if (!greet.startsWith("* OK") && !greet.startsWith("* PREAUTH")) throw new Error(`IMAP greeting: ${greet}`);
    let client = new ImapClient(c);
    if (security === "starttls") {
      await client.run("STARTTLS");
      c = c.upgrade();
      client = new ImapClient(c);
    }
    await client.run(`LOGIN ${quote(cfg.user)} ${quote(cfg.pass)}`, "LOGIN");
    return client;
  }

  async run(command: string, label = command): Promise<Untagged[]> {
    const tag = `A${++this.tag}`;
    await this.c.write(`${tag} ${command}\r\n`);
    const out: Untagged[] = [];
    for (;;) {
      let line = await this.c.readLine();
      if (line.startsWith(tag + " ")) {
        const status = line.slice(tag.length + 1);
        if (!status.startsWith("OK")) throw new Error(`IMAP ${label}: ${status}`);
        return out;
      }
      const item: Untagged = { text: "", literals: [] };
      // 处理 {n} 字面量（可能多个）
      for (;;) {
        const m = line.match(/\{(\d+)\}$/);
        if (!m) {
          item.text += line;
          break;
        }
        item.text += line;
        item.literals.push(await this.c.readBytes(Number(m[1])));
        line = await this.c.readLine();
      }
      out.push(item);
    }
  }

  async select(mailbox = "INBOX"): Promise<{ uidValidity: number }> {
    const res = await this.run(`SELECT ${quote(mailbox)}`);
    const v = res.map((r) => r.text.match(/UIDVALIDITY (\d+)/i)).find(Boolean);
    return { uidValidity: v ? Number(v[1]) : 0 };
  }

  async searchUids(criteria: string): Promise<number[]> {
    const res = await this.run(`UID SEARCH ${criteria}`);
    const uids: number[] = [];
    for (const r of res) {
      const m = r.text.match(/^\* SEARCH(.*)$/i);
      if (m) uids.push(...m[1].trim().split(/\s+/).filter(Boolean).map(Number));
    }
    return uids.sort((a, b) => a - b);
  }

  async fetchRaw(uid: number): Promise<Uint8Array | null> {
    const res = await this.run(`UID FETCH ${uid} (BODY.PEEK[])`);
    for (const r of res) if (/FETCH/i.test(r.text) && r.literals.length) return r.literals[0];
    return null;
  }

  async logout(): Promise<void> {
    await this.run("LOGOUT").catch(() => {});
    await this.c.close();
  }
}
