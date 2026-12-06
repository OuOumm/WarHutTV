# CURRENT — WarHutTV 当前状态

> 本页是**当前事实**的唯一入口，服务于优化决策。历史修复过程见 `project-review-2026-11-03.md`（已冻结为历史快照），领域术语见根 `CONTEXT.md`，已定决策见 `docs/adr/`。
>
> 状态核对时间：2026-11-21，基线 `master` @ `dfdd02a`（version 1.3.2）。

## 已落地（代码核实，非文档声称）

| 能力 | 证据 |
|---|---|
| JWT 鉴权 + Cookie | `handlers/auth.go`、`utils/jwt.go`：HttpOnly/SameSite Cookie、HMAC 算法断言、常量时间比较 |
| SSRF 防护 | `services/proxy.go`：黑名单 + DNS 预检 + 响应体限流；`config.Save` 时校验源地址 |
| SSE 搜索：每源独立超时 / 心跳 / 取消 / 限流 | `handlers/search.go`：per-site context、15s 心跳、失败计入进度、单写协程 |
| 缓存有界 + 原子写 | `services/cache.go`：256MiB 上限 + janitor + temp+rename |
| 前端播放页 reducer 化 + 子 Hook 拆分 | `pages/play/`：`usePlayReducer.ts` + 7 个 Hook；续播 / 换源 / 排序均有单测 |
| 结构化访问日志 + request-id | `middleware/logging.go`：`RequestLogger` 打 method/path/status/latency/ip/ua，query 脱敏；`RequestID` 回显 `X-Request-Id` |
| 优雅退出 | `main.go`：`signal.NotifyContext` + HTTP server `Shutdown` |
| 健康检查 `/api/healthz` | `handlers/health.go` |
| CI 门禁 | `.github/workflows/ci.yml`：lint / test / tsc / build / bundle-gate / gofmt / vet / `go test -race` |
| 非 root + healthcheck 镜像 | `Dockerfile` |
| `prefers-reduced-motion` + `aria-live` | `index.css:634`、`OptimizingOverlay.tsx:60`、`SearchingOverlay.tsx:35`、`ToastProvider.tsx:90` |
| 配置启动后不可变 | `config/config.go`：`atomic.Pointer[Config]` + 单次 Load，热重载已按 ADR 之外的技术决策撤销 |
| 分集解析只在客户端（本次优化） | ADR-0001：后端删 `episodes` 字段 / `/api/play` / `ProxyPlay` / `ParsePlaylist`；前端 `parseEpisodes` 为唯一真相，新增 6 例单测，并修复双 m3u8 线路默认漂移 bug |
| 前端类型单一来源（本次优化） | 删死类型 `User`、`getAuthHeaders`；`ApiSiteConfigResponse` 复用 `SiteConfig`；`OptimizingOverlay` 复用 `play/types` 的 `SourceItem`（消除本地少 `vodId` 的漂移副本） |
| 搜索↔播放流程连续性（本次优化） | `store/searchCache.ts`：搜索结果按关键词缓存 5 分钟（`sessionStorage`），返回不再重跑全源 SSE；播放页标题旁加返回按钮（带 `linkState.searchKeyword` 精确回到原结果集），滚动位置一并还原。端到端验证见 `scripts/verify_search_back.py` |
| 公告空内容防护（本次优化） | `useAnnouncement` 在 `announcement` 为空/纯空白时不再弹框。原本「已读即记」已正确（内容不变则不再弹），此改动只堵住管理员清空公告时的空弹窗 |
| 源站测速入口（本次优化） | 「用户菜单 → 源站测速」可进入 `/speed`（此前有路由无入口）。端到端验证见 `scripts/verify_ux_fixes.py` |
| 源站测速提速（本次优化） | `handlers/sites.go`：改为**按站数全量并发**（`pingConcurrencyFor`，硬上限 32）+ 单源超时 6s。实测 27 站 **26.9s → 6.02s**（三次一致，−78%），可用站数 14 不变。依据：27 站分布在 24 个主机，每台上游只收到 1 个请求。边界由 `handlers/sites_test.go` 钉住 |
| 搜索发现能力（本次优化） | ①`store/searchHistory.ts`：最近搜索 8 条，聚焦搜索框时下拉展示，支持单条删除/清空；②`utils/searchSort.ts`：排序（默认/年份新旧/源数量）与按来源筛选（chips）。**记录点在搜索页**（不是搜索框）：首页豆瓣/Bangumi 推荐卡片是 `<Link to="/search?wd=…">` 直跳，书签/粘贴 URL 也绕过表单，只有按「关键词被展示」记录才能覆盖全部入口。端到端验证见 `scripts/verify_a_line.py`、`scripts/verify_history_from_home.py` |
| 启动清理延后（本次优化） | `App.tsx` 的 `cleanExpired()` 改到 `requestIdleCallback`（Safari 回退 setTimeout）。**注**：`storage` chunk(Dexie, 31 kB gzip) 仍随首屏加载，因其由 `Home → api/douban\|bangumi → apiCache` 静态引用，非本处可拆；要让 Dexie 退出首屏需让 Home 懒加载或换原生 IndexedDB，均未采纳 |
| 侧边栏收缩箭头（本次优化） | 收缩态下切换按钮与 logo 完全重叠，半透明箭头盖在 logo 上影响观感。改为收缩态 `opacity-0`，`hover`/`focus-visible` 时才显示（`Sidebar.tsx`）。端到端验证见 `scripts/verify_sidebar_toggle.py` |
| Apple HIG 动效打磨（本次优化） | 按 apple-design skill 审查后修三项：①**背景静态化**——全屏 orb + body::before 光晕原是 6–13s 无限循环（Apple 明确要避免的全屏移动背景/慢振荡），且逼着玻璃侧边栏每帧重模糊，现全局 `animation:none`，只留静态渐变；②**下拉锚定触发器**——主题/用户菜单加 `origin-top-right`、搜索历史加 `origin-top`，缩放从点击处展开而非中心；③**对称进出场**——新增 `hooks/useDropdownPresence.ts` + 纯 CSS `dropdown-in/out` keyframes（原 `animate-in fade-in` 是 tailwindcss-animate 死类，根本没编译）。出场态加 `pointer-events-none` 防淡出中误触。端到端验证见 `scripts/verify_hig_polish.py`。**刷新后菜单闪退修复**：`useDropdownPresence` 最初用渲染期 setState（React 官方 derived-state 模式）挂载，但 F5/硬刷新后第一次点击会与 focus trap、outside-click 竞态，导致菜单弹出当帧就被卸载（`expanded=true` 但菜单消失），要连点几次才开。改为 effect 内同步挂载（带 `react-hooks/set-state-in-effect` 单行豁免，附原因注释）。端到端验证见 `scripts/verify_refresh_fix.py`（F5 + Ctrl+Shift+R 首点必开） |
| Apple HIG 第二轮打磨（本次优化） | 按 apple-design skill 全量复审后按序修 P1–P5 + 补充观察：①**主题切换平滑**——`applyTheme(theme, animate)` 切换时给 html 加 280ms `theme-transitioning` class，只过渡 background/color/border，避免深红↔浅蓝硬跳变；②**触控目标 44px**——`.touch-target::after` 伪元素扩命中区（仅触屏启用，pointer-fine 桌面禁用以免遮挡 sticky 顶栏；工具类不设 `position` 以免覆盖 Sidebar 的 `absolute`）；③**可访问性媒体查询**——补 `prefers-reduced-transparency`（玻璃改实底去 blur）与 `prefers-contrast: more`（实底+对比边框+加粗 focus 环）；④**CapsuleSwitch 去回弹**——指示器 easing 从弹性 `0.34,1.56,...` 改临界阻尼 `0.16,1,0.3,1`（纯点击切换不该 overshoot）；⑤**播放按钮触屏常显**——PlayOverlay 改 `@media (hover:hover) and (pointer:fine)` 才 hover 显现，触屏平板常显；补充：`font-optical-sizing:auto` + opt-in `text-display` utility（clamp/负 tracking）。注：探测到的 `html transition:all` 是浏览器计算默认值（duration=0s），非缺陷。端到端验证见 `scripts/verify_hig_round2.py` |
| 首页/收藏切换卡顿（本次优化） | 用户反馈"一直切会增加卡顿"。实测根因三条：①`activeTab === 'home' ? … : …` 条件渲染每次切换销毁/重建 1500+ DOM 节点（170↔1550 反复横跳）；②`display:none→shown` 触发浏览器 CSS animation 重放，切回首页一次重放 ~88 个 `cardEntrance`/`contentFadeIn`；③每次切收藏都重读 IndexedDB。修复：两栏改为常驻 DOM + `hidden` 属性切换（无 remount/无重查，收藏数据只在挂载时读一次）；`Section` 加 `immediate` prop 供初始隐藏的收藏面板跳过 IntersectionObserver（隐藏时 observer 永不触发，切过来会永远不可见）；首屏入场动画结束后给面板加 `entrance-done` class 永久停掉那两个入场 animation（不影响 hover transition/shine）。效果：切换耗时 157→317ms(递增) 变为 141→167ms(稳定)，longTask 0→8 变为全程 0，动画重放 88→0。端到端验证见 `scripts/verify_tab_perf.py` |
| Apple HIG 全量代码审查 + 修复（本次优化） | 用 apple-design skill 对 `frontend/src` 全部 58 个 .ts + 41 个 .tsx 做四维度（页面交互/数据状态/组件设计系统/播放器工具）并行审查，共 44 条问题，按 P1→P2→P3 顺序全部修复。<br>**P1（4 条）**：①`store/theme.ts` localStorage 读写加 try/catch 守卫（隐私模式抛 SecurityError 会让 App 模块顶层求值失败 → React 根节点永不挂载、整页白屏）；②首页清空历史/收藏改两步确认（首次点击变「确认清空？」，5s 自动还原，不再一键抹掉）；③`useDetailLoader` 详情为空时清除 `isOptimizing/optimizeComplete`，修掉「永久卡在已完成 0/0 个源、无停止入口」；④`usePlaybackProgress` 并发 flush 由丢弃改为「guard 命中置 dirty + finally 补写」，修掉暂停/切后台时最终进度丢失。<br>**P2（33 条）**：页面层——Douban 加载失败不再伪装成「已加载全部」（独立 loadError + 重试）、Play 错误态补返回导航、SpeedTest 加 AbortController 可取消 60s 测速、移动端搜索按钮补 aria-label、Douban 分类器补 aria-pressed + ResizeObserver 重算指示器、Search 本地 Toggle 焦点环 + 44px 热区、Home 全源失败显示错误态而非欢迎空态；数据层——apiCache 全链路 try/catch 降级为 cache miss + 事务化 + 按 cachedAt 索引清理、favorites/watchedEpisodes 事务化消除并发重复行、watchedEpisodes 补 pub/sub、db v6 升级按 key 去重防止 ConstraintError 锁死 DB、auth.verify 区分 401 与网络错误、logout 改为 await 成功才清状态、config 加 error 状态 + 退避重试、client 并发 401 去重跳转；组件层——ScrollToTop 依赖加 search（切分类/新搜索回顶）、Sidebar/MobileNav 统一 `.nav-chrome` 材质、主题不再改写全局排版（tracking/line-height 从 THEME 剥离，改按字号分级）、Announcement 退出延迟与 reduced-motion 同步、OptimizingOverlay 支持可中断（接线 controller.stopOptimize）、导航 `<a>` 补 active 按压反馈；播放器层——裸 setTimeout 纳入 timer 追踪、优选精确匹配尊重用户开关、换源反馈提到 await 之前、切集加 episodeSwitching 过渡态 + catch、滚动 effect 依赖收窄且仅越界时滚、currentTime tick 通过 memo + 稳定回调消除 2Hz 全页重绘、换源与优选隔离 AbortController 防旧源 fallback 覆盖新源。<br>**P3（15 条）**：多处 44px 热区补齐（清空/停止搜索/滚动箭头/SettingsPanel 开关）、新增 `text-meta`/`text-card-title`/`text-title` 排版 token 收敛魔法数字、收藏改乐观更新 + 失败回滚。<br>**验证**：tsc 干净、lint 25 warnings（低于 27 基线）、148 单测全过、7 个既有 E2E 脚本全过，新增 `scripts/verify_audit_fixes.py`（两步确认/滚动回顶/排版解耦/移动端 aria）、`scripts/verify_scrolltop.py`、`scripts/verify_play_empty.py`（未知源不再卡遮罩） |

