# Herdr 截断状态补全 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 修复公开快照截掉第九个运行步骤时 herdr 错误恢复 done/idle 的问题。

**Architecture:** 完整公开快照仍走现有纯投影；截断快照才进入本补丁的有界、会话隔离、只读生命周期文件补全器。补全器按稳定运行身份合并信息，给现有状态桥接返回精确数或已知下界；刷新仍由现有事件触发。

**Tech Stack:** TypeScript、Node.js >=22.19.0、node:test、Pi 公共扩展 API；无新增运行时依赖。

**Spec:** `docs/superpowers/specs/2026-11-11-herdr-truncated-activity-design.md`

## Global Constraints

- 仅修改 pi-qser3ne-patch，不修改 pi-subagents、Pi 核心、herdr 或 Tian 工作内容。
- 不修改全局安装或擅自 reload 正在运行的 Tian 父会话。
- 正常完整快照不增加磁盘扫描；补全只读、事件驱动，无周期轮询。
- 当前父会话 ID 或准确 session file 才能证明归属；不得使用包含匹配。
- 不把 pending/queued、workflow 协调器、host command 当作运行代理。
- blocked/question/permission/auth 和 clear 优先；归零恢复最新原生状态。
- 文件错误不编造运行数、不按文件年龄猜测生死、不无限保留历史 working。
- 文件协议是 pi-subagents 0.84.0 生命周期 v3 的版本化兼容边界；未知版本保守降级。

## Review Focus

- 完成父 workflow 下仍运行的独立子运行不得消失或重复计数（Task 1）。
- 当前会话 file 与 UUID 归属形式，以及其他会话的相似路径必须正确隔离（Task 2）。
- 状态文件在读取中被替换、删除或切换到符号链接不能越界或挂住（Task 2）。
- 只补全到部分数据时不得把下界显示成精确总数（Tasks 1–2）。
- 慢文件读取遇上 reload/新事件/原生 blocked，不得回写过时计数（Task 3）。

---

### Task 1: 实现生命周期记录的纯补全投影

**Files:**
- Create: `src/herdr-lifecycle-activity.ts`
- Modify: `src/herdr-activity.ts`（仅在共享投影或稳定身份确有需要时）
- Test: `test/herdr-lifecycle-activity.test.ts`

**Interfaces:**
- Consumes: `ActivityCount`、`countRunningSubagents(snapshot: unknown): ActivityCount`。
- Produces: `projectLifecycleActivity(snapshot: unknown, records: readonly unknown[], complete: boolean): ActivityCount`；输入为已经通过归属/路径校验的 v3 状态记录，不读取文件。

- [ ] **Step 1:** 添加失败测试：workflow 前八项 completed、第九项 running，公开快照 omitted.children=1。补全应 `{ count: 1, approximate: false }`；只使用快照的现有函数仍返回零下界。
- [ ] **Step 2:** 运行 `node --experimental-strip-types --test test/herdr-lifecycle-activity.test.ts`，确认因待实现接口失败。
- [ ] **Step 3:** 实现纯投影，以 runId/稳定步骤身份去重，支持 single、chain、parallel、workflow 以及公开快照中的嵌套记录。不从 workflow 整体 running 推断代理运行；物化子记录覆盖父步骤的陈旧状态，无法确认嵌套完整性时保留 approximate。
- [ ] **Step 4:** 添加并通过：超过八个运行步骤；父步骤和物化子运行只计一次；父终态子仍 running；queued-only/host-only 为零；完成归零；缺失记录/无效字段为下界；保留公开快照独有的已知嵌套工作。
- [ ] **Step 5:** 运行该测试和 `test/herdr-activity.test.ts`，通过后提交 Task 1 相关文件。

### Task 2: 实现有界、会话隔离的生命周期读取器

