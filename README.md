<div align="center">

# CF Mail

**为一人公司和小团队打造的多邮箱统一收发台，跑在 Cloudflare Workers 上**

sales@、support@、hello@、个人 Gmail……一个界面全部搞定，回复自动用对的那个邮箱

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/haradakashiwa/cf-mail)

![收件箱](docs/screenshots/inbox.jpg)

</div>

## 🎯 解决什么问题

一人公司或小团队，邮箱往往不止一个：

- 对外有 `sales@`、`support@`、`hello@`、`billing@`，每个都要有人看；
- 自有域名邮箱、Gmail、企业邮箱分散在不同服务商，来回切换登录；
- 回复时一不小心用错了发件地址，客户看到的是你的私人邮箱，会话也断了；
- 海外客户来信要先复制去翻译，写完中文再翻回去。

CF Mail 把这些邮箱收进**同一个收件箱**，部署在你自己的 Cloudflare 账号里，几乎零成本运行。

## ✨ 亮点

### 一个人管好所有邮箱
- **多来源汇总**：Cloudflare 自有域名邮箱、Gmail / Outlook / 企业邮箱（SMTP + IMAP）统一收进一个收件箱，可按账户筛选。
- **Catch-all 一个账户顶十个**：开启后同一域名下 `sales@`、`hr@`、`任意@` 的来信全部收进来，不用逐个建邮箱。
- **回复永远用对的邮箱**：哪个地址收到的信，就由哪个地址、通过哪个通道回复，由服务端强制锁定，不会因手滑发错身份；并带上 `In-Reply-To` / `References`，对方那边会话不断。
- **会话视图**：往来邮件自动归并成一条会话，上下文一目了然。

### 小团队共用一个工作台
- **共享收件箱**：团队成员登录同一个后台处理客服、销售等公共邮箱，不再需要把邮箱密码发给每个人；邮箱凭据只加密保存在服务端。
- **状态即协作**：已读 / 未读、星标、归档对所有人同步，右键即可标记，谁处理过一眼可见。
- **对外身份一致**：无论谁回复，发件人都是公司的 `support@`，不会出现个人邮箱。

### AI 帮你跨语言、提效率
- **一键摘要**：长邮件提炼要点和待办。
- **外文一键翻译**：英文、日文等来信翻译成系统语言，原文随时切回。
- **中文写，外文发**：用中文写回复，一键转换为原邮件的语言；或者只写几条要点，让 AI 起草完整回复。
- **AI 写新邮件**：写邮件、转发时只需给出要点，AI 起草正文（主题为空时一并生成），可指定任意语言；已写好的草稿可一键润色，所有改动都能撤销。
- 支持 OpenAI 兼容接口（OpenAI、DeepSeek、通义千问、Workers AI 等）和 Anthropic Claude。

### 让 AI 助手直接处理邮件
- **内置 MCP 服务**：Claude、Cursor 等 AI 客户端可以搜索、阅读、标记邮件；开启「允许发信」后还能代你回复，同样强制使用原收件邮箱。