## 未做（P3 真实剩余清单，已剔除文档误报）

| 项 | 说明 |
|---|---|
| 后端 handler 依赖注入 | handler 直接调包级 `services.*` 与 `config.Snapshot()`，无接口 / fake upstream；`httptest` 覆盖仅 `search_test.go` 的纯函数 |
| 结构化错误模型 | 错误一律 `gin.H{"error": "上游请求失败..."}` + HTTP 状态；前端只能读 `error` 字符串，无法区分超时 / 上游坏状态 / 站点不存在 / 输入非法 |
| `singleflight` / 负缓存 | 同关键词并发搜索不合并；死源每次都试 |
| `/readyz` + `/metrics` | 只有 `/healthz`；无 Prometheus 指标 |
| 密码 argon2id 哈希 + 会话版本号 | 明文密码比较（`subtle.ConstantTimeCompare`）；改密后旧 token 不失效（改密功能已删除，见历史 10.7） |
| 前端运行时响应校验 | `response.data as T` 盲转型；无 zod / valibot |
| 类型单一来源 | `ApiSiteEntry` 在两处重复定义；`SourceItem` 与 `types/index.ts` 部分重叠；Cookie 迁移后的 `User` / `getAuthHeaders` 是死类型 |
| 播放页上下文拆分 | `usePlayController` 返回 30+ 字段，父组件 state 变化重渲染整页 |
| 长列表虚拟化 | 搜索 / 豆瓣无虚拟化；`ScrollableRow` 已有 rAF 优化。**已决定不做**：实测单次搜索约 140–150 张卡片，列表不够长，收益不抵引入虚拟化依赖的成本 |
| 图片后端代理 | 海报走 CDN 直连（`utils/image.ts`），**有意取舍：不改为后端代理** |
| 页面级组件测试 / E2E | 12 个前端测试集中在 store / play 纯逻辑，无页面级 / MSW / Playwright |
| 构建入口统一 | `Makefile` / `build.sh` / `build.ps1` / CI / `Dockerfile` 五处逻辑重复，已漂移过一次 |
| CONTRIBUTING.md / SECURITY.md / CHANGELOG.md | 不存在 |

