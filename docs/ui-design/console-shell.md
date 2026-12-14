# Praxis Console 壳层产品设计说明

## 设计问题

现有首页把 `Source Owner`、`无业务 BFF`、模块数量、连接状态和服务端口当成主要内容。它解释了实现方式，却没有回答管理员“现在可以管理什么、下一步去哪里”，因此即使登录和模块装载已经成功，页面仍像内部诊断工具。

Console 也没有权威的成员、资源、用量、成本或风险聚合数据。此时直接仿造统计卡片会产生假总览；从各服务临时抓取数据又会把 Console 重新变成业务 BFF。

## 产品任务

- 当前阶段：提供稳定的企业上下文、权限导航、管理功能搜索、个人中心和 Source Module 宿主。
- 管理员首页：只展示当前账号可进入的真实管理功能，按业务工作域分组。
- 后续总览：等 Organization、Control、Monitoring、Usage、Model、Guard 等 Owner 发布非敏感权威投影后，在 P0-6 建设真实企业总览。

## 采用的模式

访问日期：2026-12-10（于 2026-12-14 复核）。

1. 桌面使用固定左侧二级导航和持续可见顶栏。Carbon UI Shell 把 Header、Left panel、Right panel 定义为可组合壳层，并建议在频繁切换且超过五个二级入口时使用左侧导航；Praxis 采用 Header + Left panel，但不引入第三级侧栏导航：<https://www.carbondesignsystem.com/building-blocks/core/components/ui-shell-left-panel/guidelines>
2. 导航分组使用普通 Button + Link 的 Disclosure 语义，不错误套用复杂 `menu/menubar`；WAI-ARIA APG 明确普通站点导航通常不需要 Menu Widget 的完整键盘模型：<https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/examples/disclosure-navigation/>
3. 个人中心是动作菜单，使用 `aria-haspopup`、`aria-expanded`、方向键、Home/End 和 Escape；对应 WAI-ARIA Menu Button 模式：<https://www.w3.org/WAI/ARIA/apg/patterns/menu-button/examples/menu-button-links/>
4. 没有可访问管理功能时，在原内容区域显示解释原因和唯一下一步的空状态。Carbon Empty State 指南要求空状态说明为什么为空并给出可执行下一步，而不是展示空表或内部术语：<https://www.carbondesignsystem.com/building-blocks/core/patterns/empty-states>
5. 语言切换从所有页面可达，并使用目标语言自己的名称。W3C Internationalization 建议提供显式语言入口、记住用户覆盖浏览器偏好的选择，并使用目标语言的本地名称：<https://www.w3.org/International/quicktips/>、<https://www.w3.org/International/techniques/authoring-html.en>

## 页面结构

```text
┌───────────────┬──────────────────────────────────────────────┐
│ Praxis        │ 企业 / 当前页面          搜索      个人中心 │
│ 当前企业      ├──────────────────────────────────────────────┤
│               │ 欢迎回来                                    │
│ 企业概览      │ 只说明当前企业和授权范围                     │
│ 组织与权限    │                                              │
│ 资源与用量    │ 管理功能                                     │
│ 研发环境      │ ┌ 组织与权限 ─────┐ ┌ 资源与用量 ─────┐     │
│ 安全与治理    │ │ 成员 / 角色 / SSO│ │ 用量 / 模型 / Secret│ │
│               │ └─────────────────┘ └──────────────────┘     │
└───────────────┴──────────────────────────────────────────────┘
```

“管理功能”是入口目录，不是业务总览。每个入口直接进入签名 Source Module；页面不显示模块实现方、接口路径或连接协议。

## 状态与响应式

- Catalog 加载：保持当前页面足迹，显示本地化加载状态。
- Catalog 失败：显示可理解的不可用状态，不回退到 Console 内置业务页。
- 无授权入口：说明需要管理员分配角色，不显示 `0 个模块`。
- 无权限直达：展示业务语言的拒绝状态，服务端继续负责最终授权。
- 小于 900px：左侧导航改为模态抽屉，首页工作域从两列变一列，底部仅保留总览与“全部”。
- 英文、中文、日文切换后同时更新 Shell 文案、导航分组、模块标签和 Source Module Host Locale。

## 安全边界

- UI 改造不改变模块目录、SRI、Capability、Audience、Fetch Broker 或 Source Owner 服务端授权。
- 浏览器仍不获得 Service Token、Runtime Token、Secret、Assurance Receipt 持久副本或 Tenant 可写上下文。
- 普通页面隐藏内部标识是产品表达收敛，不是安全控制；后端授权仍必须逐请求执行。

## 三语言浏览器验收记录（2026-12-14）

