<div align="center">

# CF Mail

**跑在 Cloudflare Workers 上的多来源邮件管理系统**

多个邮箱统一收发 · 回复自动使用原收件邮箱 · AI 摘要 / 翻译 / 写回复 · 内置 MCP 服务

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/haradakashiwa/cf-mail)

![收件箱](docs/screenshots/inbox.jpg)

</div>

## ✨ 亮点

- **多邮件来源，一个收件箱**：每个账户独立选择发信方式（Cloudflare Email Sending / SMTP）和收信方式（Cloudflare Email Routing / IMAP），所有邮件汇总在一起，也可按账户筛选。
- **用哪个邮箱收，就用哪个邮箱回**：回复时由服务端锁定原邮件所属账户和发信通道，并自动带上 `In-Reply-To` / `References`，对方客户端能正确归入会话。Catch-all 账户收到发往 `sales@你的域名` 的邮件，回复就从 `sales@` 发出。
- **AI 加持，跨语言沟通**（OpenAI 兼容接口或 Anthropic Claude）
  - 一键生成邮件摘要和待办
  - 外文邮件一键翻译成系统语言，随时切回原文
  - 用中文写回复，一键转换成原邮件的语言；或者只给几条要点，让 AI 起草
- **内置 MCP 服务**：Claude、Cursor 等 AI 客户端可以直接搜索、阅读、标记邮件；开启「允许发信」后还能代你回复，同样强制使用原收件邮箱。
- **完全 Serverless**：Workers + D1 + R2，无服务器、无数据库运维。
- **现代界面**：React + [shadcn/ui](https://ui.shadcn.com)，三栏布局、会话视图、右键菜单、深色模式、移动端适配。
- **安全细节**：HTML 邮件在无脚本沙箱中渲染，默认拦截远程图片（防追踪）；SMTP/IMAP 密码与 API Key 以 AES-GCM 加密存储；MCP 令牌只保存哈希。
- **可定制品牌**：系统名称和 Logo 可在后台修改，登录页、侧栏、浏览器标题与图标同步更新。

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
3. 让你填写两个密钥：
   - `ADMIN_PASSWORD`：登录密码
   - `APP_SECRET`：会话签名与凭据加密密钥，可用 `openssl rand -hex 32` 生成。**设置后不要修改**，否则已保存的密码无法解密
4. 构建前端、执行数据库迁移并部署 Worker。

部署完成后，按需开启 Cloudflare 收发信（只用 SMTP/IMAP 的账户可以跳过）：

```bash
# 发信：为域名开通 Email Sending
npx wrangler email sending enable example.com
```

收信：在 Cloudflare 控制台 **Email Service → Email Routing → Routing Rules** 中，把地址（或 catch-all）的动作设为 **Send to a Worker → cf-mail**。

最后打开 Worker 地址登录，在「账户设置」里添加邮件来源即可。

## 🛠 手动部署

```bash
git clone https://github.com/haradakashiwa/cf-mail.git && cd cf-mail
npm install

npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put APP_SECRET

# 构建 → 执行 D1 迁移 → 部署（D1 / R2 首次部署时自动创建）
npm run deploy
```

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
| `worker/ai.ts` | 大模型调用与摘要、翻译、回复提示词 |
| `worker/mcp.ts` | MCP 服务 |
| `migrations/` | D1 数据库迁移 |
| `src/` | 前端：React + Vite + Tailwind v4 + shadcn/ui |

## 💻 本地开发

```bash
cp .dev.vars.example .dev.vars   # 修改其中的密码和密钥
npm install
npm run db:migrate:local
npm run dev                      # wrangler (8787) + Vite (5173)，打开 http://localhost:5173

# 模拟收到一封邮件（发到 wrangler 端口）
curl -X POST "http://localhost:8787/cdn-cgi/handler/email?from=a@x.com&to=you@example.com" \
  --data-binary @test.eml
```

添加更多 shadcn 组件：`npx shadcn@latest add <component>`。

## 🔒 安全说明

- 单管理员密码登录，会话 Cookie 为 HttpOnly + Secure + SameSite=Strict，并校验写请求的 Origin。生产环境建议在前面再加一层 **Cloudflare Access**。
- `APP_SECRET` 同时用于加密 SMTP/IMAP 密码和大模型 API Key，更换后需要重新填写这些密码。
- MCP 开启「允许发信」意味着持有令牌的 AI 客户端可以代你发邮件，请妥善保管令牌，不用时可随时重置。

## ⚠️ 已知限制

- Cloudflare 发信的 `Message-ID` 由平台生成；若对方回复引用的 ID 与记录不一致，会按主题（60 天内）兜底归入会话。
- IMAP 只同步收件箱，单次最多 25 封，首次同步最近 20 封；通过 SMTP 发出的邮件不会写回服务器的「已发送」。
- 转发不会自动附带原邮件附件。
- D1 单行大小有限，超长正文会截断保存（原始邮件完整保存在 R2，可下载 .eml）。