## 明确的取舍（不要重新讨论）

- **一个采集站 = 一个源 = 一个 m3u8 线路**；mp4 线路不构成可播放源（见 `CONTEXT.md`）。
- **分集解析只在前端**（见 `docs/adr/0001-frontend-parses-episodes.md`）；服务端不解析、不返回 `episodes`、不提供 `/api/play`（已于本次优化删除）。
- **图片走 CDN 直连**，不引入后端图片代理。
- **配置不热重载**，改配置需重启；`PASSWORD` / `JWT_SECRET` 环境变量优先于文件。
- **用户数据只存客户端**（收藏 / 历史 / 已看集数 / 搜索历史 / 主题），后端无用户状态；跨端同步明确不做（见 `docs/adr/0002-client-only-user-data.md`）。

## UI 一致性收敛（2026-12-06 grilling 结论）

架构 grilling 确认目标场景为「自托管 + 单设备 + 反代/TLS + 改配置重启」，架构本身合适，不做结构性改动。UI 侧按「一致性 / 完成度」维度审查，收敛边界定为 **A 档：只修肉眼可见的断裂，保留主题个性**。

客观不一致清单与处置：

| 问题 | 证据 | 处置 |
|---|---|---|
| 页面入场动画只用一半 | Home/SpeedTest 用 `page-enter`，Douban/Search 不用 | ✅ 统一：4 页都用 `page-enter` |
| 骨架屏配色两套 | Home `bg-surface`，Douban `bg-card` | ✅ 统一到 `bg-surface` |
| 主按钮样式内联约 8 处 | Home 重试 / Play 返回 / VideoInfo / ErrorBoundary / Login 等手写同一套 `bg-primary text-deep rounded-lg` | ✅ 抽 `PrimaryButton` 组件替换同款 |
| 开关 / 指示器三套实现 | CapsuleSwitch / WeekdaySelector / SettingsPanel 手写 switch | ✅ 抽统一 Switch 组件 |
| 圆角 6 档混用（full 55 / lg 25 / xl 23 / md 7 / 2xl 5 / 3xl 1） | 各处手写 | ❌ 保留：不同层级本就该不同圆角 |
| 动画时长 6 档（200/300/350/400/500/700） | 各处手写，`duration-350`/`400` 在 Tailwind v4 均有效 | ❌ 保留：不同交互节奏需要不同时长 |
| 6 套主题各自改材质（glass blur 16/20/24px） | index.css | ❌ 保留：主题材质差异是产品特色，不是债务 |

