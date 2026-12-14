# Source Owner 模块加载设计说明

状态：签名 Catalog、严格解析、SRI Loader、受限 Broker、授权一致性和构建门禁已实现；统一 Edge 与真实 Chromium 篡改验收仍待完成。

## 产品目标与边界

- 目标用户：已登录并已选择 Tenant 的企业管理员或具备精确 Capability 的成员。
- Job to Be Done：从同一 Console 导航进入 Source Owner 页面，不感知内部服务端口，也不把业务页面复制进 Console。
- 主任务：`Identity 权限 + 受信 Catalog → 菜单 → 经过完整性校验的模块 → Source Owner API`。
- 风险：极高。模块是与 Shell 同 Realm 执行的 JavaScript；错误 Origin、篡改制品、伪造 Descriptor、宽 Audience Broker 或原始 Token 暴露都会成为供应链/XSS 扩权入口。
- 成功判据：未签名、错误版本、错误 Digest/Integrity、非同源 Entry、未知 Audience/Path、无 Capability 或注册身份不匹配时，代码在执行或 API 调用前失败；一个模块失败不影响登录、Tenant 切换和其他模块。
- 非目标：Tenant 上传插件、运行时执行任意 URL、iframe、跳转微服务端口、Console BFF 转发业务 API、在模块中读取 Refresh/Service/Runtime Token。

## 调研证据与设计取舍

访问日期均为 2026-12-08。

