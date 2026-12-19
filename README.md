
# 校长选举委员会

## 部署指南

项目使用 Cloudflare Pages + Pages Functions + D1 + KV。

前端采用纯静态 HTML、CSS 和原生 JavaScript。

---

## 1. 环境准备

需要准备：

- GitHub 账号
- Cloudflare 账号
- Node.js LTS
- npm
- Git
- 一个已经购买的自定义域名

安装 Wrangler：

```bash
npm install -D wrangler
```

登录 Cloudflare：

```bash
npx wrangler login
```

检查 Wrangler：

```bash
npx wrangler --version
```

建议使用支持 Pages Wrangler 配置文件的较新版本。

---

## 2. 本地开发

克隆 GitHub 仓库：

```bash
git clone https://github.com/YOUR_USERNAME/school-election-committee.git
```

进入项目：

```bash
cd school-election-committee
```

安装依赖：

```bash
npm install
```

项目采用纯静态 HTML，无需前端构建框架。

本地启动 Cloudflare Pages：

```bash
npx wrangler pages dev .
```

默认访问地址：

```text
http://localhost:8788
```

本地开发使用 Wrangler 本地模拟环境。

本地 D1 数据与生产 D1 数据相互隔离，避免开发测试误操作线上数据。

---

## 3. 创建 D1 数据库

在项目根目录执行：

```bash
npx wrangler d1 create school-election-db
```

创建成功后，Cloudflare 会返回：

- Database Name
- Database ID
- Database Binding 信息

复制 Database ID。

打开项目根目录的：

```text
wrangler.toml
```

找到：

```toml
database_id = "YOUR_D1_DATABASE_ID"
```

替换成真实 Database ID。

注意：Database Name 必须与创建时的名称一致。

---

## 4. 执行数据库 Schema

本项目数据库结构文件：

```text
database/schema.sql
```

### 4.1 初始化本地数据库

```bash
npx wrangler d1 execute school-election-db --local --file=./database/schema.sql
```

### 4.2 初始化生产数据库

确认数据库名称及 Cloudflare 账号无误后执行：

```bash
npx wrangler d1 execute school-election-db --remote --file=./database/schema.sql
```

### 4.3 验证数据库

查看数据库：

```bash
npx wrangler d1 execute school-election-db --remote --command="SELECT name FROM sqlite_master WHERE type IN ('table','index','trigger') ORDER BY type,name;"
```

应当能够看到：

- candidates
- vote_log
- comments
- 对应索引
- 投票统计触发器

生产数据库执行 Schema 前，必须确认没有需要保留的旧数据。

---

## 5. 创建 KV 命名空间

执行：

```bash
npx wrangler kv namespace create CANDIDATE_CACHE
```

Cloudflare 返回 Namespace ID。

打开：

```text
wrangler.toml
```

找到：

```toml
id = "YOUR_KV_NAMESPACE_ID"
```

替换成真实 Namespace ID。

KV 用于缓存：

- candidates:hot
- candidates:new
- candidates:random

建议缓存有效期为 60 秒。

注意：

KV 仅用于候选人列表缓存，不允许将 KV 作为投票去重的最终依据。

---

## 6. Cloudflare Pages 控制台绑定

进入：

https://dash.cloudflare.com/

打开：

Workers & Pages。

选择或创建 Pages 项目：

school-election-committee

进入：

Settings → Bindings。

### 6.1 绑定 D1

选择：

Add → D1 database。

填写：

| 配置项 | 值 |
|---|---|
| Variable name | DB |
| D1 database | school-election-db |

保存配置。

### 6.2 绑定 KV

选择：

Add → KV namespace。

填写：

| 配置项 | 值 |
|---|---|
| Variable name | CANDIDATE_CACHE |
| KV namespace | CANDIDATE_CACHE |

保存配置。

### 6.3 配置 Secrets

进入：

Settings → Variables and Secrets。

添加服务端秘密：

| 变量 | 用途 |
|---|---|
| IP_HASH_SECRET | IP 哈希密钥 |

要求：

- 使用足够强的随机密钥。
- 只保存在 Cloudflare Secrets 中。
- 不提交到 GitHub。
- 不允许通过前端 JavaScript 获取。

### 6.4 重新部署

绑定和 Secrets 修改后，重新部署 Pages 项目，使配置生效。

重要：

本项目使用 wrangler.toml 作为绑定配置的版本管理来源。
生产环境中的 D1 ID、KV ID 和控制台绑定必须保持一致。

---

## 7. GitHub 自动部署

### 7.1 创建 GitHub 仓库

创建：

school-election-committee

将项目推送到 GitHub：

```bash
git init

git add .

git commit -m "Initial project setup"

git branch -M main

git remote add origin https://github.com/YOUR_USERNAME/school-election-committee.git

git push -u origin main
```

### 7.2 连接 Cloudflare Pages

进入 Cloudflare Dashboard。

选择：

Workers & Pages → Create application → Pages → Connect to Git。

授权 GitHub。

选择：

school-election-committee

### 7.3 配置构建参数

建议配置：

| 配置 | 值 |
|---|---|
| Production branch | main |
| Framework preset | None |
| Build command | exit 0 |
| Build output directory | . |
| Root directory | / |

