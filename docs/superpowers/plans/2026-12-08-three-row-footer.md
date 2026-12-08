# Three-row Footer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 实现用户指定的三行 footer，MCP 后仅展示 TTFT 与长窗口平均速度。

**Architecture:** 沿用 host-owned FooterComponent 包装和 today controller，重排宿主路径、统计、模型信息，并从 status map 按 key 将额度移至第二行、timing 紧接 MCP。精简 token-speed 发布内容，不修改其 TTFT/长窗口统计口径或 vendor。

**Tech Stack:** TypeScript、Pi FooterComponent / pi-tui、node:test。

**Spec:** `docs/superpowers/specs/2026-12-08-three-row-footer-design.md`

## Global Constraints
- 不改采集范围、today 切日/远程查询、额度计算、MCP、自定义命令、认证或费用记录；不修改 vendor 源码。
- 不再为 token-speed 单独增加第四行；没有状态不生成空白第三行。
- 保留实时数据、ANSI 配色、宽字符安全；窄屏按终端可用宽度截断，不增加换行。
- TTFT 仍为最近 5 次首 token 延迟均值，速度仍为最近 10 分钟内已完成消息的 token/生成时间加权平均。
- 本轮不自动提交、推送或部署。

## Review Focus
- 原生统计先被窄屏截断时，仍须保护上下文及模型信息，不泄露已隐藏会话统计。
- ANSI、CJK、emoji、模型名内部空格不能破坏拆分或可见列宽。
- 状态被更新、删除或内容相同，不应出现重复额度或误删不相关状态。
- footer 替换、shutdown/reload 与生产 bundle 模块身份差异应正确回退和恢复。
- 无 delta、零延迟、缓冲流、长窗口过期，不应重新显示第一个速度值或错误分隔符。

---

### Task 1: 精简 timing 发布格式

**Files:**
- Modify: `src/token-speed.ts`
- Test: `test/token-speed-lifecycle.test.ts`, `test/token-speed.test.ts`, `test/unified-plugin.test.ts`

**Interfaces:**
- Consumes: 现有 message/request 生命周期与 `usage.output`。
- Produces: `token-speed` status，格式 `🚀 40.0 tok/s · 800ms`，允许仅 TTFT 或无状态；不变的 `estimateTokens`、`fmt`、`fmtMs` 导出。

- [x] **Step 1: 更新并补充 failing tests**
  首消息无样本 `undefined`；首 delta `800ms`；两次 delta 间隔 500ms、output 20 时结束输出 `🚀 40.0 tok/s · 800ms`。下一消息开始和无 delta 结束保留同值；保留火箭，但不含 `~` 或第二个 tok/s。覆盖 0ms、5 样本均值、10 分钟过期、缓冲消息、真实 usage/估算回退、session 清理和非 TUI；统一入口断言完整新格式。
- [x] **Step 2: 验证红灯**
  Run: `node --experimental-strip-types --test test/token-speed*.test.ts test/unified-plugin.test.ts`；确认失败源于旧格式。
- [x] **Step 3: 实现精简发布**
  在 `tokenSpeedExtension(pi: ExtensionAPI): void` 内集中组合长窗口速度与 TTFT（速度在前并保留 🚀，首 token 延迟数值在后且不显示 TTFT 标签），移除首个瞬时/单消息速度展示，以及仅服务瞬时速度的冗余滑窗代码；保留必要生成计时、样本口径和刷新/清理机制。
- [x] **Step 4: 验证绿灯**
  重跑 Step 2 命令，全部通过。

### Task 2: 重排三行 footer 并回归生产加载

**Files:**
- Modify: `src/native-footer-today.ts`
- Test: `test/native-footer-today.test.ts`, `test/bundled-loader.test.ts`, `tests/daybreak.integration.test.mjs`
- Docs: `README.md`, `CHANGELOG.md`, `docs/archive/token-speed/archive.md`, `docs/archive/rolling-token-status/archive.md`, `docs/archive/extension-package/archive.md`（如档案引用过时，相关操作页同步）

**Interfaces:**
- Consumes: Task 1 的 `token-speed`，原生 footer 输出，`usage` / `sub2api-usage` 额度状态和其他标准 statuses。
- Produces: 不变的 `attachNativeFooterToday(ctx: ExtensionContext): { setText(text: string): void; dispose(): void }`，三行布局和原有兼容回退。

- [x] **Step 1: 更新并补充 failing tests**
  真实 FooterComponent 断言第一行同时含路径/分支及 `(openai-codex) gpt-6.1-sol • high` 且模型右对齐；第二行上下文以 🧠 开头，today 在额度之前；第三行 `🔌 MCP: 2 servers enabled 🚀 63.7 tok/s · 5.5s 0s`，行数 3，无重复额度。更新旧独立速度行/空白插入断言；覆盖 ANSI/CJK/emoji、极窄宽度、provider/model/thinking 动态变化、会话名/路由提示、状态删除与相同文本、无状态行、其他 footer 接管和 dispose 同实例恢复；bundle loader 补三行分流断言。
- [x] **Step 2: 验证红灯**
  Run: `node --experimental-strip-types --test test/native-footer-today.test.ts test/bundled-loader.test.ts`；确认旧布局失败。
- [x] **Step 3: 实现三行布局**
  修改 `attachNativeFooterToday` 的代理渲染，复用宿主原生路径/上下文/模型文本，安全分离原生行并采用 `visibleWidth` / `truncateToWidth` 重排。按 status key 分流额度，timing 紧接 MCP，其他 status 保留稳定顺序；不依赖已截断的 status 行来提取内容。保持 findNative、requestRender、fallback 和 dispose 所有权边界。原生布局不兼容时保守回退，不猜测未知行边界。
- [x] **Step 4: 验证绿灯**
  重跑 Step 2 命令，全部通过。额外运行 `PI_HOST_BUNDLE=/home/qser3ne-cr/.pi/agent/install/releases/1.8.0/node_modules/@earendil-works/pi-coding-agent/dist/bundle/index.js node --experimental-strip-types --test test/bundled-loader.test.ts`（先核实当前 bundle 路径）。
- [x] **Step 5: 更新文档并完整验证**
  README/CHANGELOG/能力档案同步三行、TTFT 与长窗口展示，替代旧独立速度行说明。Run: `npm test && npm run typecheck && git diff --check`；核对只改本轮文件，不触碰父仓库及 token-usage 改动。不自动提交。
