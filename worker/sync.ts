import { decryptSecret } from "./crypto";
import { ImapClient } from "./imap";
import { ingestRaw, type Account } from "./store";

const FIRST_SYNC = 20; // 首次同步拉取最近 N 封
const PER_RUN = 25; // 每次最多拉取 N 封（受 Worker 子请求/CPU 限制）

export async function syncImapAccount(env: Env, acc: Account): Promise<{ fetched: number }> {
  if (!acc.imap_enabled || !acc.imap_host) return { fetched: 0 };
  let last = acc.imap_last_uid;
  let validity = acc.imap_uidvalidity;
  let fetched = 0;
  let error: string | null = null;
  let client: ImapClient | null = null;
  try {
    client = await ImapClient.connect({
      host: acc.imap_host,
      port: acc.imap_port ?? 993,
      user: acc.imap_user || acc.email,
      pass: await decryptSecret(env.APP_SECRET, acc.imap_pass_enc),
    });
    const sel = await client.select("INBOX");
    if (sel.uidValidity !== validity) {
      last = 0;
      validity = sel.uidValidity;
    }
    const uids = last
      ? (await client.searchUids(`UID ${last + 1}:*`)).filter((u) => u > last).slice(0, PER_RUN)
      : (await client.searchUids("ALL")).slice(-FIRST_SYNC);
    for (const uid of uids) {
      const raw = await client.fetchRaw(uid);
      if (raw && (await ingestRaw(env, acc, raw, { source: "imap" }))) fetched++;
      last = uid;
    }
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
    console.error(`IMAP sync ${acc.email} failed:`, error);
  } finally {
    await client?.logout();
  }
  await env.DB.prepare(
    "UPDATE accounts SET imap_last_uid = ?, imap_uidvalidity = ?, imap_last_sync = ?, imap_last_error = ? WHERE id = ?",
  )
    .bind(last, validity, new Date().toISOString(), error, acc.id)
    .run();
  if (error) throw new Error(error);
  return { fetched };
}

export async function syncAll(env: Env): Promise<void> {
  const { results } = await env.DB.prepare("SELECT * FROM accounts WHERE imap_enabled = 1").all<Account>();
  for (const acc of results) await syncImapAccount(env, acc).catch(() => {});
}
