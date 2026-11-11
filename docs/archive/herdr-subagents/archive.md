# herdr-subagents

## Purpose

定义当前 Pi 会话的子代理工作数对 herdr-core 根状态的影响，不改变子代理本身的调度或权限。

## Requirements

### Requirement: 启用边界

本能力 SHALL 仅在 TUI、stdout TTY、非空 HC_TERMINAL_ID、PI_PROGRAM_STATUS 不为 0 且 PI_SUBAGENT_CHILD 不为 1 时启用。MUST 不向 RPC/JSON/print 或普通终端写入额外状态序列。

#### Scenario: herdr-core 交互会话

- **WHEN** 启用条件满足且宿主提供 Terminal.setProgramStatus
- **THEN** SHALL 通过宿主 OSC 7501 根状态协议工作，不修改 herdr 托管集成
- **AND** 此能力不承担旧 HERDR_SOCKET_PATH 协议的状态修复

### Requirement: 运行中子代理计数

当前会话实际 running 的子代理实例 SHALL 分别计数；MUST 不把 queued/pending、已完成/失败/暂停、工作流协调器或 host command 当作运行中的子代理。

#### Scenario: 并行、链式、工作流和嵌套子代理

- **WHEN** 状态包含多个同名 agent 实例、已结束步骤或嵌套运行
- **THEN** SHALL 按实例及稳定步骤身份计算，不按名称合并，不重复计算容器与其步骤
- **AND** 已结束协调器下仍独立工作的子代理 SHALL 按运行状态计入

### Requirement: 工作状态覆盖及恢复

运行数为正时，根状态 SHALL 为 working，消息 MUST 为 正在工作的 subagent：N；herdr JSON 中消息字段 SHALL 为 status.msg。

#### Scenario: 主代理已结束但子代理继续

- **WHEN** 主代理报告 done/idle 而仍有运行中的子代理
- **THEN** SHALL 保持 working 并显示当前数值
- **AND** 运行数归零 SHALL 恢复最近的 Pi 原生状态，而不是固定改为 idle

### Requirement: 等待用户和清除状态优先

原生 blocked/question、blocked/permission、blocked/auth 与 clear MUST 不被工作数覆盖。

#### Scenario: pi-herdr-ask 问卷

- **WHEN** 问卷等待用户回答或取消
- **THEN** SHALL 保持 blocked/question，不因子代理数变化而改回 working
- **AND** 问卷关闭后仍有子代理时 SHALL 恢复 working/count；两种包装加载顺序均不得破坏恢复
- **AND** 卸载自身包装时 MUST 不移除其他扩展后来安装的包装

### Requirement: 前台和后台归属

本能力 SHALL 观察当前会话的后台 status 快照及前台 subagent 工具/slash 进度；后台或工作流进度 MUST 不再作为前台重复计数。

#### Scenario: codemode 或 slash 启动前台调用

- **WHEN** 当前父会话通过 subagent 工具的嵌套调用或 slash 桥接执行前台子代理
- **THEN** SHALL 按进度中 running 步骤更新，结束/取消结果后撤销对应计数
- **AND** 本能力 MUST 不启动、停止或修改任何子代理，不向状态消息传播任务正文或用户答案

### Requirement: 会话替换与事件驱动刷新

本能力 SHALL 在开始/重载/恢复时读取后台状态，并在子代理变化事件后合并刷新；MUST 不增加常驻周期轮询。

#### Scenario: 旧请求迟到或会话关闭

- **WHEN** 关闭、重载或替换会话
- **THEN** SHALL 撤销自身覆盖、退订并清理临时定时器
- **AND** 旧会话的迟到回复 MUST 不改变新会话状态

### Requirement: 有界快照和失败降级

快照截断 SHALL 尝试按当前会话生命周期记录补全；补全仍不完整或数据部分无效时 MUST 不将已知计数当作精确总数，正数下界 SHALL 显示为 正在工作的 subagent：≥N。完整公开快照 MUST 保持无文件扫描的 RPC 路径。

#### Scenario: RPC 失败或两秒内无响应

- **WHEN** status RPC 出错、快照不支持或 2000ms 超时
- **THEN** SHALL 撤销后台覆盖，保留最新原生/前台状态
- **AND** 不凭过去数值永久维持 working，后续变化事件可重新恢复

#### Scenario: 第九个 workflow 步骤仍运行

- **WHEN** 公开快照只含前八个已完成步骤且第九个子代理仍运行
- **THEN** SHALL 从准确属于当前 session ID 或 session file 的生命周期记录恢复其运行计数
- **AND** 父记录缺失时的公开步骤与物化子记录 MUST 不重复计数，磁盘已验证的子记录 SHALL 优先于任意深度的陈旧公开子树
- **AND** 无法证明遗漏已补全时 MUST 保留下界标记，不把已可见的物化节点当作新增恢复

#### Scenario: 补全失败、超时或会话替换

- **WHEN** 文件读取失败、2000ms 内未完成或原会话关闭/替换
- **THEN** SHALL 保留可验证的公开快照下界与最新原生/前台状态，不永久维持历史工作数
- **AND** 超时或旧会话的迟到结果 MUST 不发布，补全过程中新到的变化 SHALL 合并后重新读取

### Requirement: 生命周期补全安全与资源边界

文件补全 SHALL 仅在 Linux 且可使用 `/proc/self/fd` 时以 no-follow 目录句柄逐级锚定访问；MUST 不在接口不可用时降级为存在祖先目录替换竞争的路径式读取。临时根 SHALL 支持 `PI_SUBAGENTS_TEMP_ROOT` 和当前用户默认临时目录，显式根可先规范化，后代符号链接 MUST 不被跟随。

#### Scenario: 路径竞争或不支持的平台

- **WHEN** run 目录被换为外部链接、状态文件是链接/特殊文件，或目录句柄访问不可用
- **THEN** MUST 不读取越界状态，接口不可用时 SHALL 仅保留公开快照下界
- **AND** 索引 SHALL 仅用于发现候选，不作为 running 或存活的证据；文件年龄 MUST 不用于猜测代理生死

#### Scenario: 超限和失败读取

- **WHEN** 每轮达到 256 个目录条目/候选、单文件超过 1 MiB、累计读取预算达到 8 MiB，或投影超过 4096 节点/32 层
- **THEN** SHALL 有界停止并保留不完整标记，不把部分结果声称为精确总数
- **AND** 已读取后发生错误的文件 MUST 仍消耗累计预算，不允许反复失败绕过上限

### Requirement: 兼容性和验收范围

本能力 SHALL 基于 Pi 1.5.0/1.5.2、pi-subagents 0.84.0 与 herdr-core 0.1.14 已验证的消息形状；生命周期补全 SHALL 支持原生 v3 及具有准确 sessionId 的无版本 workflow 包络，未知显式版本 MUST 降级。MUST 不把协议验收描述为未经执行的 Windows GUI 验收。

#### Scenario: 上游版本或界面差异

- **WHEN** 升级 subagents 或确认 Windows 图形界面显示
- **THEN** SHALL 分别检查公开 status 快照、额外 slash 桥接事件形状和 GUI 消息可见性
- **AND** 后台投影与 25ms 合并延迟不保证逐进程零延迟观测