落地：新增 `components/SegmentedControl.tsx`（CapsuleSwitch / WeekdaySelector 收敛为同一行为的两个 skin，旧组件保留为薄包装，role=radio + aria-checked）、`components/ToggleSwitch.tsx`（SettingsPanel 布尔开关）、`components/PrimaryButton.tsx`（替换 Home/Play/VideoInfo/ErrorBoundary 四处同款主按钮；Login 大按钮语义不同保持独立）。端到端验证见 `scripts/verify_consistency.py`。
**实测修复的回归**：收敛时 card 变体指示器误用了实心红 `bg-primary`，与选中文字 `text-primary` 同色 → 选中项变成"红块里看不见字"（原版是 `bg-card` 暗底），已改回；同时指示器从改 `left`（每帧 reflow、切换卡顿）改为 `transform: translateX`（GPU 合成）+ `will-change-transform`。端到端验证见 `scripts/verify_weekday_selector.py`（文字/背景对比、位置跟随、动画属性）。

**切换星期图片重复加载（实测并修复）**：每次切换星期都会销毁重建 `<img>`，而番剧图片代理 `cdn.404888.xyz` 是 **301 跳转链**（→ 原图），重建后浏览器重新发起请求 —— 实测切回已看过的星期仍触发 13/13 次重复请求，这是"卡"的真实来源（点击到画面更新本就只有 12.5ms，非 React 性能问题）。修复：`bangumiData` 就绪后预加载**相邻两天**（±1）的海报到浏览器 HTTP 缓存，切回时命中内存/磁盘缓存。实测切回已看星期 **0 次请求**（原 13 次），代价是首次切换多预载一次相邻日（一次性）。验证见 `scripts/probe_image_cache.py`。
