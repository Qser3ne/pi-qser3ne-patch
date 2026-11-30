# Native Footer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 恢复 Pi 原版 footer，今日 token / CH 改为标准状态项，保留其他功能。

**Architecture:** 保留 createRollingUsageController 的统计实现，增加薄适配层管理 setStatus 和生命周期。移除内置 pi-statusline 与专属工具、测试、依赖；用原版 footer 集成测试取代第三方渲染测试。

**Tech Stack:** TypeScript、Node.js node:test、Pi 扩展 API、npm lockfile。

**Spec:** `docs/superpowers/specs/2026-11-30-native-footer-design.md`

## Global Constraints
- Node.js >=22.19.0；保留现有 Pi peerDependencies。
- 不调用 setFooter，不仿制原版布局；不改变 collector 口径或独立 /token 命令。
- 只修改开发仓库；不自动提交、推送、修改全局配置或已安装副本。
- 保留个人配置、凭据、sessions 和历史设计记录。
- 保留 src/statusline.ts（Sub2API 额度逻辑），只移除第三方状态栏实现。

## Review Focus
- 旧会话扫描晚返回：不能发布旧值，关闭后不能复活状态。
- 非 TUI/无 UI：不扫描、不发布今日状态。
- 模型范围在扫描中变化：保留现有 stale-result/single-flight 行为。
- 原生 footer 窄屏截断：不要求状态全部可见，渲染宽度必须合法。
- 生产安装无 devDependencies：唯一入口仍可加载、无 /statusline、其余命令不丢失。

---

### Task 1: 标准今日统计状态项与入口切换

**Files:**
- Create: `src/today-token-status.ts`, `test/today-token-status.test.ts`
- Modify: `src/index.ts`, `src/rolling-token-usage.ts`（仅注释，如需要）
- Test/modify: `test/unified-plugin.test.ts`, `test/runtime.test.ts`

**Interfaces:**
- Consumes: `createRollingUsageController(options)` 的 start(ctx, changed)、refresh(ctx, immediate?)、getText()、dispose()。
- Produces: `registerTodayTokenStatus(pi: ExtensionAPI, controller?: ReturnType<typeof createRollingUsageController>): void`，默认使用 getAgentDir() 创建控制器；第二参数仅用于可控测试。
- 状态 key `today-token-usage`，值 `📊 today ${controller.getText()}`；初始 `📊 today …`，失败 `📊 today unavailable`。

- [ ] **Step 1: 写失败测试。** 使用可控 controller 和 setStatus 记录器，断言 session_start 发布初值和回调更新；session_switch/session_tree 替换上下文、清除旧 key；session_shutdown dispose 并清除，晚回调不发布；turn_end/agent_end/model_select 调 refresh；rpc/json/print/hasUI=false 不 start、不发布。修改 unified 用例断言无 /statusline、无 setFooter 调用，仍有 daybreak/fast/usage 等命令，无 token 重复注册。
- [ ] **Step 2: 运行失败测试。** `node --experimental-strip-types --test test/today-token-status.test.ts test/unified-plugin.test.ts`，应因缺少适配层/旧 footer 断言失败。
- [ ] **Step 3: 实现适配层及入口切换。** 用 generation 或 owner token 屏蔽旧回调；清理时先失效再 dispose；仅 TUI+hasUI 启用。替换 index.ts 的 statusline 导入/调用，保留其余注册顺序，更新 runtime.test.ts 对命令的断言。
- [ ] **Step 4: 运行定向测试。** 上述测试加 `test/rolling-token-usage.test.ts test/runtime.test.ts` 应全部通过，含现有跨午夜、模型范围、single-flight 回归。
- [ ] **Step 5: 检查 diff。** 用户要求不自动提交，暂不 commit。

### Task 2: 移除第三方状态栏及生产/原生渲染验证

**Files:**
- Remove: `vendor/pi-statusline/`, `scripts/vendor-pi-statusline.mjs`, `test/rolling-statusline.test.ts`
- Modify: `package.json`, `package-lock.json`, `test/rolling-vendor.test.ts`, `test/bundled-loader.test.ts`, `tests/daybreak.integration.test.mjs`, `tests/helpers/daybreak.mjs`
- Modify: `src/daybreak.ts`, `src/token-speed.ts`（过时的第三方 owner 注释）

**Interfaces:**
- Consumes: Task 1 的统一入口和 today-token-usage 标准状态项。
- Produces: 不依赖 @narumitw/pi-statusline 的开发/生产安装；真实宿主原生 footer 渲染测试。

- [ ] **Step 1: 写失败测试。** bundled-loader 不解析独立 statusline 包，断言 /statusline 不存在，保留 provider/login/原有命令验证；以完整最小 ctx 调用生命周期，setFooter 设为 assert.fail。将 Daybreak 第三方渲染用例替换为当前锁定 Pi 的真实 FooterComponent，提供 daybreak、today-token-usage 等 extension statuses，宽屏包含发布文本，8/16/40/100 列可渲染且可见宽度不超限。增加 manifest 无第三方状态栏依赖/脚本断言。
- [ ] **Step 2: 运行失败测试。** `node --experimental-strip-types --test test/bundled-loader.test.ts tests/daybreak.integration.test.mjs`，确认旧入口/依赖导致失败。
- [ ] **Step 3: 删除专属实现并更新依赖。** 精确删除所列第三方实现/生成测试；rolling-vendor 只保留纯 collector provenance 回归；删除 devDependency 和 vendor:pi-statusline 脚本，用 npm 更新锁文件。保留 pi-usage 所需 pi-tui-kit，不误删其依赖。移除 PI_STATUSLINE_DIR 分支及不再需要的导入，修正过时注释。
- [ ] **Step 4: 验证。** `npm test && npm run typecheck` 应通过。若共享目录中的 node_modules 是 Linux 安装，使用匹配环境或隔离任务目录安装，不破坏远端依赖；报告命令和实际环境。
- [ ] **Step 5: 检查 diff。** 无 pi-statusline 运行引用，src/statusline.ts 额度模块与其他扩展保留；不 commit。

### Task 3: 更新文档与最终检查

**Files:**
- Modify: `README.md`, `CHANGELOG.md`, `docs/rolling-token-status.md`, `docs/daybreak.md`
- Modify as needed: 工作区上层 `README.md`（仅存在不再成立的描述时）

**Interfaces:**
- Consumes: 前两项的原生状态显示与依赖清理。
- Produces: 当前可执行的迁移说明与验证结果。

- [ ] **Step 1: 更新当前文档。** 说明原生 footer、今日状态文本/范围/刷新、窄屏可能截断、移除 /statusline；独立状态栏不能启用；旧 pi-statusline.json 不再读取但不删除。明确工作区变更不更新固定 Git 安装副本，当前不部署、不推送。历史 archive/spec/plan 保留并注明已被新方案取代（用当前操作页链接即可）。
- [ ] **Step 2: 最终验证。** `npm test`、`npm run typecheck`、`git diff --check`；rg 排查当前代码/manifest/当前文档中的第三方引用，区分历史记录与有效说明。
- [ ] **Step 3: 自查完整 diff 并报告。** 说明改动路径、测试结果、未改部署配置和需 reload 的边界；未通过不得宣称完成。独立 review 仅在用户授权后调用；不自动 commit/push。
