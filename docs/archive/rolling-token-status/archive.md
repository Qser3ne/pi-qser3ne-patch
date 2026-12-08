# rolling-token-status

## Purpose

定义统一 TUI 状态栏中本机时区今日零点至当前的 token 总量、缓存命中率及其配置和生命周期边界。

## Requirements

### Requirement: 原生状态栏兼容

本包 SHALL 复用宿主原生 footer 的实时路径、上下文、模型及设置，重排为三行，MUST 不要求第三方状态栏。宿主不兼容或已有其他 footer owner 时 SHALL 不抢占 UI，今日统计回退标准状态项并提示；关闭或重载 SHALL 恢复同一原生实例，不销毁宿主组件。

#### Scenario: 加载统一扩展

- **WHEN** 在 TUI 启用本包且宿主兼容、未并行启用其他 footer owner
- **THEN** SHALL 显示三行布局并保留其他扩展状态
- **AND** MUST 不额外注册 /token 或 /token-usage，独立查询扩展可继续提供这些命令

#### Scenario: 宿主布局不兼容或被其他扩展替换

- **WHEN** 不能安全识别原生布局，或其他 footer owner 替换了本包包装
- **THEN** SHALL 保持宿主或新 owner 的渲染，不擅自重建未知行或抢占恢复
- **AND** 回退状态 SHALL 随包装销毁或会话关闭而清理

### Requirement: 当前模型列表的今日窗口

统计 SHALL 聚合本机跨项目、跨会话的已保存历史，使用运行 Pi 的本机时区今日 00:00 至查询开始时刻的日历日窗口，范围两端包含在内；零点 SHALL 按本地日历计算，包括夏令时变化，MUST 不用固定 24 小时回退替代。模型范围 SHALL 使用 scopedModels，空列表时使用 modelRegistry.getAvailable()。统计本身 MUST 不请求模型服务、不调用服务商账单或认证刷新接口；数值 MUST 不被描述为跨机器总量或远端账单。

#### Scenario: 查询跨会话用量

- **WHEN** 后台执行一次统计
- **THEN** SHALL 读取默认 sessions 根目录和当前 sessionManager.getSessionDir()，只累计窗口内且属于当前模型列表的记录
- **AND** SHALL 使用固定截止时刻，不把查询开始后的记录加入该次结果
- **AND** SHALL 沿用固定统计模块的重叠根去重、复制/分叉历史去重、子代理用量协调规则，不把父汇总与已覆盖的子记录重复相加

#### Scenario: 今日边界与跨日

- **WHEN** 扫描已保存历史或日期跨过本地午夜后再次刷新
- **THEN** SHALL 仅累计本次查询所在本地日历日零点及之后、固定截止时刻及之前的记录
- **AND** token 总量与缓存率 SHALL 使用同一窗口，昨日及未来记录 MUST 不参与两项统计

### Requirement: 总量和缓存率显示

今日统计 SHALL 以 `📊 today` 为前缀，显示例如 `📊 today 12.3M CH 85.2%`，MUST 不额外显示 24h 文字或在扩展状态行重复。总量 SHALL 使用报告 totalTokens，按 K/M/B 紧凑格式显示；缓存率 SHALL 使用窗口总 cacheRead / (input + cacheRead + cacheWrite)，显示一位小数，MUST 不把输出加入分母或平均每条消息的命中率。

#### Scenario: 累计后展示

- **WHEN** 窗口总量为 12300000，普通输入 1000000、缓存读取 8520000、缓存写入 480000
- **THEN** SHALL 显示 `📊 today 12.3M CH 85.2%`

#### Scenario: 加载、空值或失败

- **WHEN** 首次扫描尚未返回、输入分母为零或查询失败
- **THEN** SHALL 分别显示 `📊 today …`、`CH —` 或 `📊 today unavailable`
- **AND** 无用量的有效报告 SHALL 显示 `📊 today 0 CH —`，不得把查询失败伪装成准确的零

#### Scenario: 报告包含警告

- **WHEN** 有效报告包含扫描、快照缓存或子代理协调警告
- **THEN** SHALL 仍直接显示总量和缓存率，MUST 不在总量前添加 `~`
- **AND** 警告存在与否 MUST 不改变统计数值或缓存率口径

### Requirement: 三行布局

