# PROJECT KNOWLEDGE BASE — opencode-plan-usage

**生成时间:** 2026-08-16
**Commit:** 4c7c1c3
**分支:** main

## OVERVIEW
opencode-plan-usage：OpenCode 插件，在 TUI（`/usage` 命令）与 agent 工具（`go_usage`）中展示 OpenCode Go 计划用量（rolling 5h / weekly / monthly）与重置时间。纯 ESM JavaScript，零运行时依赖，由 opencode 的 Bun 运行时直接加载。

## STRUCTURE
```
opencode-status/                 # 目录名；包名 opencode-plan-usage（见 NOTES）
├── package.json                 # 双入口声明 exports ./server ./tui；files: ["src"]；无 scripts
├── README.md                    # 中文文档：功能/原理/安装/使用/已知限制
└── src/
    ├── index.js                 # 唯一共享核心：读 key → 调 API → 格式化（非包入口！）
    ├── server.js                # server 插件：注册 go_usage 工具
    └── tui.js                   # TUI 插件：注册 /usage 斜杠命令
```
`.codegraph/`、`.omo/` 为 gitignored 的本地工具产物，非项目代码。

## WHERE TO LOOK
| 任务 | 位置 | 备注 |
|------|------|------|
| 共享逻辑（key 读取 / API / 格式化） | src/index.js | 唯一业务逻辑层；server/tui 均 import 它 |
| agent 工具入口 | src/server.js | 注册 `go_usage`；手写 tool 定义 |
| TUI 命令入口 | src/tui.js | 注册 `/usage`（别名 go-usage） |
| 入口映射 | package.json `exports` | 无 main 字段；`import "opencode-plan-usage"` 会失败 |
| 插件安装配置 | 仓库外：~/.config/opencode/opencode.jsonc + tui.json | 本仓库不保存配置 |

## CODE MAP
| 符号 | 类型 | 位置 | 调用者 |
|------|------|------|--------|
| `fetchGoUsage(key?)` | 函数 | src/index.js:62 | server.js、tui.js |
| `formatUsageText(usage)` | 函数 | src/index.js:133 | server.js、tui.js |
| `readGoApiKey()` | 函数 | src/index.js:40 | fetchGoUsage（经默认参数调用，codegraph 不建边） |
| `authPath()` | 函数 | src/index.js:29 | readGoApiKey |
| `USAGE_ENDPOINT` | 常量 | src/index.js:20 | — |
| `GO_PROVIDER_ID` | 常量 | src/index.js:23 | — |
| `clampPercent` / `formatBar` / `formatPercent` / `formatResetTime` | 函数（模块私有） | src/index.js:100 / :106 / :112 / :118 | formatUsageText |

## CONVENTIONS
- **工作语言为中文**：注释、README、提交信息、文档一律使用中文。
- **git 流程**：禁止直接在 main 上修改；所有改动基于功能分支，经合并进入 main。
- **分支命名**：功能分支必须使用 `feat/`、`fix/`、`refactor/`、`docs/` 前缀（如 `feat/add-cache`）。
- **合并**：必须使用 `git merge --no-ff`，保留合并提交，不压平历史。
- **提交信息**：Conventional Commits（`feat:` / `fix:` / `refactor:` / `docs:`）。
- **零运行时依赖**：`@opencode-ai/plugin` 仅用于 JSDoc 类型注释，不得列为 dependencies、不得 import。
- **纯 ESM + Bun 可加载**：`"type": "module"`；不得引入 CJS / TypeScript / 构建步骤。
- **代码风格**（无工具链，以现有代码为准）：无分号、双引号、2 空格缩进、多行尾逗号、数字 `10_000` 分隔符；每个导出函数/常量必须带 JSDoc。
- **错误处理**：统一 `error instanceof Error ? error.message : String(error)`；fetch 带 `AbortSignal.timeout(10_000)` fail-fast；业务错误 throw 时带完整上下文与解决提示。
- **插件模块形态**：`export default { id: "opencode-plan-usage", server(ctx) / tui(api) }`，两个入口的 id 保持一致。

## ANTI-PATTERNS (THIS PROJECT)
> 项目无显式禁令标记；以下约束由代码结构推导（锚点见括号），修改时不得违反：
- **禁止引入运行时依赖**（server.js:4 刻意手写 tool 定义以避免依赖）。
- **禁止静默吞错**：非 2xx 一律 throw（index.js:69）；catch 必须上报（toast / 错误文本），不得空 catch。
- **禁止跳过响应校验**：`fetchGoUsage` 强制 rolling/weekly/monthly 三窗口齐全（index.js:82），端点结构可能变化。
- **禁止使用未 clamp 的百分比**：`"▫".repeat(负数)` 会抛错；percent 必须 clamp 0-100、NaN 归 0（index.js:100）。
- **禁止高频轮询**：无缓存、每次实时请求（README:97 建议间隔至少数分钟）。

## UNIQUE STYLES
- 进度条固定 20 字符（`▪`/`▫`），每行「进度条 + 百分比 + 重置倒计时（`h:mm`，小时 3 位右对齐空格补齐）」，固定宽度保证三行等宽。
- 窗口顺序由 `WINDOW_LABELS` 键序决定（rolling → weekly → monthly），不可重排。
- 输出统一为纯文本：agent 工具与 toast 共用同一 `formatUsageText`。
- README 固定结构：功能/原理/安装/使用/结构 + 已知限制。

## COMMANDS
```bash
# 语法检查（唯一门禁；无 lint / typecheck）
node --check src/index.js src/server.js src/tui.js

# 冒烟测试（需本机 auth.json 有 opencode-go key）
node -e "import('./src/index.js').then(async m => console.log(m.formatUsageText(await m.fetchGoUsage())))"

# 发布（构建即目录复制，files: ["src"]）
npm publish

# 测试 / CI：目前不存在；若补测试须用内置运行器 node --test 或 bun test（维持零依赖）
```

## NOTES
- `src/index.js` 命名有误导性：它**不是**包入口（无 main 字段），只是被两个入口 import 的共享模块。
- 目录名 `opencode-status`、包名 `opencode-plan-usage`、remote `uoiszero/opencode-plan-usage` 三者不一致，勿混淆。
- 代码图盲区：`readGoApiKey` 经 `fetchGoUsage` 默认参数被调用，codegraph 不建该边。
- 测试注入点（设计如此）：`fetchGoUsage(key)` 可注入 key；`XDG_DATA_HOME`、`OPENCODE_AUTH_CONTENT` 环境变量可覆盖 key 读取源；全局 `fetch` 可 stub。
- 显示顺序与窗口键由 `WINDOW_LABELS` 决定（index.js:89）；API 返回的 percent/resetsAt 结构变化需调整 index.js。