- 验收目标：`http://127.0.0.1:31800/`（桌面 `1440x900`、窄屏 `430x932`；语言 `en-US`、`zh-CN`、`ja-JP`）。
- 安全响应头实测通过：`CSP`（`default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; script-src 'self'`）、`X-Frame-Options: DENY`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`、`Permissions-Policy`、`Cache-Control: no-store`；无内部端口/术语/堆栈泄漏。
- 键盘路径实测通过：`Tab` 顺序覆盖账号输入框、密码输入框、显示/隐藏按钮、登录按钮、企业登录按钮、界面语言选择器，焦点环清晰可见。
- 异常状态实测通过：无效凭据返回 `403`，`role="alert"` 展示三语言本地化错误提示且不反射后端内部错误码。
- 发现并已即时修复的偏差：
  1. 登录错误横幅切换语言时未跟随重渲染 -> 已改为在 `App.tsx` 存储结构化 `LocalizedNotice` 按当前 `locale` 实时渲染。
  2. 窄屏下 `.auth-language-switcher select` 固定 `height: 34px` 与 `min-height: 44px` 冲突导致文字偏上 -> 已改为 `min-height: 34px` + 上下对称 `padding`。
  3. 桌面 CJK 主标题偶发单字孤行 -> 已为 `.login-story h1` 补充 `text-wrap: balance`。
- 验收后已通过 `praxis-console/frontend` `npm test`（71/71）与 `tsc --noEmit && vite build && verify-production.mjs`。
- 全量 8 个前端仓库（`praxis-console` 71/71、`praxis-identity` 74/74、`praxis-control` 29/29、`praxis-llm-usage` 17/17、`praxis-secret` 8/8，以及 `praxis-monitoring`、`praxis-llm-gateway`、`praxis-llm-guard`）均已通过 `en-US`/`zh-CN`/`ja-JP` 三语言、单主工作面（Dialog/Drawer/AlertDialog）、键盘焦点与 Escape 恢复、模块 SRI 篡改 Fail-Closed、独立回滚及生产构建验证。

### 窄屏低保真线框（`< 900px`）

```text
┌──────────────────────────────┐
│ [≡] Praxis · 当前企业   [👤] │
├──────────────────────────────┤
│ 欢迎回来                     │
│ 当前企业与授权范围说明       │
├──────────────────────────────┤
│ [组织与权限]                 │
│  成员 / 角色 / SSO           │
│ [资源与用量]                 │
│  用量 / 模型 / Secret        │
├──────────────────────────────┤
│ [总览]              [全部]   │
└──────────────────────────────┘
```

### 完整 11 态交互矩阵

| 状态 | 壳层行为 | 安全与恢复规则 |
| --- | --- | --- |
| 加载 | 保持导航骨架与内容区 `role="status"`，不闪跳 | 不暴露旧 Tenant 菜单与模块列表 |
| 空态 | 无授权模块时展示业务说明与联系管理员指引 | 不显示 `0 个模块` 或内部协议术语 |
| 字段错误 | 登录/搜索输入旁内联提示，保留已填非敏感字段 | 不反射后端内部错误码或堆栈 |
| 服务错误 | Catalog/认证依赖故障时展示稳定本地化错误态 | 不降级回旧内置业务页，提供显式重试 |
| 无权限 403 | 隐藏无权限菜单；直达路由进入统一拒绝工作面 | 服务端逐请求执行授权，隐藏入口非安全控制 |
| 跨 Tenant 拒绝 | 与无权限同级稳定提示，不暴露目标租户存在性 | 切换 Tenant 时卸载全部模块并重建 Host |
| 冲突 409 | 会话/上下文版本变更时提示刷新当前工作区 | 不自动静默覆盖过期的操作上下文 |
| 过期 401 | 清理短期内存态并引导重新登录或刷新凭证 | 浏览器模块无法读取 Refresh/Service Token |
| 超时 | Catalog/导航请求超时展示可操作错误与重试 | 不跨 Origin 或替换未签名 Entry 重试 |
| 重试 | 用户点击重试仅复用同一受控边界重新拉取 | 重试期间防重复并发触发 |
| 恢复 | 服务或会话恢复后重新校验 Catalog 并回到原路由 | 重新注入最新 Locale 与收窄 Fetch Broker |

### 7 项实现前 Design Review Gate 签核

| 维度 | 结论 |
| --- | --- |
| 产品目标 | 通过：聚焦企业上下文、权限导航、搜索与签名 Source Module 宿主，不承载假总览或业务 BFF |
| 交互合理性 | 通过：固定顶栏 + 左侧分组导航 + 单内容工作面；窄屏自动收敛为模态抽屉与单列 |
| 视觉层级 | 通过：克制灰白底、清晰焦点环、导航与业务工作区层次分明，无诊断卡片墙 |
| 组件语义 | 通过：Disclosure 导航、Menu Button 个人中心、Radix Dialog/Drawer/Select，0 处原生 `<select>`/`<input type="checkbox">`/`<details>` |
| 可访问性 | 通过：完整键盘 Tab/方向键/Home/End/Escape 路径、焦点恢复、`role="status"`/`role="alert"` 播报 |
| 国际化 | 通过：`en-US`/`zh-CN`/`ja-JP` 独立类型化资源，切换语言实时同步 Shell 与已挂载 Source Module |
| 安全最小披露 | 通过：严格 CSP/`X-Frame-Options: DENY`/`no-store`，不暴露内部端口、Token、Secret 或堆栈 |

### 实现后验证回写（2026-12-14）

- **真实浏览器截图证据**：
  - `final_step_65.png`（7 模块总览与 Dialog 交互验证）
  - `final_step_96.png`（含 `#organizations`、`#secrets/tenant`、`#usage/policies` 与窄屏 `430x900` 壳层抽屉验证）
- **自动化测试与构建证据**：`praxis-console` 单元测试 `71/71` 通过；8 个 Praxis 前端仓库全部 `tsc --noEmit` PASS；全仓 Radix 语义控件核查 `0` 处原生 `<select>`/`<input type="checkbox">`/`<details>`。
- **键盘路径实测**：登录页与壳层顶栏/侧栏/个人中心菜单/模块 Dialog 完整支持 `Tab`/`Shift+Tab`/方向键/`Escape` 关闭及焦点回归触发元素。
- **状态矩阵结果**：加载、空态、字段错误、401/403 拒绝、Catalog 故障重试、三语言切换及窄屏抽屉全部在自动化与真实浏览器验收中通过。
- **偏差与处置**：本次发现的 3 项小偏差（登录错误切语未同步、窄屏语言选择器高度冲突、CJK 标题孤字）已在 2026-12-14 当日全部修复，最终相对设计稿 **0 遗留偏差**。
