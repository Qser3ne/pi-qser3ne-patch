# Herdr 截断补全验证记录

## 范围

分支 `fix/herdr-truncated-activity`，仅修改 pi-qser3ne-patch；未修改全局 pi-subagents、Pi 核心、herdr 或 Tian 的任务文件，未向 Tian 输入命令或重载。

## 自动化证据

- 初始基线：209 单元测试 + 4 集成测试通过。
- RED：端到端第九项场景实际报告 done/parent，预期 working/count 1；接入补全后 GREEN。
- RED→GREEN：排队启动占位不能计为 running；其他索引记录不能替可见树消除截断标记；实际 0.84 无版本 workflow 包络须兼容；临时根别名需先规范化。
- 类型检查及全套测试：237 单元测试 + 4 集成测试通过（最终审查后重新运行并更新）。
- 覆盖：workflow/物化子运行去重、终态父容器的独立子运行、queued/host 排除、完成归零、session ID/file 严格隔离、根覆盖、坏文件/版本/路径/符号链接、读取中替换、字节/目录/节点预算、取消/超时、I/O 中变化合并、重载迟到结果及 blocked 优先。

## 只读现场对照

使用已安装 pi-subagents 的公开投影函数重建 Tian 状态快照，未调用模型或子代理控制接口。观测 `omitted.children=4`、旧投影 `{count:0, approximate:true}`，补全读取器得到 `{count:1, approximate:false}`。现场仍在变化，此记录不是固定回归测试，也不代表 Tian 已加载修复。

## 真实 PTY / herdr-core 协议

Ubuntu、Node.js 22.23.4、Pi 1.5.2；独立 `herdr-truncated-qa` 终端使用 `--offline --no-session -ne -ns -np -nc --no-mcp`，只加载状态桥接和 `tests/helpers/herdr-truncated-driver.mjs`。

驱动的公开快照始终只含前八个完成步骤，生命周期夹具包含第九个实际步骤。已观察：

1. `/herdr-truncated-count 1` → `working / 正在工作的 subagent：1`。
2. `/herdr-truncated-block 1` → `blocked / question`。
3. 显式解除夹具模拟等待 → `working / 正在工作的 subagent：1`。
4. `/herdr-truncated-count 0` → `done / truncated QA`（需要等待事件合并与文件读取，不能用 send 刚返回时的瞬时值判断）。

herdr 正常拒绝向 blocked 终端输入；仅在确认是本测试驱动的模拟状态后使用 `send --force` 解除，不触碰真实用户问卷。验收不调用真实模型、不启动真实子代理，不冒充 Windows GUI 验证。测试终端正常退出后删除。

## 生效边界

原始主工作区和全局 Git 固定安装仍在原提交。修复完成不等于安装已更新；交付时应明确分支、隔离工作区、验证及后续合并/加载/reload 步骤。本轮不擅自合并、推送、修改全局 settings 或切换 Tian 的运行时。
