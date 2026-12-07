import { b64url, base64ToBytes, bytesToBase64, fromUtf8, utf8 } from "./util";

async function aesKey(secret: string): Promise<CryptoKey> {
  const raw = await crypto.subtle.digest("SHA-256", utf8("cf-mail:enc:" + secret));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

/** 加密存储 SMTP/IMAP 密码 */
export async function encryptSecret(secret: string, plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(secret), utf8(plain)));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return bytesToBase64(out);
}

export async function decryptSecret(secret: string, data: string | null): Promise<string> {
  if (!data) return "";
  const buf = base64ToBytes(data);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: buf.subarray(0, 12) }, await aesKey(secret), buf.subarray(12));
  return fromUtf8(new Uint8Array(pt));
}

async function hmacKey(secret: string) {
  return crypto.subtle.importKey("raw", utf8("cf-mail:sess:" + secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

const SESSION_TTL = 7 * 24 * 3600;

export async function createSession(secret: string): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL;
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), utf8(String(exp))));
  return `${exp}.${b64url(sig)}`;
}

export async function verifySession(secret: string, token: string | undefined): Promise<boolean> {
  if (!token) return false;
  const [expStr, sig] = token.split(".");
  const exp = Number(expStr);
  if (!exp || exp < Date.now() / 1000 || !sig) return false;
  const expected = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), utf8(expStr)));
  return timingSafeEqualStr(b64url(expected), sig);
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

/** 比较口令：先 HMAC 再比较，避免长度/时序泄露 */
export async function checkPassword(secret: string, input: string, expected: string): Promise<boolean> {
  const k = await hmacKey(secret);
  const [a, b] = await Promise.all([
    crypto.subtle.sign("HMAC", k, utf8("pw:" + input)),
    crypto.subtle.sign("HMAC", k, utf8("pw:" + expected)),
  ]);
  return timingSafeEqualStr(b64url(new Uint8Array(a)), b64url(new Uint8Array(b)));
}
