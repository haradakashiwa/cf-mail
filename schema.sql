-- 邮箱账户（邮件来源）
CREATE TABLE IF NOT EXISTS accounts (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,                 -- 显示用名称
  email         TEXT NOT NULL UNIQUE,          -- 邮箱地址（小写）
  display_name  TEXT NOT NULL DEFAULT '',      -- 发件人名称
  catch_all     INTEGER NOT NULL DEFAULT 0,    -- 1 = 接收同域名下所有地址
  send_method   TEXT NOT NULL DEFAULT 'cloudflare', -- 'cloudflare' | 'smtp'
  smtp_host     TEXT, smtp_port INTEGER, smtp_security TEXT, -- 'tls' | 'starttls'
  smtp_user     TEXT, smtp_pass_enc TEXT,
  imap_enabled  INTEGER NOT NULL DEFAULT 0,
  imap_host     TEXT, imap_port INTEGER, imap_user TEXT, imap_pass_enc TEXT,
  imap_last_uid INTEGER NOT NULL DEFAULT 0, imap_uidvalidity INTEGER NOT NULL DEFAULT 0,
  imap_last_sync TEXT, imap_last_error TEXT,
  forward_to    TEXT,                          -- Cloudflare 收信时可选转发副本
  signature     TEXT NOT NULL DEFAULT '',
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS messages (
  id            TEXT PRIMARY KEY,
  account_id    TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  folder        TEXT NOT NULL DEFAULT 'inbox', -- inbox | sent | trash
  thread_id     TEXT NOT NULL,
  message_id    TEXT,
  in_reply_to   TEXT,
  refs          TEXT,                          -- References，空格分隔
  delivered_to  TEXT,                          -- 实际收件地址（catch-all 时回复用它）
  from_addr     TEXT NOT NULL DEFAULT '',
  from_name     TEXT NOT NULL DEFAULT '',
  reply_to      TEXT,
  to_json       TEXT NOT NULL DEFAULT '[]',
  cc_json       TEXT NOT NULL DEFAULT '[]',
  subject       TEXT NOT NULL DEFAULT '',
  subject_norm  TEXT NOT NULL DEFAULT '',      -- 去掉 Re:/Fwd: 的主题，用于线程兜底
  snippet       TEXT NOT NULL DEFAULT '',
  body_text     TEXT,
  body_html     TEXT,
  raw_key       TEXT,                          -- R2 中的原始 .eml
  attachments_json TEXT NOT NULL DEFAULT '[]',
  source        TEXT NOT NULL DEFAULT 'cloudflare', -- cloudflare | imap | local
  seen          INTEGER NOT NULL DEFAULT 0,
  starred       INTEGER NOT NULL DEFAULT 0,
  date          TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_msg_list   ON messages(folder, date DESC);
CREATE INDEX IF NOT EXISTS idx_msg_acct   ON messages(account_id, folder, date DESC);
CREATE INDEX IF NOT EXISTS idx_msg_thread ON messages(thread_id, date);
CREATE INDEX IF NOT EXISTS idx_msg_subj   ON messages(account_id, subject_norm);
CREATE UNIQUE INDEX IF NOT EXISTS idx_msg_mid ON messages(account_id, folder, message_id);

-- 系统设置（键值）
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- AI 结果缓存（摘要 / 翻译）
CREATE TABLE IF NOT EXISTS ai_cache (
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,                  -- summary | translation:<语言>
  value      TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (message_id, kind)
);
