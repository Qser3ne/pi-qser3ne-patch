# 今日 token 原生状态项：启用与验收

本页及 [第二行薄包装设计](superpowers/specs/2026-11-30-footer-second-row-design.md) 取代上一版纯 setStatus 位置约定，以及历史 [rolling-token-status 档案](archive/rolling-token-status/archive.md) 中的第三方布局、菜单和配置约定。

## 启用前

本包不再引入 pi-statusline 或注册 `/statusline`。通过临时空 widget 获取公开 TUI 组件树，捕获宿主现有原版 FooterComponent，再使用 `setFooter()` 薄包装；在第二行隐藏原版会话统计（`↑ / ↓ / R / W / CH`）、费用金额及 `(sub)`，再于对齐空白中加入今日统计；不重建会话、不复制原版渲染器，不修改真实费用或认证信息。额度、Fast、Daybreak、token 速度仍保留。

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

经用户授权提交、推送后，安装经过验证的新完整提交，替换旧来源后重载。本轮只修改开发仓库，不自动提交、推送或更改全局配置、安装副本与凭据。

## 显示与统计

```text
📊 today 12.3M CH 85.2%
```

- `…` 为加载中，`0 CH —` 为无用量或输入分母为零，`unavailable` 为查询失败。
- 范围是运行 Pi 的本机时区今日 00:00 至查询开始时刻，两端包含；跨午夜后下一次刷新重算。
- 仅统计当前模型列表中模型的本机跨项目、跨会话已保存历史，不是服务商账单。
- CH = 总缓存读取 / 总输入（普通输入 + 缓存读取 + 缓存写入），不包含输出，不是单次请求命中率。
- 扫描、缓存或协调警告不改变总量文本，也不添加 `~`；扫描异步进行，不在 render 内访问磁盘。
- 复用内存和 `pi-token-usage/cache-v1` 磁盘快照；轮次/agent 结束及模型变化后合并刷新（250ms），每 60 秒刷新。
- 会话开始、切换、树导航时重建状态；关闭时清理定时器与状态，旧查询不会发布到新会话。非 TUI 不扫描或显示。
- 独立 `/token 24h`、`/token-usage` 仍为滚动近 24 小时，不能与今日统计直接对照。
- 今日统计位于原版上下文第二行，模型信息旁的对齐空白中；空白不足时隐藏。原版会话统计和费用字段仅在显示层屏蔽，上下文、`(auto)` 和模型信息保留，真实 token/费用记录及独立查询不受影响。其余行仍由原版组件决定排序和截断；不提供第三方布局菜单。
- 成功包装时今日统计不再发布到第三行；更新只请求重绘。关闭/重载恢复原版实例，不销毁宿主组件；若被其他 footer 替换则不抢占恢复。
- 找不到原版实例或宿主接口不兼容时，不安装包装，回退 `today-token-usage` 标准状态项并发出提示；此时仍位于扩展状态行。

## 离线验收

1. 确认保留原版 footer 布局，本包无 `/statusline`，`/fast`、`/usage` 无重复命令。
2. 足够宽时确认今日统计只在第二行出现，其他状态行不变；调窄终端确认今日项隐藏、原版信息不丢失且不越界。
3. 用离线夹具验证午夜/当前端点计入、昨日和未来记录排除、跨日重算和 stale-result 保护。
4. `npm run typecheck && npm test`：含原生 footer 渲染及生产加载测试，不使用真实账号。

回滚到历史内置状态栏版本会重新接管 footer。要维持 Pi 原版 UI，勿重新启用任何独立 pi-statusline。不要为清理缓存删除源 `sessions/`、凭据或个人偏好。
