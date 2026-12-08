# 今日 token 原生状态项：启用与验收

当前行为见 [rolling-token-status 档案](archive/rolling-token-status/archive.md)，本轮设计见 [三行状态栏](superpowers/specs/2026-12-08-three-row-footer-design.md)。本页提供启用及验收操作。

## 启用前

本包不再引入 pi-statusline 或注册 `/statusline`。通过临时空 widget 获取公开 TUI 组件树，捕获宿主现有原版 FooterComponent，再使用 `setFooter()` 薄包装重排实时内容；会话统计（`↑ / ↓ / R / W / CH`）、费用金额及 `(sub)` 仅在显示层隐藏。不重建会话、不复制原版渲染器，不修改真实费用或认证信息。额度、Fast、Daybreak、token 速度仍保留。

独立 pi-statusline 必须保持禁用或移除，否则它仍会覆盖原版 footer。可保留原 packages 项及实际版本：

```json
{ "source": "npm:@narumitw/pi-statusline@0.50.2", "extensions": [] }
```

不再读取 `pi-statusline.json`，无需删除该文件。保持独立 `pi-token-usage` 启用以提供 `/token`、`/token-usage`。不要同时加载两个本包来源或其他 footer owner。

### 本地开发目录

修改开发目录不会改变当前固定 Git 安装副本。希望使用本地开发版时，先用 `pi list` 确认旧本包来源，备份个人 settings.json，再移除精确来源并安装本地目录：

```sh
pi remove <pi-list-中原-pi-qser3ne-patch-的完整来源>
pi install /home/qser3ne-cr/application/pi-extensions/pi-qser3ne-patch
```

本地安装直接引用该目录，不要删除源码。确认独立状态栏已禁用，再执行 `/reload`；若旧会话仍保留自定义 footer，则重启 Pi。

### 固定 Git 安装副本

安装经过验证的 Git 提交，替换旧来源后重载。包本身不会更改全局配置、安装副本与凭据；修改开发目录不会自动更新现有安装。

## 显示与统计

```text
📊 today 12.3M CH 85.2%
```

- `…` 为加载中，`0 CH —` 为无用量或输入分母为零，`unavailable` 为查询失败。
- 默认本地模式：本机时区今日 00:00 至查询开始时刻；配置 remote 后：固定 Asia/Shanghai（UTC+8）今日 00:00 至查询开始时刻。两端包含，跨午夜后下一次刷新重算。
- 仅统计发起查询方当前模型名单；本地模式读取本机历史，远端模式读取已成功上报的全局账本，不是服务商账单。
- CH = 总缓存读取 / 总输入（普通输入 + 缓存读取 + 缓存写入），不包含输出，不是单次请求命中率。
- 扫描、缓存或协调警告不改变总量文本，也不添加 `~`；扫描异步进行，不在 render 内访问磁盘。
- 复用内存和 `pi-token-usage/cache-v1` 磁盘快照；轮次/agent 结束及模型变化后合并刷新（250ms），每 60 秒刷新。
- 会话开始、切换、树导航时重建状态；关闭时清理定时器与状态，旧查询不会发布到新会话。非 TUI 不扫描或显示。
- 独立 `/token 24h`、`/token-usage` 仍为滚动近 24 小时，不能与今日统计直接对照。
- 第一行左侧为原生路径、分支及会话名，右侧为 provider、模型、思考等级及路由提示；第二行为 `🧠 上下文 📊 today … 额度`（隐藏 `(auto)` 文字，不关闭自动压缩）；第三行为 `🔌 MCP … 🚀 平均速度 tok/s · 延迟 其他状态`。MCP 与 timing 优先，其余扩展状态保持相对字母序；无状态不输出空白第三行。
- 窄屏按可用列宽截断，第一行先缩短路径并保留少量路径前缀；上下文、today、额度按此顺序展示，不额外换行。原生会话统计和费用字段仅在显示层屏蔽，真实 token/费用记录及独立查询不受影响。不提供第三方布局菜单。
- 成功包装时今日统计不再发布到第三行；更新只请求重绘。关闭/重载恢复原版实例，不销毁宿主组件；若被其他 footer 替换则不抢占恢复。
- 找不到原版实例、宿主接口或布局不兼容时，保持原生渲染，today 回退 `today-token-usage` 标准状态项并发出提示；此时仍位于扩展状态行。

## 可选远端模式（预览）

自行在对应 agentDir 的 `pi-token-usage.json` 提供 `remote.url`、`remote.token` 和可选 `remote.deviceName`，例如 URL `https://stats.example.invalid`。服务部署与客户端启用均为显式操作；明文 HTTP 需显式 `allowInsecureHttp:true`。URL 无凭据、查询串或片段，不跟随重定向。

只有独立 pi-token-usage 负责注册、持久入队与上报；本包只读取配置/匿名身份 pin 并查询，不创建远端数据库或第二个上传器。全局仅计每台机器首次成功登记之后的保存用量；缺源、离线延迟、未保存 usage 和无法证明的累计边界不保证完整。`/token` 详情可查看设备最后上报及覆盖诊断。

远端失败显示 unavailable，旧成功数值不继续显示，不回退本机或假零；配置/名单/会话变化拒绝迟到成功和错误，切换目标时清除原值。UI render 只读取内存字符串，不进行网络/文件 I/O。未配置 remote 保持以上本地模式。

当前 vendor 固定到 `upstream.json` 中的上游完整 SHA，并校验全部纯模块哈希；默认生成器从该提交再生并拒绝工作区漂移。显式 `--working-tree` 仍可生成标为 `commit:null/snapshot:development` 的开发快照，但不能将其直接发布。完整接入/备份/切换说明见 [pi-token-usage 客户端文档](https://github.com/Qser3ne/pi-token-usage/blob/main/docs/remote-client.md)。

## 离线验收

1. 确认本包无 `/statusline`，`/fast`、`/usage` 无重复命令。
2. 足够宽时确认模型位于第一行右侧，第二行上下文/today/额度各显示一份，第三行 MCP 后为 `🚀 63.7 tok/s · 5.5s`；调窄终端确认截断不越界、不增加第四行。
3. 用离线夹具验证午夜/当前端点计入、昨日和未来记录排除、跨日重算和 stale-result 保护。
4. `npm run typecheck && npm test`：含原生 footer 渲染及生产加载测试，不使用真实账号。

回滚到历史内置状态栏版本会重新接管 footer。要维持 Pi 原版 UI，勿重新启用任何独立 pi-statusline。不要为清理缓存删除源 `sessions/`、凭据或个人偏好。