第一行 SHALL 左侧显示原生路径、分支及可用会话名，右侧显示 provider、模型、思考等级及可用路由提示；第二行 SHALL 依次显示以 `🧠 `（图标后一个空格）为前缀的上下文、today、额度；MUST 隐藏上下文的 `(auto)` 文字但不改变实际自动压缩开关；第三行 SHALL 以 MCP 开头，紧接 token-speed，再展示其余状态的相对字母序。各状态 SHALL 按 key 分流，而非按文本猜测；MUST 不重复额度、不为速度另起第四行。

#### Scenario: 同时显示实时状态

- **WHEN** today、额度、MCP、速度和工作计时均可用
- **THEN** 第二行 SHALL 包含 `🧠 3.3%/272k 📊 today 37.7M CH 97.4% 🎫 codex 97% ↻ 4d8h` 形式的实时数值
- **AND** 第三行 SHALL 为 `🔌 MCP: 2 servers enabled 🚀 63.7 tok/s · 5.5s 0s` 形式；速度与延迟口径 SHALL 遵守 [token-speed](../token-speed/archive.md)

#### Scenario: 数据变化与状态缺失

- **WHEN** 模型、思考等级、分支、上下文或扩展状态更新或删除
- **THEN** SHALL 在下次渲染反映实时内容；不同 key 的相同文本不得相互误删
- **AND** 没有剩余扩展状态时 SHALL 不输出空白第三行；无 MCP 时 timing SHALL 按其 key 的相对字母序加入其他状态

#### Scenario: 终端变窄

- **WHEN** 一行超过可用宽度
- **THEN** SHALL 按可见列宽安全截断，保留 ANSI 配色及完整宽字符，不增加换行或输出超宽行
- **AND** 第一行 SHALL 先缩短路径，在宽度允许时为路径保留最多 12 列的前缀空间；第二行 SHALL 保持上下文、today、额度的展示顺序

### Requirement: 隐藏会话统计而保留真实记录

会话输入、输出、缓存读写、单次缓存率、费用及订阅标签 SHALL 仅在状态栏统计展示中隐藏，MUST 不修改真实用量或费用记录。

#### Scenario: 计费数据与类似统计文字并存

- **WHEN** 会话有用量且模型名或其他扩展状态包含类似 `↑629k`、`$9.999 (sub)` 的文本
- **THEN** SHALL 仅移除原生会话统计字段，保留模型及其他状态的文字；关闭包装后原生统计 SHALL 恢复

### Requirement: 异步刷新与迟到结果隔离

统计 SHALL 仅在 mode=tui 且 hasUI 时运行，启动或会话替换时刷新，模型选择及轮次/agent 完成事件合并触发 250ms 刷新，并每 60000ms 刷新。扫描 MUST 不在 render 内执行，同一控制器 MUST 至多存在一次运行中的扫描；会话、模型范围变化及关闭后的迟到结果 MUST 不覆盖当前显示。

#### Scenario: 扫描期间改变模型列表

- **WHEN** 模型范围在扫描期间发生变化，包括未发出 model_select 的模型列表更新
- **THEN** SHALL 在发布成功或失败结果前重新检查当前范围，丢弃旧范围结果并串行安排新扫描
- **AND** 更换会话或关闭后 SHALL 使旧结果失效并清理事件防抖和周期定时器

#### Scenario: 空闲观察其他会话

- **WHEN** 本会话无新轮次但其他会话增加用量，或本机日期跨过午夜
- **THEN** SHALL 在后续周期刷新后反映新聚合结果

### Requirement: 缓存与独立安装边界

统计 SHALL 复用 pi-token-usage/cache-v1 快照路径及格式，运行时 MUST 不依赖同级开发仓库。开发目录修改 MUST 不被描述为已更新 Pi 管理的固定 Git 安装副本。

#### Scenario: 使用开发目录或固定安装副本

- **WHEN** 本包运行或开发者修改开发副本
- **THEN** 统计 SHALL 使用包内的固定统计模块，独立 /token 命令仍可复用同一磁盘快照
- **AND** 独立 /token 24h 与 /token-usage SHALL 保持滚动近 24 小时语义，不随状态栏改为今日窗口
- **AND** 已安装的固定 Git 副本 SHALL 只有在显式更新其来源并重载后才采用新实现
