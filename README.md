# praxis-console

Praxis Console 是跨职业、跨客户端的企业管理壳。它只负责 Identity 登录与租户上下文、Capability 菜单、签名 Source Module 装载和 Console 自身低敏监控，不拥有任何企业业务对象或跨服务业务 BFF。

## 本地运行

```bash
./scripts/run-local.sh
```

浏览器打开 `http://127.0.0.1:31800`。本地开发固定使用：

- 账号：`admin@example.com`
- 密码：`Domainry!123`
- 数据库：独立 PostgreSQL 数据库（通过 `DATABASE_DSN` 注入）
- 外部 Identity 安装归属：`EXTERNAL_IDENTITY_INSTALLATION_TENANT_ID=tenant-default`；它只确定 Console Runtime 的技术安装归属，不把全局 Console 绑定钉死为单租户
- 端口：`31800`
- `must_change_password=false`
- Identity 浏览器回调：`http://127.0.0.1:31800/auth/callback`（`localhost` 同样登记）

Runtime 从同一个进程提供 Enterprise Console、Identity Browser Gateway 和 Console 壳层 API，不内嵌各 Source Owner 的管理 API。开发代理或生产统一 Edge 把 Source Module 与其管理 API 暴露为 Console 同源路径。

Console 登录页直接使用 Identity Browser Gateway：密码登录、MFA 验证、已启用的飞书/OIDC/SAML 等企业 Provider、授权码交换、HttpOnly Refresh Cookie 和退出登录都由同一 `/api/auth/*` 边界完成。生产环境必须通过 `IDENTITY_BROWSER_RETURN_URLS` 显式登记 Console 的 HTTPS `/auth/callback`，Console 不保存 Provider Token 或 Refresh Token。

通用容器镜像默认以 `APP_ENV=production` 和 `DATABASE_DRIVER=postgres` 启动，不内置数据库 DSN、外部 Identity 安装 Tenant、管理员密码、JWT、Identity 数据加密密钥或其他服务凭据；这些值必须由部署系统注入。明确的本地开发环境同样使用专用 PostgreSQL 数据库，不再回退 SQLite。

## 架构边界

- `backend/model.json` 是 identity-only 模型：不声明业务对象，也不给 Console 角色授予业务权限。
- Identity 唯一拥有账号、组织、角色、Capability 与 Data Scope。
- Notification 唯一拥有收件箱和通知治理，Audit 唯一拥有不可变审计事件。
- Integration 唯一拥有 Web Push 订阅、VAPID 加密凭据和 Provider 调用；Console 不实现其 OAuth 回调、页面、DTO 或代理。
- Console 不创建 Coding Runtime、不读取代码与 Conversation 正文、不保存 Secret 明文。
- Domainry Knowledge 管理前端只能由受签名 Source Owner Catalog 注入；Console 不静态依赖其 UI Package，也不拥有其 Transport、菜单或搜索 DTO。
- Code 管理界面和业务 DTO 由 `praxis-control` Source Owner 模块提供。浏览器只通过 Console 的 Audience/Path/Method/Header 收窄 Fetch Broker 调用 Control 管理 API；Console 不再提供 `/api/code/*` BFF，也不签发可替用户调用 Control 的浏览器上下文。
- Source Owner 管理页按签名模块逐步下沉；Usage 与 Identity 已发布自己的模块。Guard、Model 和 Secret 的旧页面、业务 DTO、BFF、静态 Token 文件和 Console Action 定义已经物理删除；它们在各自服务发布签名模块前安全不可用，不能恢复为 Console 代理。浏览器不得持有服务间 Token、Admission Token 或 Secret Lease 兑换能力。
- Domainry Runtime 当前强制 composition root 注入 Audit、Metadata 和 Lifecycle Factory；Audit/Metadata 仅供 Runtime 内部基础设施使用，空模型不会启用 Lifecycle capability。这不代表 Console 拥有对应管理功能。
- 仓库只使用发布的 Go 模块与 HTTP 契约；不使用 builder、`go.work` 或源码 vendor。

## 外部 Source Owner

### 可信前端模块目录

Console Shell 不再通过源码依赖复制 Source Owner 页面。部署系统把每个 Source Owner 发布的完整 `praxis-console-source-module-v1` 描述和对应 ES Module 交给离线签名工具；工具重新计算 Bundle SHA-256、核对描述中的 SRI、验证签名私钥确实属于固定公钥，然后在一个全新的 `0700` Staging Directory 中写出 `catalog.json` 和 `catalog.sig`。签名私钥必须是仅 Owner 可读的 `0600` 文件，不进入 Console 镜像、环境变量、浏览器或运行中 Console 进程。

