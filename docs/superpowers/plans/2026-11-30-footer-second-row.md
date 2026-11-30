# Footer Second Row Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用轻量包装把今日 token / CH 放进 Pi 原版 footer 第二行。
**Architecture:** 捕获公开 TUI 组件树中现有 FooterComponent 实例，只修改其第二行对齐空白；不重建会话，不复制渲染源码。统计控制器不变，适配层更新包装文字，失败时回退普通 setStatus。
**Tech Stack:** TypeScript、Pi ExtensionAPI、pi-tui visibleWidth、Node node:test。
**Spec:** `docs/superpowers/specs/2026-11-30-footer-second-row-design.md`

## Global Constraints
- Node >=22.19.0；无 pi-statusline 依赖或 /statusline。
- 只用公开组件/children 与 setWidget/setFooter，不碰私有宿主字段或伪造 AgentSession。
- 原版行除第二行足够宽的空白外逐字不变；窄屏隐藏今日项。
- 本次不自动提交、推送、部署；不修改全局设置与宿主安装。
- 保留现有今日统计口径与并发/生命周期保护。

## Review Focus
- ANSI/Unicode 宽度不一致：用 visibleWidth，第二行不越界。
- 原版无足够对齐空白：原文完全不变，不挤掉模型和上下文。
- 原版实例不在树中或其他扩展已接管：回退状态项且通知，不抢占 UI。
- 重载/关闭/被其他 footer 替换：只恢复自己的包装，不 dispose 原版，不接受旧回调。
- 真实生产 loader/宿主版本差异：验证1.5及安装1.7下的完整生命周期及真实collector输出。

---

### Task 1: 包装原版实例与状态适配
**Files:** 新增 `src/native-footer-today.ts`、`test/native-footer-today.test.ts`；修改 `src/today-token-status.ts`、`test/today-token-status.test.ts`、`test/unified-plugin.test.ts`。
**Interfaces:** `attachNativeFooterToday(ctx: ExtensionContext): { setText(text: string): void; dispose(): void }`；成功包装后不发布今日 setStatus，失败回退同名 key。沿用 `registerTodayTokenStatus(pi, controller?)`。
- [ ] 写失败测试：真实 FooterComponent 置于 Container/TUI children；临时 widget 捕获它，setFooter 工厂清空旧 container 后包装仍能渲染；在100/160列第二行含今日，其他行原样，模型/上下文仍存在；8/16/40列无空间时完全等同原版。ANSI、中文/emoji、恰好边界、无第二行均不越界。
- [ ] 写失败生命周期测试：setText 更新触发 requestRender，无第三行重复；dispose 恢复原版且不销毁原版组件；重复dispose幂等；被另一 footer 替换后不抢占；无原版实例回退状态并通知；非TUI不捕获、不扫描。保留旧回调/会话切换测试，适配测试夹具到新UI边界。
- [ ] 运行 `node --experimental-strip-types --test test/native-footer-today.test.ts test/today-token-status.test.ts test/unified-plugin.test.ts`，确认因缺少包装失败。
- [ ] 实现模块：捕获原版实例、包装 render/invalidate、替换空白、恢复所有权、fallback 状态；适配统计控制器调用 setText，清理顺序先失效回调再dispose。
- [ ] 运行以上测试及 `test/rolling-token-usage.test.ts`，必须全绿；不提交。

### Task 2: 完整加载链路、文档与审查
**Files:** 修改 `test/bundled-loader.test.ts`、`tests/daybreak.integration.test.mjs`、`README.md`、`docs/rolling-token-status.md`、`CHANGELOG.md`。
**Interfaces:** 消费Task1包装与入口；生产sandbox只有runtime依赖，真实collector读取seeded会话，原版实例输出加入第二行。
- [ ] 将生产loader测试的 setFooter 禁止断言更新为真实原版组件包装夹具：原版Session上下文来自测试，真实collector算出200/CH80.0%，包装render第二行含结果、扩展行无重复，shutdown恢复原版。先运行确认旧测试/实现不满足。
- [ ] 原版渲染集成测试验证实际布局与capture时机：实例来自真实宿主，原版token/上下文/模型信息保留，其余状态行不变，窄屏隐藏今日项。
- [ ] 更新操作文档：第二行显示、空间不足隐藏、fallback通知、允许薄setFooter包装、不恢复/statusline；移除本次修改涉及的旧“不接管”断言。
- [ ] 运行 `npm test && npm run typecheck && git diff --check`；再用 `PI_PACKAGE_DIR=/home/qser3ne-cr/.pi/agent/install/releases/1.7.0/node_modules/@earendil-works/pi-coding-agent npm run test:integration` 验证当前宿主。
- [ ] 独立只读审查整个未提交diff及新增文件，Important/Critical用RED→GREEN修复并重跑全套；记录较小未处理项。按用户后续授权再决定提交/推送/部署。

## 自检
统计与布局边界分离，Task2消费Task1，无接口冲突。五个Review Focus均有Task1或Task2对应测试。沿用上一轮本会话执行与独立审查方式；不新增宿主补丁或安装来源变动。