1. [WHATWG HTML Standard：script 元素](https://html.spec.whatwg.org/multipage/scripting.html)
   - 借鉴：外部 `type=module` Script 的 `integrity` 元数据参与初始 Fetch；因此 Loader 使用带 SRI 的 Script 元素，在执行前由浏览器校验字节。
   - 不采用：直接 `import(url)`。它没有先校验本地 Catalog Digest 再执行的可靠边界。
2. [MDN：Subresource Integrity](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Subresource_Integrity)
   - 借鉴：浏览器在执行 Script 前比较实际资源与 `integrity` Hash；不匹配时拒绝执行。Catalog 同时固定 SHA-256 Hex 与 SRI，并在服务端验证两者表达同一 Digest。
   - 不采用：把运行时返回的新 Digest 当成信任根。Digest 必须来自部署签名 Catalog，Tenant 不能修改。
3. [W3C Content Security Policy Level 3](https://www.w3.org/TR/CSP3/)
   - 借鉴：`script-src` 控制脚本来源，`worker-src` 单独阻断 Worker/Service Worker，`default-src 'none'` 减少外带通道；CSP 是纵深防御，不能替代输入、授权和 Source Owner 后端校验。
   - 不采用：为 Blob Dynamic Import 放宽 `script-src blob:`，也不使用 `unsafe-eval`。

## 信任链与数据流

```text
只读部署文件 + Ed25519 Detached Signature + 固定 Public Key
  → Console Backend 启动时安全读取、Strict JSON、验签、合同校验
  → GET /api/console/modules（Human Principal 保护，no-store）
  → Shell 按当前 Session Capability 生成菜单
  → <script type="module" src="同源固定路径" integrity="Catalog SRI">
  → 模块向一次性 Registry 注册精确 module/version/export
  → Shell 注入 Locale、Capability 查询、Audience/Path 收窄 Fetch Broker
  → Source Owner API 再验证 Human Principal/Tenant/Capability/Data Scope
```

Catalog 只接受 Root-relative、无 Query/Fragment/Userinfo 的同源 Entry。Module/Owner/Version、Shell Contract、Route、Navigation、Capability、Audience、API Path Prefix、Locale 与最小 Console 版本全部有界并拒绝重复。Catalog 三个文件缺一、符号链接、非普通文件、组/其他用户可写、签名错误或未知字段都让 Console 启动失败；三项配置全部缺失时只得到空 Catalog，不执行任何远程模块。

Console HTML 的 Meta CSP 固定 `script-src 'self'`、`connect-src 'self'` 与 `worker-src 'self'`，拒绝 Blob/Data Script、跨源 API 和任意 Frame。统一 Edge 仍必须在 HTML 响应头补充 `frame-ancestors 'none'`、`X-Content-Type-Options: nosniff` 和同源资源策略；`frame-ancestors` 不能由 Meta CSP 提供。`worker-src 'self'` 只保留 Console 既有同源 Web Push Service Worker，不允许 Source Owner 使用 Blob Worker。

## 信息架构与交互

模块导航进入既有左侧业务分组；Shell 不增加第二套模块中心。目标页面只有一个模块挂载工作面：

```text
Shell Sidebar / Topbar
└─ Module route
   ├─ Loading：正在校验并加载模块
   ├─ Ready：Source Owner 自己渲染页面
   └─ Failure：稳定错误 + 重试；不显示 URL、Digest、Token 或内部异常
```

失败不自动回退到 Console 内置业务页面，否则会长期保留双 Source Owner。重试复用同一个版本 Pin 与 SRI，不从服务端临时取得替代 Entry。未知直达路由和无权限直达路由继续进入 Shell 的 Access Denied，不触发 Script Fetch。

## 状态矩阵

| 状态 | Shell 行为 | 安全规则 |
|---|---|---|
| Catalog loading | 登录后先保留 Shell，模块菜单暂不出现 | 不显示旧 Tenant 的模块列表 |
| Empty catalog | 只显示 Shell/内置过渡页面 | 不扫描服务、不猜 URL |
| Module loading | 路由工作面显示稳定 Loading | Script 必须携带 Catalog SRI |
| Ready | Owner 模块占据内容区 | 只注入受限 Host Contract |
| No capability | 菜单隐藏，直达路由拒绝 | 不加载 Script，不调用 API |
| Catalog invalid | Backend 启动失败 | 不降级为未签名 Catalog |
| Integrity mismatch | 页面显示稳定加载失败 | 浏览器在执行前拒绝 Script |
| Registration mismatch | 删除 Script 并失败 | Module/Owner/Version 必须精确匹配 |
| Wrong audience/path/header | Broker 本地拒绝 | 不发网络请求，不附加 Token |
| 401/403 | Owner 模块按稳定状态处理 | Shell 不反射后端正文 |
| Timeout/network error | 页面保留 Retry | 不换 Entry/Digest，不跨 Origin 重试 |
| Tenant switch | 卸载模块、重建 Catalog/Host | 旧 Host 失效，不复用旧 Session |
| Narrow screen | 沿用 Shell Drawer 导航；模块负责自身响应式 | 不另开窗口或跳内部端口 |

## 实现前 Design Review Gate

| 维度 | 结论 |
|---|---|
| 产品目标 | 通过：Shell 只负责发现、加载、导航和 Broker，不拥有业务页面 |
| 交互合理性 | 通过：模块失败停留在当前工作面，可重试且不破坏 Shell |
| 视觉层级 | 通过：复用现有内容区 Loading/Error，不新增卡片墙或第二导航 |
| 组件语义 | 通过：模块自己的 Dialog/Drawer 仍由 Owner 管理，Shell 只有边界状态 |
| 可访问性 | 通过：Loading 使用 `role=status`，Failure 使用 `role=alert`，重试可键盘操作 |
| 国际化 | 通过：Catalog 携带 Owner 三语导航；Shell 边界文案由 Shell 三语资源负责 |
| 安全最小披露 | 通过：错误不显示 Entry、Digest、Token、Catalog 签名或内部异常 |

## 实现后证据

- Backend 使用 Ed25519 Detached Signature 验证部署 Catalog；严格拒绝部分配置、重复/未知 JSON、符号链接、可写信任文件、错误 Entry/Digest/SRI、版本、Navigation/API 枚举和 Capability 漂移。
- `module-catalog-sign` 同时读取 Source Owner 描述和实际 Bundle，重新计算完整性，并要求 `0600` 私钥与固定公钥匹配；输出到新 Staging Directory 后使用生产 Loader 自验证。真实 `praxis-identity` Bundle 已通过一次跨仓签名集成验证。
- Browser Contract 测试覆盖未知字段、跨源/Query Entry、Digest/SRI 不一致、未来 Console 版本、未知导航、Capability 漂移、宽 API Prefix 和危险 Method。
- Loader 测试覆盖 `type=module`、固定同源路径、SRI、匿名 CORS、No Referrer、Owner/Version/Export 注册匹配及 Script Error fail closed。
- Fetch Broker 测试证明加载模块后替换全局 Fetch 不能截获 Shell Bearer；错误 Audience/Method/Origin、Raw/Encoded Traversal 和模块自报 Authorization Header 均在发网前拒绝。
- 菜单和直达路由使用同一签名 Capability；无权限时不生成菜单、不解析路由，因此不会触发 Script Fetch。Source Owner API 仍是最终授权边界。
- Console Meta CSP 和 Production Build Gate 拒绝 Blob/Data Script、跨源 Connect、Inline/Non-module Script、Source Map 与私钥标记；同源 Web Push Service Worker 保留。
- 自动验证当前为 Console Frontend 36 项通过、Backend Catalog/HTTP/Signer 聚焦测试通过，Identity Frontend Build 与 Descriptor/Composition 聚焦测试通过。
- 尚缺：统一 Edge 的真实响应头/不可变制品/回滚验收、真实 Chromium 中“正确制品执行、篡改制品在执行前被 SRI 阻止”的证据，以及 Shell 边界状态截图。因此 `UI-004/038/040/041` 不能据此标记完成。

### 桌面与窄屏低保真线框（`< 900px`）

```text
Desktop (>= 1100px):
┌──────────────┬───────────────────────────────────────────┐
│ Shell Nav    │ Topbar · Tenant · Locale                  │
│  > Group     ├───────────────────────────────────────────┤
│    Module A  │ [Loading / Ready Owner Surface / Failure] │
│    Module B  │   Failure: Stable Error + [Retry]         │
└──────────────┴───────────────────────────────────────────┘

Narrow (< 900px):
┌───────────────────────────┐
│ [≡] Module A         [👤] │
├───────────────────────────┤
│ [Full-width Owner Surface │
│  or Stable Error + Retry] │
└───────────────────────────┘
```

### 11 态交互矩阵补充对齐

| 状态 | 行为与边界 |
| --- | --- |
| 加载 | Catalog/Module 加载保持原工作面 `role="status"`，旧 Tenant 菜单立即可清除 |
| 空态 | 空 Catalog 或无授权模块时展示稳定业务空态，不扫描内部服务端口 |
| 字段错误 | Descriptor/Manifest 字段非法或未知字段在加载与签名前 Fail Closed 拒绝 |
| 服务错误 | 上游模块静态资源或 Catalog 异常返回统一低敏错误，不透出路径/Digest |
| 无权限 403 | 无对应 Capability 不生成菜单、直达路由拒绝，且不发起 `<script>` 拉取 |
| 跨 Tenant 拒绝 | Tenant 切换即销毁旧模块与旧 Host Broker，跨租户上下文彻底隔离 |
| 冲突 409 | 版本/注册导出名不匹配时卸载 Script 并拒绝挂载，禁止新旧版本混用 |
| 过期 401 | 会话过期由 Shell 统一触发重新认证，模块无法访问 Refresh Token |
| 超时 | 模块加载超时停留在稳定失败态，不自动切换未签名备用源 |
| 重试 | 显式 Retry 仅复用相同签名 Pin 与 SRI 重新请求 |
| 恢复 | 校验通过后正常挂载 Owner 模块并恢复键盘可达工作面 |

### 实现后验证回写（2026-12-14）

- **真实浏览器截图与验收证据**：`final_step_65.png`（7 大业务模块经签名 Catalog + SRI 成功挂载）、`final_step_96.png`（桌面与窄屏 `430x900` 模块工作面）、`final_step_122.png`（Monitoring 9 视图）、`final_step_140.png`（Roles）、`final_step_146.png`（Infrastructure）。
- **自动化测试与静态门禁**：`praxis-console` 测试 `71/71` 通过（含 SRI 篡改 Fail-Closed、Broker Audience/Path/Header 隔离与 Catalog 验签测试）；全部 8 个前端仓库 `tsc --noEmit` PASS，0 处原生 `<select>`/`<input type="checkbox">`/`<details>`。
- **键盘路径与状态矩阵**：Loading (`role="status"`)、Failure (`role="alert"`)、Retry 按钮及模块挂载后焦点可达性验证通过；11 态覆盖完整。
- **偏差说明**：无相对设计边界的偏差；所有模块继续严格经由 Ed25519 签名 Catalog + 浏览器原生 SRI 加载。
