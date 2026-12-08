# token-speed

## Purpose

定义 TUI 中生成速度、首 token 延迟及跨消息统计的可观察口径。

## Requirements

### Requirement: 仅在 TUI 显示

速度统计 SHALL 仅在 ctx.mode=tui 且 hasUI 时工作，发布 token-speed 状态项，不单独替换 footer。整体布局 SHALL 遵守 [rolling-token-status](../rolling-token-status/archive.md)。

#### Scenario: 非交互模式或关闭会话

- **WHEN** 运行于 RPC/JSON/print 或会话关闭
- **THEN** SHALL 不启动该模式的速度显示；关闭时停止渲染定时器并清除已发布状态

### Requirement: 延迟平均值

首 token 延迟 SHALL 从请求发出事件到首个 text/thinking/toolcall delta 计算，保留最近 5 次请求的平均值；无请求事件时 SHALL 使用消息开始时间作为回退。

#### Scenario: 首个 delta 与下一请求等待

- **WHEN** 首个 delta 到达
- **THEN** SHALL 立即显示平均延迟，不等待消息结束；0ms 也是有效样本
- **AND** 后续消息开始或尚无 delta 的等待阶段 SHALL 保留已有平均延迟

### Requirement: 消息统计与估算回退

消息结束时 SHALL 优先使用正数 usage.output，否则使用 text/thinking/toolcall delta 的估算 token；中日韩等覆盖字符按约 1 token/字符，其余按约 4 字符/token。生成时间 SHALL 从首个 token 起到消息结束，不计首包等待。

#### Scenario: 代理整段缓冲或有效跨度不足

- **WHEN** 首末 delta 间隔小于 300ms，或 token 数不为正
- **THEN** SHALL 不把该消息加入速度聚合，保留其他有效消息统计与延迟；无速度样本时不显示速度占位值

#### Scenario: 完整流结束

- **WHEN** 响应具备有效时间跨度
- **THEN** SHALL 将消息 token 数与生成时长加入最近十分钟聚合
- **AND** MUST 不额外展示该条消息的平均速度或瞬时速度

### Requirement: 最近十分钟聚合

最近 10 分钟速度 SHALL 为已完成有效消息的总 token 除以总生成时长，不是消息速度的简单平均；MUST 不计消息间空闲或工具执行时长。

#### Scenario: 多条消息与新会话

- **WHEN** 有多条有效消息完成
- **THEN** SHALL 聚合结束时间仍在窗口内的记录
- **AND** 新会话 SHALL 清空记录与延迟样本，不继承上一会话统计

#### Scenario: 窗口过期

- **WHEN** 后续消息开始、首 delta、消息结束或活动消息期间每 250ms 刷新时，记录已超出十分钟窗口
- **THEN** SHALL 排除过期记录；若无有效记录则隐藏速度，只保留仍可用的延迟

### Requirement: 精简显示

速度小于 100 时 SHALL 保留一位小数，达到 100 时 SHALL 显示整数；延迟小于 1000ms 时 SHALL 显示毫秒，否则 SHALL 以一位小数秒显示。存在速度时 SHALL 以 🚀 为前缀，速度在前、延迟在后，用 ` · ` 分隔；MUST 不显示 TTFT 标签、估算标记或第二个速度值。

#### Scenario: 两项统计均可用

- **WHEN** 长窗口速度为 63.7 tok/s，平均首 token 延迟为 5500ms
- **THEN** SHALL 显示 `🚀 63.7 tok/s · 5.5s`

#### Scenario: 仅有延迟或尚无数据

- **WHEN** 尚无有效速度记录但平均延迟为 800ms，或尚无任何样本
- **THEN** SHALL 分别仅显示 `800ms`，或不发布状态；不得编造默认数值或产生孤立分隔符
