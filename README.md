# CF Mail

托管在 Cloudflare Workers 上的多来源邮件管理系统。

- **多邮件来源**：每个账户可独立选择
  - 发信：Cloudflare Email Sending（`send_email` 绑定）或 SMTP（465 TLS / 587 STARTTLS）
  - 收信：Cloudflare Email Routing（`email()` 处理器）和/或 IMAP 定时拉取（每 5 分钟）
- **同邮箱回复**：回复时服务端强制使用原邮件所属账户的发信通道，发件地址为原邮件实际投递到的地址
  （catch-all 账户收到 `sales@域名` 的邮件，回复就从 `sales@域名` 发出）；同时带上 `In-Reply-To` / `References`，对方客户端能正确归入会话
- 会话归并、星标、未读、垃圾箱、搜索、附件上传/下载、原始 .eml 下载
- HTML 邮件在无脚本沙箱 iframe 中渲染，默认拦截远程图片（防追踪），`cid:` 内联图片自动显示
- SMTP/IMAP 密码、大模型 API Key 以 AES-GCM 加密存储在 D1
- **系统设置**：自定义系统名称与 Logo（登录页、侧栏、浏览器标题与图标）
- **大模型**（OpenAI 兼容接口 / Anthropic Claude）：
  - 邮件摘要（结果缓存）
  - 外文邮件一键翻译为系统语言，可随时切回原文
  - 回复时用系统语言（如中文）写好，一键转换为原邮件语言；或给出要点由 AI 生成回复，均可撤销
- **MCP 服务**：`/mcp`（Streamable HTTP + Bearer 令牌），让 Claude / Cursor 等客户端搜索、阅读、标记邮件；
  可选开放发信，`reply_to_message` 同样强制使用原收件邮箱回复

## 架构

```
Email Routing ──► email() ─┐
IMAP (cron 5min) ─────────┼─► D1 (元数据/正文) + R2 (原始 .eml)
                          │
浏览器 SPA ◄──► /api/* (Hono) ──► 发信：env.EMAIL.send() 或 SMTP (cloudflare:sockets)
```

| 文件 | 作用 |
|---|---|
| `worker/index.ts` | API 路由、认证、`email()` 收信、`scheduled()` 定时同步 |
| `worker/send.ts` | 发信与回复地址选择（`pickReplyFrom`） |
| `worker/store.ts` | 收信解析入库、账户匹配、会话归并 |
| `worker/smtp.ts` / `worker/imap.ts` | 基于 `cloudflare:sockets` 的 SMTP / IMAP 客户端 |
| `worker/mime.ts` | MIME 构建（RFC 2047 中文编码、附件） |
| `worker/ai.ts` | 大模型调用（Anthropic SDK / OpenAI 兼容）与摘要、翻译、回复提示词 |
| `worker/mcp.ts` | MCP 服务（JSON-RPC，tools：list_accounts / search_messages / get_message / update_message / send_email / reply_to_message） |
| `worker/settings.ts` | 系统设置存取 |
| `src/` | 前端：React + Vite + Tailwind v4 + [shadcn/ui](https://ui.shadcn.com)（`src/components/ui` 为 shadcn 组件） |

## 部署

```bash
npm install

# 1. 创建 D1 和 R2，把输出的 database_id 填进 wrangler.jsonc
npx wrangler d1 create cf-mail
npx wrangler r2 bucket create cf-mail
npm run db:init

# 2. 设置密钥
npx wrangler secret put ADMIN_PASSWORD   # 登录密码
npx wrangler secret put APP_SECRET       # 随机长字符串，用于会话签名和密码加密（设置后不要更改）

# 3. 构建前端并部署
npm run deploy
```

### 启用 Cloudflare 收发信（可选，按需）

```bash
# 发信：域名需开通 Email Sending
npx wrangler email sending enable example.com

# 收信：开启 Email Routing，并把地址（或 catch-all）路由到本 Worker
#   控制台：Email Service > Email Routing > Routing Rules > 动作选 "Send to a Worker" → cf-mail
```

然后打开 Worker 地址登录，在「账户设置」里添加邮件来源。

### 添加 SMTP / IMAP 来源（如 Gmail、企业邮箱）

- 发信方式选 SMTP，填写服务器、端口（465 选 SSL/TLS，587 选 STARTTLS）、用户名、密码（Gmail 需使用应用专用密码）
- 勾选「通过 IMAP 拉取」并填写 IMAP 服务器（端口 993）。首次同步拉取最近 20 封，之后每 5 分钟增量拉取
- 注意：Workers 禁止出站 25 端口

### 升级已有部署

数据库新增了 `settings`、`ai_cache` 两张表，升级后执行一次（语句均为 `IF NOT EXISTS`，可重复执行）：

```bash
npm run db:init
```

### 接入 MCP

在「系统设置 → MCP」中启用并生成令牌（只显示一次），然后例如：

```bash
claude mcp add --transport http cf-mail https://<你的域名>/mcp --header "Authorization: Bearer <令牌>"
```

## 本地开发

```bash
cp .dev.vars.example .dev.vars
npm run db:init:local
npm run dev        # 同时启动 wrangler (8787) 和 Vite (5173)，打开 http://localhost:5173
# 模拟收信（发到 wrangler 端口）：
curl -X POST "http://localhost:8787/cdn-cgi/handler/email?from=a@x.com&to=you@example.com" --data-binary @test.eml

# 添加更多 shadcn 组件
npx shadcn@latest add <component>
```

## 安全说明

- 单管理员密码登录，会话 Cookie 为 HttpOnly + Secure + SameSite=Strict，并校验写请求的 Origin。
  生产环境建议在前面再加一层 **Cloudflare Access**。
- `APP_SECRET` 同时用于加密 SMTP/IMAP 密码，更换后已保存的密码将无法解密，需要重新填写。

## 已知限制

- Cloudflare 发信的 `Message-ID` 由平台生成；若对方回复引用的 ID 与记录不一致，会按主题（60 天内）兜底归入会话
- IMAP 只同步 INBOX，单次最多 25 封；不会把通过 SMTP 发出的邮件回写到服务器的“已发送”
- 转发不会自动附带原邮件附件
- D1 单行限制，超长正文会截断（原始邮件在 R2 完整保留，可下载 .eml）