### 低成本、数据自持
- **完全 Serverless**：Workers + D1 + R2，无需服务器和数据库运维，小规模使用基本在 Cloudflare 免费额度内。
- **数据在自己手里**：部署在你自己的 Cloudflare 账号，原始邮件完整保存在 R2，可随时下载 .eml。
- **一键部署**：点按钮即可自动创建数据库和存储并上线。
- **安全细节**：HTML 邮件在无脚本沙箱中渲染，默认拦截远程图片（防追踪）；密码与 API Key 以 AES-GCM 加密存储；MCP 令牌只保存哈希。
- **可换成自己的品牌**：系统名称和 Logo 可在后台修改。
- **现代界面**：React + [shadcn/ui](https://ui.shadcn.com)，深色模式、移动端适配。

## 📸 截图

> 截图中的邮件、账户与 AI 输出均为演示数据。

### AI 翻译：外文邮件一键翻译，原文随时可切换

![AI 翻译](docs/screenshots/translate.jpg)

### 中文写回复 → 一键转换为原邮件语言

发件地址自动锁定为原邮件的收件地址（这里是 catch-all 账户收到的 `sales@acme.dev`）。

| 用中文写 | 一键转换为英文 |
| :---: | :---: |
| ![中文草稿](docs/screenshots/reply-draft.jpg) | ![转换后](docs/screenshots/reply-converted.jpg) |

### 会话视图与右键菜单

| 会话 | 右键标记 |
| :---: | :---: |
| ![会话](docs/screenshots/thread.jpg) | ![右键菜单](docs/screenshots/context-menu.jpg) |

### 多邮件来源

![账户设置](docs/screenshots/settings-accounts.jpg)

### 系统设置：大模型与 MCP

| 大模型 | MCP |
| :---: | :---: |
| ![大模型设置](docs/screenshots/settings-ai.jpg) | ![MCP 设置](docs/screenshots/settings-mcp.jpg) |

### 深色模式与移动端

![深色模式](docs/screenshots/dark.jpg)

<p align="center">
  <img src="docs/screenshots/mobile-list.jpg" width="280" alt="移动端列表">
  &nbsp;&nbsp;
  <img src="docs/screenshots/mobile-read.jpg" width="280" alt="移动端阅读">
</p>

## 🚀 一键部署

点击上方 **Deploy to Cloudflare** 按钮，Cloudflare 会：

1. 把本仓库复制到你的 GitHub / GitLab 账号；
2. 自动创建 D1 数据库和 R2 存储桶；
3. 让你填写 `APP_SECRET`：会话签名与凭据加密密钥，可用 `openssl rand -hex 32` 生成。**设置后不要修改**，否则已保存的密码无法解密；
4. 构建前端、执行数据库迁移并部署 Worker。

部署完成后**立即打开 Worker 地址，设置管理员密码**：首次访问会进入设置页面，第一个设置密码的人即成为管理员。

部署完成后，按需开启 Cloudflare 收发信（只用 SMTP/IMAP 的账户可以跳过）：

```bash
# 发信：为域名开通 Email Sending
npx wrangler email sending enable example.com
```

收信：在 Cloudflare 控制台 **Email Service → Email Routing → Routing Rules** 中，把地址（或 catch-all）的动作设为 **Send to a Worker → cf-mail**。

最后登录后台，在「账户设置」里添加邮件来源即可。

## 🛠 手动部署

```bash
git clone https://github.com/haradakashiwa/cf-mail.git && cd cf-mail
npm install

npx wrangler secret put APP_SECRET

# 构建 → 执行 D1 迁移 → 部署（D1 / R2 首次部署时自动创建）
npm run deploy
```

部署后打开 Worker 地址，按提示设置管理员密码。

## 📮 添加邮件来源

| 场景 | 发信 | 收信 |
| --- | --- | --- |
| 自有域名，托管在 Cloudflare | Cloudflare Email Sending | Cloudflare Email Routing |
| Gmail / Outlook / 企业邮箱 | SMTP（465 SSL/TLS 或 587 STARTTLS） | IMAP（993），每 5 分钟拉取 |
| 混合 | 任选其一 | 两种可同时开启 |

- 开启 **Catch-all** 后，账户接收同域名下所有地址的邮件，回复时自动使用对方实际发送到的地址。
- Gmail 等需要使用「应用专用密码」。
- Cloudflare Workers 禁止出站 25 端口。

## 🤖 大模型

在「系统设置 → 大模型」中选择服务：

- **OpenAI 兼容接口**：OpenAI、DeepSeek、通义千问、Cloudflare Workers AI 等，页面内置常用地址；
- **Anthropic Claude**：通过官方 SDK 调用，默认模型 `claude-opus-5-5`，并开启服务端拒答自动回退（fallbacks）。

「系统语言」决定摘要和翻译的输出语言，也是判断邮件是否为外语的依据。摘要与翻译结果会缓存，不会重复调用。

## 🔌 MCP

在「系统设置 → MCP」中启用服务并生成令牌（令牌只显示一次），然后添加到客户端：

```bash
claude mcp add --transport http cf-mail https://<你的域名>/mcp \
  --header "Authorization: Bearer <令牌>"
```

| 工具 | 说明 |
| --- | --- |
| `list_accounts` | 列出邮件来源 |
| `search_messages` | 按文件夹 / 账户 / 关键词搜索邮件 |
| `get_message` | 读取邮件全文、附件列表和会话 |
| `update_message` | 标记已读 / 未读、星标、移动文件夹 |
| `send_email` | 发送新邮件（需开启「允许发信」） |
| `reply_to_message` | 回复邮件，强制使用原收件邮箱（需开启「允许发信」） |

传输方式为 Streamable HTTP（无状态 JSON-RPC），认证方式为 `Authorization: Bearer`。

## 🏗 架构

```
Email Routing ──► email() ──┐
IMAP（cron 每 5 分钟）──────┼──► D1（元数据 / 正文 / 设置） + R2（原始 .eml、Logo）
                           │
浏览器 SPA ◄──► /api/*（Hono）──► 发信：env.EMAIL.send() 或 SMTP（cloudflare:sockets）
AI 客户端  ◄──► /mcp            ──► 大模型：Anthropic SDK / OpenAI 兼容接口
```

| 目录 / 文件 | 作用 |
| --- | --- |
| `worker/index.ts` | API 路由、认证、`email()` 收信、`scheduled()` 定时同步 |
| `worker/send.ts` | 发信与回复地址选择（`pickReplyFrom`） |
| `worker/store.ts` | 收信解析入库、账户匹配、会话归并 |
| `worker/smtp.ts` / `worker/imap.ts` | 基于 `cloudflare:sockets` 的 SMTP / IMAP 客户端 |
| `worker/mime.ts` | MIME 构建（RFC 2047 编码、附件） |
| `worker/ai.ts` | 大模型调用与摘要、翻译、回复、撰写/润色提示词 |
| `worker/mcp.ts` | MCP 服务 |
| `migrations/` | D1 数据库迁移 |
| `src/` | 前端：React + Vite + Tailwind v4 + shadcn/ui |

## 💻 本地开发

```bash
cp .dev.vars.example .dev.vars   # 修改其中的 APP_SECRET
npm install
npm run db:migrate:local
npm run dev                      # wrangler (8787) + Vite (5173)，打开 http://localhost:5173 设置密码

# 模拟收到一封邮件（发到 wrangler 端口）
curl -X POST "http://localhost:8787/cdn-cgi/handler/email?from=a@x.com&to=you@example.com" \
  --data-binary @test.eml
```

添加更多 shadcn 组件：`npx shadcn@latest add <component>`。

## 🔒 安全说明

- 管理员密码在首次访问时设置，以 PBKDF2-SHA256（加盐，10 万次迭代）哈希保存在 D1，可在「系统设置 → 常规」中修改；修改后其他设备上的登录全部失效。
- 会话 Cookie 为 HttpOnly + Secure + SameSite=Strict，并校验写请求的 Origin。生产环境建议在前面再加一层 **Cloudflare Access**。
- 忘记密码时，清除已保存的密码后重新访问即可再次设置（不影响邮件与账户数据）：

  ```bash
  npx wrangler d1 execute DB --remote --command "DELETE FROM settings WHERE key='admin_password_hash'"
  ```

- 从旧版本升级：若之前配置过 `ADMIN_PASSWORD` 环境变量，在网页中设置新密码之前仍可用它登录；在「系统设置」里修改一次密码后即改为使用数据库中的密码，之后可删除该变量。
- `APP_SECRET` 同时用于加密 SMTP/IMAP 密码和大模型 API Key，更换后需要重新填写这些密码。
- MCP 开启「允许发信」意味着持有令牌的 AI 客户端可以代你发邮件，请妥善保管令牌，不用时可随时重置。

## ⚠️ 已知限制

- Cloudflare 发信的 `Message-ID` 由平台生成；若对方回复引用的 ID 与记录不一致，会按主题（60 天内）兜底归入会话。
- IMAP 只同步收件箱，单次最多 25 封，首次同步最近 20 封；通过 SMTP 发出的邮件不会写回服务器的「已发送」。
- 目前为单一管理密码登录，团队成员共用同一身份，暂不区分成员账号与权限，也不记录「谁回复了哪封」。
- 转发不会自动附带原邮件附件。
- D1 单行大小有限，超长正文会截断保存（原始邮件完整保存在 R2，可下载 .eml）。
