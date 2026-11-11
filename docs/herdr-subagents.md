# herdr 子代理工作状态

working 状态、运行数口径、启用条件、等待优先级与失败降级的唯一现状定义见 [herdr-subagents 档案](archive/herdr-subagents/archive.md)。本页保留生效与离线验收操作。

## 生效方式

本功能从本包唯一入口 `src/index.ts` 初始化。若 Pi 已加载**包含本次变更的本地源码**，执行 `/reload` 即可；若加载的是 Git/npm 安装副本，必须先更新那个副本，单改开发仓库或只执行 `/reload` 不会更新安装提交。本次开发没有修改全局安装、settings 或其他仓库。

## 截断快照补全

公开状态快照默认只保留有限子节点。截断时，本补丁会只读当前用户临时根中的活动索引及当前会话生命周期状态，补回第九项及之后实际 running 的子代理；完整快照仍走原 RPC 路径，不增加文件扫描或周期轮询。

文件补全仅在 Linux 且可使用 `/proc/self/fd` 的目录句柄锚定访问时启用；其他系统或接口不可用时保留公开快照下界，绝不退回不安全的路径式读取。兼容 pi-subagents 0.84.0 的原生 v3 状态和不带版本字段的 workflow 状态，两者均要求准确匹配当前 session ID 或 session file。`PI_SUBAGENTS_TEMP_ROOT` 非空时使用指定临时根，否则采用当前用户临时目录。未知版本、路径越界、损坏或超限文件不作为完整数据；已知正数仍以 `≥N` 表示下界。文件不可用时不能保证恢复被截掉的代理，保留原有失败降级，不编造运行数量。

补全只影响 herdr 根状态，不改变 `peer_list` 中父会话自身的 idle/busy 语义。开发分支通过测试不代表已安装 Git 固定版本自动生效；安装或加载修复版本后需在合适时机 `/reload`。不要为了更新状态而中止正在运行的子代理。

## 验证

```bash
npm run typecheck
npm test
```

回归覆盖运行数投影（并行/链式/工作流/嵌套/截断）、前台执行与取消、slash、问卷包装顺序、超时与迟到回复、会话重载、非启用环境、统一入口组合，以及真实 Pi ProgramStatusReporter 的去重行为。

### 无模型的真实 herdr-core 验收

从仓库工作目录启动，仅加载本扩展和有限测试驱动；驱动模拟 status RPC，不调用模型，也不启动真实子代理：

```bash
herdr-core run --bg --no-notify --no-parent --name herdr-subagent-qa \
  --cwd "$PWD" -- pi --offline --no-session -ne -ns -np -nc --no-mcp \
  -e ./src/herdr-subagents.ts \
  -e ./tests/helpers/herdr-subagents-driver.mjs

env -u HC_TERMINAL_ID herdr-core send herdr-subagent-qa '/herdr-subagents-count 2'
herdr-core get herdr-subagent-qa --json
# status: {"app":"pi","msg":"正在工作的 subagent：2","state":"working"}

env -u HC_TERMINAL_ID herdr-core send herdr-subagent-qa '/herdr-subagents-count 1'
# get: working + 正在工作的 subagent：1

env -u HC_TERMINAL_ID herdr-core send herdr-subagent-qa '/herdr-subagents-count 0'
# get: done + offline QA

herdr-core keys herdr-subagent-qa ctrl+d
# 等待 get 显示 state=finished 后再删除，不能删除仍运行的终端。
herdr-core rm herdr-subagent-qa
```

### 截断场景离线协议验收

同样可用 `tests/helpers/herdr-truncated-driver.mjs` 替换上方驱动，在独立测试终端执行：

```text
/herdr-truncated-count 1   # 前八项完成，第九项 running：working/count 1
/herdr-truncated-block 1   # blocked/question
/herdr-truncated-block 0   # working/count 1
/herdr-truncated-count 0   # done / truncated QA
```

驱动只写自己的可删除临时夹具；不调用模型、不启动真实子代理。herdr 会拒绝向 blocked 终端直接 send；确认这是独立夹具的模拟等待后，用 `herdr-core send --force <测试终端> '/herdr-truncated-block 0'` 解除。不要对真实用户问卷这样操作。用完正常退出并删除独立测试终端。

2026-11-08 已在 Ubuntu、Node.js 22.23.4、Pi 1.5.0、herdr-core 0.1.14 上执行上述验收；额外同时加载 `pi-herdr-ask/src/index.ts` 与该仓库的真实问卷驱动，观察到：

```text
working / 正在工作的 subagent：2
working / 正在工作的 subagent：1
blocked / question
working / 正在工作的 subagent：1  （Esc 取消问卷）
done / offline QA                （运行数归零）
```

该测试快照始终含一个 queued 子代理和一个 running host command，归零时仍恢复 done，验证它们未被计入。测试终端已正常退出并删除。此记录证明真实 PTY/OSC/herdr-core 消息链路及真实问卷兼容，不冒充真实模型子代理负载或 Windows GUI 验收。
