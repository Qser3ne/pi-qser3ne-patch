# 三行状态栏与精简 token timing

## 意图与范围
按用户给出的布局集中展示实时信息；用户补充将 timing 放在 MCP 后，并去掉第一个速度值；最终格式为 `🚀 63.7 tok/s · 5.5s`，保留火箭，先长窗口平均速度、后首 token 延迟数值，但不显示 `TTFT` 标签。示例数字不是固定文本。上下文图案采用本轮提出的 `🧠`。

```text
~/application/pi-extensions (main)                   (openai-codex) gpt-6.1-sol • high
🧠3.3%/272k (auto) 📊 today 37.7M CH 97.4% 🎫 codex 97% ↻ 4d8h
🔌 MCP: 2 servers enabled 🚀 63.7 tok/s · 5.5s 0s
```

## Approaches
- 继续包装宿主原生 footer（本轮建议、沿用）：复用路径、分支、上下文、模型及思考等级，重排展示并按标准 status key 分流额度和 timing。兼容保护保留。
- 完整重写 footer：会重复维护宿主状态和格式，不选。
- 仅 setStatus：不能把模型移至第一行，不满足要求。

## 展示约定
第一行路径及分支在左、provider/model/thinking 在右；保留宿主会话名和路由模型提示。第二行依次为带 🧠 的上下文/auto、today、额度（usage、sub2api-usage），保留额度内容和颜色但不在第三行重复。第三行 MCP 后紧接 token-speed，其他状态仍保留，计时器等内容不丢失。不再为 token-speed 单独增加第四行；没有状态不生成空白第三行。

TTFT 仍为最近 5 次首 token 延迟均值，速度仍为最近 10 分钟内已完成消息的 token/生成时间加权平均；保留首 delta 即更新 TTFT、请求到首 delta 计时、消息间保留、短流/缓冲流排除和非 TUI 禁用。无样本时隐藏对应项，速度存在时保留 🚀 前缀；不显示第一个瞬时/单消息速度。仅有 TTFT 时显示 `800ms`。

## 约束与非目标
保留实时数据、ANSI 配色、宽字符安全；窄屏按终端可用宽度截断，不增加换行。不改采集范围、today 切日/远程查询、额度计算、MCP、自定义命令、认证或费用记录；不修改 vendor 源码。宿主不兼容或其他扩展接管 footer 时，沿用不抢占、回退 status 并通知的机制；dispose 恢复同一原生实例。

旧第二行空白插入、速度独立行约定由本文替代。沿用 TypeScript、现有测试工具和依赖，不改 Pi 安装或全局配置。本轮不自动提交、推送或部署。

## 验收
真实 FooterComponent 和统一入口测试覆盖三行位置、无重复额度/速度、动态状态、窄屏 ANSI/Unicode、生命周期清理和恢复。timing 测试证明仅输出 TTFT 与长窗口速度且口径不变。完整 npm test、typecheck、diff 检查，并通过当前安装 Pi bundle loader 验证。
