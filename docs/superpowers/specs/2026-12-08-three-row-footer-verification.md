# 三行 footer 验证记录

## 交付

- 第一行原生路径/分支/会话名在左，provider/model/thinking/路由提示在右。
- 第二行 🧠 上下文/auto、today、额度；第三行 MCP、`🚀 63.7 tok/s · 5.5s` 格式的 timing、其他状态。示例数字为实时数据；没有独立速度行。
- 保留 TTFT 五样本均值、十分钟加权速度、真实 usage 优先、估算回退和缓冲流排除；不再显示瞬时/单消息速度或 TTFT 标签。
- 宽度 1–180、ANSI/CJK/emoji、状态按 key 更新/删除、同文本不同状态、原生实例所有权、未知布局及替换后的回退状态清理均有覆盖。

## 证据

- 基线 npm test 通过。
- Timing 定向测试：旧格式 14 项预期失败，更新后 26/26 通过。
- Footer 定向测试：旧布局 10 项预期失败；额外兼容与 MCP 置左测试也经过 RED→GREEN。
- 最终 `npm test`：280 单元 + 4 集成全部通过。
- 最终 `npm run typecheck` 与 `git diff --check` 通过。
- 当前安装 Pi 1.8.0 的实际 production bundle loader：1/1 通过；默认锁定 Pi 1.5.0 loader 包含在单元测试内。
- 文档相对链接检查：39 个有效；受影响档案中旧独立速度行、第三方布局配置及重复速度显示的正向约定已移除。
- 审查：完成单独自审，无未解决发现；未分派独立审查代理。

## 档案同步

更新 token-speed（延迟、速度口径和精简显示）、rolling-token-status（三行布局、key 分流、截断和兼容）、extension-package（footer 集成引用）。没有因本轮新增数据格式或持久化配置。初次实施阶段按约定保持未提交；后续用户已明确授权提交并推送，档案按独立提交交付。

范围外的既有档案不一致未顺带修改：extension-package 公开命令列表仍含已移除的 /statusline；daybreak-blue 仍有历史第三方主题配置描述；rolling-token-status 的默认本地统计段未包含先前已交付的可选 remote 模式。当前 remote 操作说明保留在 docs/rolling-token-status.md。

## 保留边界

用户选择当前 main 工作目录实施，初次交付不自动提交、推送；后续用户明确要求提交并推送。本次交付仅操作 pi-qser3ne-patch 仓库，不改父仓库、pi-token-usage、全局配置或安装副本。当前用户设置仍引用 Git 安装来源；推送后需要显式更新该安装副本并重载，才会应用新布局。