```bash
go -C backend run ./cmd/module-catalog-sign \
  -revision release-2026-12-08 \
  -descriptor /release/praxis-identity/module.json \
  -module /release/praxis-identity/praxis-identity-module.v0.1.0.js \
  -descriptor /release/praxis-llm-usage/module.json \
  -module /release/praxis-llm-usage/praxis-llm-usage-module.v0.1.0.js \
	-descriptor /release/praxis-secret/module.json \
	-module /release/praxis-secret/praxis-secret-module.v0.1.0.js \
  -descriptor /release/praxis-llm-gateway/module.json \
  -module /release/praxis-llm-gateway/praxis-llm-gateway-module.v0.2.0.js \
  -descriptor /release/praxis-control/module.json \
  -module /release/praxis-control/praxis-control-module.v0.3.0.js \
  -private-key /run/deployment-secrets/module-catalog.key \
  -trusted-public-key /etc/praxis-console/module-catalog.pub \
  -out-directory /release/catalog-2026-12-08
```

部署只把验证完成的新目录挂载给 Console，再原子切换 Release；工具拒绝复用既有输出目录，避免原地改写 live Catalog 时出现 JSON/Signature 半更新。Console 启动读取以下三项配置：

- `PRAXIS_CONSOLE_MODULE_CATALOG_FILE`
- `PRAXIS_CONSOLE_MODULE_CATALOG_SIGNATURE_FILE`
- `PRAXIS_CONSOLE_MODULE_CATALOG_PUBLIC_KEY_FILE`

三项全部缺失时 Console 使用空目录，不执行 Source Owner JavaScript；缺少任意一项、文件为符号链接或组/其他用户可写、Ed25519 签名错误、合同含未知字段、Entry 非同源固定版本路径、Digest/SRI 不一致时启动失败。浏览器只读取经过 Human Bearer 保护的 `/api/console/modules`，按当前 Identity Capability 生成菜单，再以原生 SRI Script 加载同源 `/praxis/modules/{module}/{version}/...js`。Shell 只向模块注入 Locale、Capability Predicate 和 Audience/Path/Method/Header 收窄的 Fetch Broker，不传 Session、Tenant 对象或 Token；Source Owner API 仍必须独立执行 Tenant、Capability 和 Data Scope 校验。

本地多服务开发按 Source Owner 设置 `VITE_PRAXIS_IDENTITY_PROXY_TARGET`、`VITE_PRAXIS_LLM_USAGE_PROXY_TARGET`、`VITE_PRAXIS_SECRET_PROXY_TARGET`、`VITE_PRAXIS_LLM_GATEWAY_PROXY_TARGET`、`VITE_PRAXIS_LLM_GUARD_PROXY_TARGET`、`VITE_PRAXIS_MONITORING_PROXY_TARGET` 和 `VITE_PRAXIS_CONTROL_PROXY_TARGET`。Vite 将 `/praxis/modules/praxis-identity`、`/praxis/management` 分别转到 Identity，将 `/praxis/modules/praxis-llm-usage`、`/api/usage-management` 分别转到 Usage，将 `/praxis/modules/praxis-secret`、`/api/secret-management` 分别转到 Secret，将 `/praxis/modules/praxis-llm-gateway`、`/api/model-management` 分别转到 Model Gateway，将 `/praxis/modules/praxis-llm-guard`、`/api/guard-management` 分别转到 Guard，将 `/praxis/modules/praxis-monitoring`、`/api/monitoring-management` 分别转到 Monitoring，将 `/praxis/modules/praxis-control`、`/api/control-management` 分别转到 Control；各 Owner 的 `/api/*/v1/auth` 浏览器会话路径也按同一目标代理。浏览器始终看到 Console 同源路径，每个 Owner 仍只启动自己的唯一服务端口。生产统一 Edge 必须提供相同不可变路径，同时为 HTML 响应补充 `frame-ancestors 'none'`、`X-Content-Type-Options: nosniff` 和同源资源策略；Console 自带 Meta CSP 已限制 Script、API 和 Worker 来源，但 Meta CSP 不能实现 `frame-ancestors`。

Console 不连接 Guard、Model 或 Secret 的管理 API，也不读取它们的服务凭据。三个 Source Owner 必须在自己的唯一端口发布签名 `praxis-console-source-module-v1` 前端和 Human Principal 管理 API；统一 Edge 暴露同源路径，Console Fetch Broker 只注入当前用户 Bearer，各服务继续独立校验 Tenant、精确 Capability、Data Scope、Origin 和写入确认。未发布模块时菜单不存在，不能用静态 Token BFF 临时补回。

`praxis-llm-usage` 不再通过 Console 的静态 Token BFF 接入。它在自己的唯一服务端口发布版本化前端模块和 Human Principal 管理 API，统一 Edge 将 `/praxis/modules/praxis-llm-usage/...` 与 `/api/usage-management/v1/...` 暴露为 Console 同源路径；Console 的受限 Fetch Broker 只注入当前用户 Bearer，Usage 服务仍独立校验精确 Capability 和 Data Scope。