**Files:**
- Create: `src/herdr-lifecycle-reader.ts`
- Test: `test/herdr-lifecycle-reader.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `projectLifecycleActivity`。
- Produces: `readLifecycleActivity(snapshot: unknown, options: { sessionIds: readonly string[]; root?: string; signal?: AbortSignal }): Promise<ActivityCount>`。root 指向 async-subagent-runs；省略时按 PI_SUBAGENTS_TEMP_ROOT 或当前用户临时根解析。

- [ ] **Step 1:** 在 mkdtemp 夹具中写入 `.active-runs/<runId>`、workflow 与第九项物化子运行 status.json；测试应得到精确 count=1，其他会话记录不计入。
- [ ] **Step 2:** 运行 `node --experimental-strip-types --test test/herdr-lifecycle-reader.test.ts` 确认失败。
- [ ] **Step 3:** 实现异步目录/文件读取。只读快照已知 run 和 active-run 索引发现的候选；每轮最多 256 个目录条目/候选文件，单文件最多 1 MiB、累计 8 MiB、投影最多 4096 节点和 32 层。命中任何限制则保留 approximate；索引不可用不声称发现完整。未知版本、非法 ID、非普通文件、符号链接或越界路径拒绝。用文件句柄校验/限量读取防止 stat 与 read 之间替换造成无界读取。
- [ ] **Step 4:** 添加测试：两种当前会话身份、相似但不等的其他会话路径、临时根覆盖、缺失/损坏 JSON、未知版本、目录与符号链接、大小/数量/深度预算、已删除记录、取消、缺失索引和索引空但快照仍有运行记录。无法验证的数据不能产生虚构 running。
- [ ] **Step 5:** 运行 Tasks 1–2 的测试和 `npm run typecheck`；全部通过后提交读取器及测试。

### Task 3: 接入刷新生命周期并验证可观测结果

**Files:**
- Modify: `src/herdr-subagents.ts`
- Modify: `test/herdr-subagents.test.ts`
- Modify: `docs/archive/herdr-subagents/archive.md`
- Modify: `docs/herdr-subagents.md`
- Modify: `CHANGELOG.md`
- Create: `docs/superpowers/specs/2026-11-11-herdr-truncated-activity-verification.md`

**Interfaces:**
- Consumes: Task 2 的 `readLifecycleActivity`、现有 bridge 的 `setActivity(count, approximate)`。
- Produces: 完整快照走原路径；截断快照在当前会话上下文内补全，完成后再 publish；同轮只能有一个请求/补全流水线。

- [ ] **Step 1:** 添加集成失败测试：模拟第九项运行的真实截断形状和临时状态目录；RPC 成功后最终必须上报 `working / 正在工作的 subagent：1`，不能停留 done。随后改为 completed 并发出变化事件，应恢复最新原生 done。
- [ ] **Step 2:** 运行 `node --experimental-strip-types --test test/herdr-subagents.test.ts` 确认该新增场景失败。
- [ ] **Step 3:** 将 RPC 收到的截断快照交给 reader；pending 覆盖 RPC 和补全过程，新变化设置 dirty 并在结束后重读；dispose 取消补全并阻止迟到结果发布。保存当前会话 UUID 和准确 session file，不保留任务正文。完整快照、RPC 错误/超时维持原行为。
- [ ] **Step 4:** 添加并通过：完整快照不读取文件、补全中事件保留、补全失败不永久保留旧 working、reload/shutdown 取消、迟到结果隔离、blocked 优先、前台与后台计数不重复。扩展测试 fixture 等待真实异步 I/O，不依靠任意 sleep。
- [ ] **Step 5:** 运行 `npm run typecheck && npm test`，确认全部通过；自审 diff，重点复核 Review Focus 五项与文件访问边界。
- [ ] **Step 6:** 通过不调用模型的独立 herdr-core 测试终端验证截断补全后的 working/count、完成恢复以及 blocked 优先；正常退出并删除测试终端。不得向 Tian 输入命令或重载。
- [ ] **Step 7:** 更新行为档案、操作页、CHANGELOG 与验证记录，区分离线夹具、真实协议验证和安装副本生效。复验测试后提交 Task 3 文件。

## 交付边界

使用隔离 worktree 实施；完成后报告分支/路径、验证结果和安装生效步骤，不擅自 merge/push 或切换全局安装。修复只影响 herdr 根状态汇总，不改变 peer_list 自身的父代理 idle 语义。
