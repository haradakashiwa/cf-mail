import { connect } from "cloudflare:sockets";
import { fromUtf8, utf8 } from "./util";

export type Security = "tls" | "starttls" | "none";

const TIMEOUT_MS = 30_000;

/** 基于 cloudflare:sockets 的缓冲读写连接，支持按行/按字节读取与 STARTTLS 升级 */
export class Conn {
  private reader: ReadableStreamDefaultReader<Uint8Array>;
  private writer: WritableStreamDefaultWriter<Uint8Array>;
  private buf = new Uint8Array(0);

  private constructor(private socket: Socket) {
    this.reader = socket.readable.getReader();
    this.writer = socket.writable.getWriter();
  }

  static async open(host: string, port: number, security: Security): Promise<Conn> {
    const socket = connect(
      { hostname: host, port },
      { secureTransport: security === "tls" ? "on" : security === "starttls" ? "starttls" : "off", allowHalfOpen: false },
    );
    await withTimeout(socket.opened, "connect");
    return new Conn(socket);
  }

  /** STARTTLS：返回升级后的新连接 */
  upgrade(): Conn {
    if (this.buf.length) throw new Error("STARTTLS: unexpected buffered data");
    this.reader.releaseLock();
    this.writer.releaseLock();
    return new Conn(this.socket.startTls());
  }

  private async fill(): Promise<void> {
    const { value, done } = await withTimeout(this.reader.read(), "read");
    if (done) throw new Error("connection closed by server");
    const merged = new Uint8Array(this.buf.length + value.length);
    merged.set(this.buf);
    merged.set(value, this.buf.length);
    this.buf = merged;
  }

  async readLine(): Promise<string> {
    for (;;) {
      for (let i = 0; i + 1 < this.buf.length; i++) {
        if (this.buf[i] === 13 && this.buf[i + 1] === 10) {
          const line = fromUtf8(this.buf.subarray(0, i));
          this.buf = this.buf.slice(i + 2);
          return line;
        }
      }
      await this.fill();
    }
  }

  async readBytes(n: number): Promise<Uint8Array> {
    const out = new Uint8Array(n);
    let off = Math.min(n, this.buf.length);
    out.set(this.buf.subarray(0, off));
    this.buf = this.buf.slice(off);
    while (off < n) {
      const { value, done } = await withTimeout(this.reader.read(), "read");
      if (done) throw new Error("connection closed by server");
      const take = Math.min(n - off, value.length);
      out.set(value.subarray(0, take), off);
      off += take;
      if (take < value.length) this.buf = value.slice(take);
    }
    return out;
  }

  async write(data: string | Uint8Array): Promise<void> {
    await withTimeout(this.writer.write(typeof data === "string" ? utf8(data) : data), "write");
  }

  async close(): Promise<void> {
    try {
      this.reader.releaseLock();
      this.writer.releaseLock();
      await this.socket.close();
    } catch {
      /* ignore */
    }
  }
}

function withTimeout<T>(p: Promise<T>, what: string): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([
    p,
    new Promise<never>((_, rej) => {
      t = setTimeout(() => rej(new Error(`${what} timeout`)), TIMEOUT_MS);
    }),
  ]).finally(() => clearTimeout(t));
}
