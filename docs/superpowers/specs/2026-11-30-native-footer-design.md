# 恢复 Pi 原版 footer

## 意图与批准
用户不再使用 pi-statusline，要求相关 UI 回归 Pi 原版 TUI；用户选择保留今日 token / CH 为原生状态项，并批准下述范围。

## 目标
- 移除统一入口中的 vendored pi-statusline、/statusline 菜单、专属生成脚本和依赖。
- 不调用 setFooter、不复制原版布局，交由宿主 Pi 原生 footer 渲染。
- 今日 token 总量及 CH 使用 ctx.ui.setStatus 发布；保留当前本地午夜至今的统计范围、模型过滤、缓存、刷新和 single-flight/stale-result 保护。
- 保留额度、Fast、Daybreak、token 速度及独立 pi-token-usage 的 /token 查询。

## 方案比较
1. **标准 setStatus（用户选择）**：复用现有 collector/controller，增加薄生命周期适配层。无需维护自定义 footer；原生布局决定排序、颜色、窄屏截断，不保证所有状态同时可见。
2. 删除常驻今日统计：改动更小，但不符合用户保留统计的选择。
3. 仿制 Pi 原版 footer：仍接管 UI、维护成本高，不符合回归原版的意图，排除。

## 实现方决定
状态 key 使用 today-token-usage，文本为 `📊 today 12.3M CH 85.2%`；加载显示 `📊 today …`，失败显示 `📊 today unavailable`。使用现有控制器的 60 秒刷新、250ms 合并，以及 turn_end/agent_end/model_select 刷新；session_start/session_switch/session_tree 替换上下文并清理旧状态，session_shutdown 清理状态与定时器。非 TUI / 无 UI 不启动扫描或发布状态。

## 边界
只修改开发仓库和文档；不自动提交、推送，不修改 Linux 全局配置或已安装副本，不删除个人 pi-statusline.json、凭据或 sessions。原生 footer 之外的功能性菜单/组件不在此次移除范围。src/statusline.ts 是 Sub2API 额度逻辑，不因同名而删除。历史设计/验证记录保留，并以新文档说明取代旧状态栏方案。

## 验收
入口与运行逻辑不替换 footer；不注册 /statusline；今日统计通过 setStatus 展示并正确清理；旧功能及生产加载测试通过；依赖与当前操作文档不再要求 pi-statusline。原生 footer 渲染集成测试覆盖状态与窄屏行为。
