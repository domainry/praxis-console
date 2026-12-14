# Praxis Console 产品边界

## 产品职责

`praxis-console` 是企业管理端的身份壳和 Source Module 宿主，只负责：

- Identity 登录、改密、MFA、退出和租户切换；
- 根据当前 Identity Session 的 Capability 加载菜单；
- 校验部署系统签名的 Source Module Catalog；
- 通过受限 Fetch Broker 把浏览器请求交给对应 Source Owner；
- 发布登录壳、模块目录、模块资产和页面可用性的低敏监控事实。

Console 不拥有企业业务对象，不提供跨服务业务 BFF，也不实现 Audit、Notification、Usage、Model、Guard、Secret、Control、Integration、Scheduler、Delivery、Lifecycle 或 Identity 管理页面。

## 权限和数据边界

- Tenant、User、角色、Capability 和 Data Scope 只来自已验证的 Identity Principal。
- 菜单隐藏只用于体验；每个 Source Owner 必须再次校验 Tenant、Capability 和 Data Scope。
- Console 不把 Session、Tenant 对象、Bearer Token、服务 Token、Secret Lease、Prompt、代码或工具输出传给 Source Module。
- `backend/model.json` 是 identity-only 模型：零业务对象，Console 角色零业务权限。
- Source Owner 尚未发布有效签名模块时，对应功能安全不可用，不能在 Console 内补页面、DTO、CRUD 或代理。

## Runtime 约束

Console 直接启动 Domainry Runtime。当前 Runtime 启动合同强制要求 Audit、Metadata 和 Lifecycle Factory，因此 composition root 仍注入这三个工厂：Audit/Metadata 仅作为 Runtime 内部基础设施，空模型不会启用 Lifecycle capability，也不会由 Console 暴露业务页面或授予业务权限。这个框架约束不得通过复制实现、空壳替身或修改 Domainry 源码绕开。

## 主要旅程

1. 用户通过 Identity 登录；必须改密时只能进入改密门禁。
2. 用户选择或切换租户，Console 原子替换当前 Session、角色和权限上下文。
3. Console 读取并验证签名模块目录，按当前 Capability 构建菜单。
4. 用户进入模块后，Source Owner 前端通过受限 Broker 调用自己的管理 API；Source Owner 独立完成服务端授权。
5. 未授权、目录无效、模块不可用或资源校验失败时，功能失败关闭。

## 明确不做

- 不在本仓库实现任何 Source Owner 的管理列表、表单、OAuth 回调或业务状态机。
- 不保存 Runtime SessionIndex、Workspace、Run、Notification、Secret、模型配置或用量事实。
- 不根据角色名自行求值权限，不建立第二套租户或权限模型。
- 不使用前端 mock 后端、Builder CLI、Blueprint、Manifest、`go.work`、源码 vendor 或本地 replace。
