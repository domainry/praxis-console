# 企业审批流程

## 配置与使用

1. 在「企业管理 → 审批流程」的「业务审批配置」中，点击「配置流程」创建流程，或点击「编辑流程」修改已有流程。也可以新建手动发起的流程。业务卡片由服务声明，按当前企业的业务配置显示。
2. 在左侧工具箱添加节点，从节点连接点拖出连线，在右侧选择审批人。切换到「高级配置」可查看处理人策略、时限和升级角色。
3. 从触发节点连到多个分支可并行审批。各分支独立结束，所有待办完成后才交付结果。条件节点的两条连线分别为 true 和 false，点击连线交换去向。审批节点的后续连线表示通过，驳回结束审批。当前 Runtime 没有汇合节点，不支持多个分支接回同一个节点。
4. 「模拟」按当前账号和输入数据调用 Runtime Simulate，显示命中的条件路径及候选人。模拟会展示审批的两种可能结果，不创建待办、不触发业务执行。申请人不能审批自己的申请。
5. 「保存」保留草稿，「保存并启用该版本」立即发布。运行中的申请沿用原版定义。通过「审批中心 → 待我审批」处理 Runtime 已分配给自己的任务。同一申请有多个本人待办时，在详情中选择处理节点。已处理的记录和抄送分别在「我已审批」和「抄送我的」。
6. 「高级配置」中的处理时限和升级等待时间都按小时填写。到达处理时限后再经过升级等待时间，后台将任务交给 Runtime 在升级角色中解析出的人员。轮询间隔 30 秒，超时不会自动通过。审批人所在角色和上级由 Identity 在节点激活时解析。
7. 业务执行失败时管理员可在「全部审批」重试，业务申请在原入口撤回，手动申请可在审批中心撤回。

## 运行方式

Console 使用 domainry-runtime v0.1.379 的 WorkflowValidateGraph、WorkflowProcessEngine.Start、DecideTask、Simulate 和 WorkflowApplicationService.ProcessApprovalDeadlineTimer。每个实例的 Runtime 快照、节点、任务、事件和计时请求与审批记录在同一 SQLite 事务中按版本保存。后台扫描已到期的计时请求，具体转交由 Runtime 执行。当前入口提供触发、条件、审批和抄送，业务结果由原所属服务执行。

Identity 和 Console 需要共享独立的 PRAXIS_WORKFLOW_DIRECTORY_KEY，使用随机生成的 32 字节密钥的 64 位十六进制编码。Console 通过 IDENTITY_ENDPOINT 调用内部签名接口获取当前企业的有效用户、上级、角色及授权关系。请勿将此接口公开到外部。
 
## 接入业务服务

Compose 中为三个服务分别设置独立、随机的 32 字节密钥，使用 64 个十六进制字符表示。环境变量为 PRAXIS_CONTROL_WORKFLOW_KEY、PRAXIS_USAGE_WORKFLOW_KEY、PRAXIS_PLUGINS_WORKFLOW_KEY。不要提交密钥。各服务只接收自己的 PRAXIS_WORKFLOW_KEY。Console 从 PRAXIS_WORKFLOW_SOURCES 读取连接列表。工作流存储默认使用持久卷中的 data/workflows.sqlite，部署一个 Console 实例。

每个连接包含 Name、URL 和 Key。新增业务时由所属服务在内网 POST /internal/workflow/v1 返回触发项和申请快照，Key 使用连接名加点号作为前缀。请求与响应分别使用 HMAC-SHA256 验证，响应签名覆盖请求随机数和原始响应字节。签名只保证真实性和完整性，跨主机传输应使用受保护的网络和 TLS。不得将内部端点转发到浏览器。

- 查询请求携带 Tenant、At 和 Nonce。响应 Sources 提供 Key、Name、Metric、Result，Items 必须覆盖所有仍可处理的申请。申请标识在企业和触发项内唯一且不可复用。读取不完整应返回错误，避免将缺失项目当成撤回。单次响应上限 16 MiB。
- 执行请求包含同一企业、业务来源和申请 ID，并携带 Run、Flow、Version、Reviewer、Decision、Note 及必要的业务确认。只允许对不可变的原申请执行。重复提交同一结果必须幂等。业务端保留资源范围、版本、扫描、二次验证和执行权限校验。
- 服务端每 30 秒检查已配置企业，打开审批中心或配置页也会刷新。决定先落盘再交付。进程中断遗留的待执行结果在一分钟后由后台恢复。明确失败的结果由管理员重试。
- 受管 GitHub 的临时只读、成员、团队、保护规则和解冻申请通过流程后仍需在 GitHub 管理页按仓库策略完成验证与执行。代码评审及合并沿用 GitHub 的独立机制。

## 设计器来源

界面来自 domainry-plane 提交 6b2110e7 归档的 froudend_backup/domainry-admin/src/features/system。组件位于 frontend/src/workflow/admin，Designer.tsx 负责将企业目录、业务对象和保存操作传给原版对话框。可配置项清单由适配层提供。当前 Runtime 没有旧版的 WorkflowAuthoringDomain 接口。

@domainry/ui 为私有 npm 本地包，安装前需要保证 frontend/package.json 所指的相对路径存在。当前目录布局为 ~/Projects/praxis-console 和 ~/Domainrys/domainry-plane。