本项目不需要 React、Vue 等框架构建。

### 7.4 自动部署机制

以后每次执行：

```bash
git add .

git commit -m "Update project"

git push origin main
```

Cloudflare Pages 会自动：

1. 获取 GitHub 最新提交。
2. 执行构建步骤。
3. 发布静态文件。
4. 部署 Pages Functions。
5. 更新生产环境。

其他分支可以配置 Preview Deployments，方便测试后再合并到 main。

---

## 8. 配置自定义域名

进入：

Cloudflare Dashboard → Workers & Pages。

选择：

school-election-committee。

进入：

Custom domains → Set up a custom domain。

输入自己的域名，例如：

```text
example.com
```

或者：

```text
vote.example.com
```

根据 Cloudflare 提示完成 DNS 配置。

### 域名配置注意事项

- 根域名通常需要将域名接入 Cloudflare DNS。
- 子域名根据 Cloudflare 提示配置 CNAME。
- 不要在 DNS 中同时保留冲突的记录。
- 等待 DNS 生效及 HTTPS 证书签发。
- 使用 HTTPS 访问生产网站。
- 确保后端 Referer 和 Origin 校验使用正式域名。

正式域名示例：

```text
https://example.com
```

---

## 9. 定时淘汰任务部署说明

候选人创建后 3 小时内没有获得赞成票，需要自动淘汰。

重要：

Cloudflare Pages Functions 本身不能直接作为 Cron Trigger 的 Scheduled Handler。

因此正式上线时需要额外部署一个轻量级 Cloudflare Worker，专门执行定时清理任务。

建议：

- 每分钟运行一次。
- 绑定同一个生产 D1 数据库。
- 查询 expires_at 已到期且 upvote_count = 0 的候选人。
- 将符合条件的候选人更新为 expired。
- 清理或失效相关 KV 缓存。
- 通过数据库条件更新保证重复执行安全。

定时 Worker 不属于本阶段要求的两个绑定示例文件，具体实现放在后续后端阶段规划。

---

## 10. 免费额度与费用提醒

Cloudflare 有免费计划，但免费不代表没有资源限制。

以下为截至 2026 年 12 月查阅的 Workers Free 相关额度，实际以账户控制台和官方价格页面为准。

### Workers / Pages Functions

| 项目 | 免费额度 |
|---|---:|
| 请求次数 | 100,000 次/天 |
| CPU 时间 | 10 ms/次 |
| 内存 | 128 MB |

Pages Functions 按 Workers 使用量计费。

### D1

| 项目 | 免费额度 |
|---|---:|
| Rows Read | 500 万行/天 |
| Rows Written | 10 万行/天 |
| 总存储空间 | 5 GB |
| 单个数据库容量 | 500 MB |

超出免费计划的每日读写额度后，D1 查询可能失败，直到额度重置或升级套餐。

### KV

| 项目 | 免费额度 |
|---|---:|
| 读取 | 100,000 次/天 |
| 写入 | 1,000 次/天 |
| 存储 | 1 GB |
| 单个 Key | 512 bytes |

### 使用建议

1. 候选人列表使用 KV 缓存。
2. 评论采用分页查询。
3. 排行榜使用数据库索引。
4. 避免频繁全表扫描。
5. 投票成功后谨慎更新缓存。
6. 关注 Cloudflare Analytics 和 D1 行读写统计。
7. 给 D1 和 Workers 设置用量监控。
8. 预留流量突增的费用预算。

特别提醒：

D1 免费额度超限可能导致查询失败，而不是自动无限续用。

如果网站被恶意刷接口，即使没有正常用户，也可能消耗 Workers、D1 和 KV 配额。

建议上线前设置账单提醒和使用量监控。

---

## 11. 官方文档

- Cloudflare Pages：
  https://developers.cloudflare.com/pages/

- Pages Functions：
  https://developers.cloudflare.com/pages/functions/

- Wrangler 配置：
  https://developers.cloudflare.com/pages/functions/wrangler-configuration/

- D1：
  https://developers.cloudflare.com/d1/

- D1 定价：
  https://developers.cloudflare.com/d1/platform/pricing/

- KV：
  https://developers.cloudflare.com/kv/

- KV 限额：
  https://developers.cloudflare.com/kv/platform/limits/

- GitHub 自动部署：
  https://developers.cloudflare.com/pages/configuration/git-integration/github-integration/

- 自定义域名：
  https://developers.cloudflare.com/pages/configuration/custom-domains/

---

## 12. 阶段1完成标准

- [ ] D1 数据库创建成功。
- [ ] schema.sql 执行成功。
- [ ] 三张业务表创建成功。
- [ ] 数据库索引创建成功。
- [ ] 投票触发器创建成功。
- [ ] KV 命名空间创建成功。
- [ ] wrangler.toml 填写真实资源 ID。
- [ ] Cloudflare Pages 绑定 D1。
- [ ] Cloudflare Pages 绑定 KV。
- [ ] GitHub 自动部署配置完成。
- [ ] 自定义域名配置完成。

完成以上检查后，进入下一阶段开发。