设备登记和可信设备由 `praxis-identity` Source Owner 模块管理。Console 只提供登录、Capability 导航、受限请求 Broker 和高风险操作所需的短时 Action Assurance，不生成、保存或判定设备私钥、信任状态和审批资格。

Enterprise Console 已物理删除 RepositoryBinding、EnvironmentBlueprint、Environment、SessionIndex、服务投递授权页面、Code Client、静态导航、总览快捷入口、`/api/code/*` 与 `/console-code-messages/*` 路由及对应 Action Definition。Control 资源只能由签名 Source Owner 模块进入 Shell；Console 不连接 Control，不持有 Control Endpoint/HMAC，不替 Human、Runtime 或其他服务生成可跨租户的调用上下文。

`Service Users`、组织、用户、角色和权限管理都由 `praxis-identity` Source Owner 模块提供。Console 不保存服务 Token、凭据副本、Role Schema 或第二套服务身份表。

AI 安全策略页与安全风险指标必须由 `praxis-llm-guard` Source Owner 模块发布并使用当前 Human Principal 查询。Guard 尚未发布该合同或模块不可用时，Console 只隔离对应菜单和页面，不聚合、不推断 Guard 健康值，也不会用 0 或 `not_connected` 冒充权威事实。

运行告警与跨服务诊断页面由 `praxis-monitoring` Source Owner 模块通过统一 Edge 发布，Console 的受限 Fetch Broker 只注入该 Audience 的当前 Human Token。Console 自己只发布登录壳、模块目录、模块资产、页面可用性和 Identity 依赖的低敏 Typed Snapshot；`/console/internal/monitoring/v2/*` 与 `/console/metrics` 仅接受 `praxis-monitoring` 的短期、精确 Grant Service Token，Tenant 只取已验证 Principal，不接受浏览器自报 Scope。

编码生命周期事实只由 Runtime Event Log 产生，Console 不持有 Notification、Integration 或 Control 凭据，也不接收、转发或投影编码事件。Runtime 外 Enterprise Adapter 必须按正式服务合同把低敏事实交给对应 Source Owner。

Agent、Automation 和 Integration/Webhook 向编码 Runtime 投递消息时必须由它们自己的 Source Owner 通过 Identity、Control 和 Runtime 的正式短期合同完成。Console 不签发连接票据或 Conversation Context、不保存 Workspace 投递授权、不查询 SessionIndex，也不接收消息正文。ACP 只用于 Goose 在 Runtime 内委派外部 Coding Agent Provider，不用于服务通信。

Notification、Identity、Integration 等管理页面都必须由各自签名 Source Module 提供。Console 只保留当前用户登录、改密、MFA、退出和租户切换所需的 Identity Browser Gateway 流程，不缓存 Source Owner 的业务 DTO 或权限模型。

## 打包

`./scripts/build.sh` 生成 `.build/product`：一个 `praxis-console` 可执行文件、`backend/model.json` 和 Runtime 原生 `frontend/source-owned-app.tar`。容器入口见 `Containerfile`，仍只启动一个 Console 进程。

部署时保留 `bin/praxis-console` 与 `frontend/source-owned-app.tar` 的相对位置。前端包缺失时 Console 拒绝启动。发布验收时从浏览器入口检查首页返回 HTML，并确认首页引用的 JavaScript 和 CSS 都能加载。

### 全菜单浏览器回归

在安装了 Chrome 和 Python Playwright 的机器上，使用能访问本次发布全部菜单的测试租户管理员。传入本次发布的模块目录文件，作为独立于当前菜单的检查依据。密码在终端提示后输入，也可由测试环境注入 `PRAXIS_E2E_PASSWORD`。

```bash
python3 scripts/quality/console-pages.py --catalog /path/to/catalog.json --email admin@example.com
```

默认访问 `http://127.0.0.1:31800/`，可用 `--url` 指定其他测试入口。脚本从企业概览核对每个入口的用途和签名目录中的菜单名，逐组展开与收起一级菜单，逐页点击并刷新网址，检查选中项、页面内容和管理请求。最后按「邀请」「个人 扣费」「工作区 连接」搜索，检查回车后能否到达对应页面。缺页、浏览器异常、接口报错或业务页刷新后缺少管理响应时，进程以非零状态退出。该检查不提交业务表单，写入回查需按场景单独验收。

添加 `--interactions` 可继续检查组织树选中后预填上级、手机上分配角色时没有预选且无横向溢出、会话带出工作区和用户、套用路由配置及切换连接、维护时长与取消后重开。测试租户需要有一个启用且含下级的组织、首行可管理角色的启用成员、最近的会话、已配置的模型路由和可用连接，并允许测试账号打开相关新建表单。缺少前置数据时检查会失败。

