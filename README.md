# opencode-i18n

把 [opencode](https://opencode.ai) CLI 的英文 TUI、帮助文本、内置工具描述等汉化为中文。原版 `opencode` 保留不动，中文版另存为 `opencode-zh`。

## 工作原理

opencode 是 Bun 编译的单体 ELF 二进制（约 144 MB），里面所有英文文案以明文 UTF-8 字符串形式存在。本工具通过**等长字节替换**把英文文案就地改为中文，生成新的二进制文件。

中文译文的 UTF-8 字节数必须 ≤ 英文原文字节数；不够用空格补齐（或 `\0`），超长的条目登记在 `overflow.json` 由人工缩写。

由于 Bun 把整段 JS 源码作为一段巨型 ASCII run 存放，extract 用三条路径提取候选：

1. **seeds 路径**：对 `filters/seeds.txt` 中每条已知靶子，用 `Buffer.indexOf` 直接定位字节偏移
2. **run 路径**：扫描独立的 NUL 终止 ASCII run（短文本）
3. **正则路径**：在大 run（≥ 2KB）内部用 `describe:"..."`、`"description":"..."`、`"You are ..."` 等正则挖嵌入字面量

详见设计规格：`docs/superpowers/specs/2026-05-24-opencode-i18n-design.md`

## 在 opencode 1.15.10 上的实测

```
opencode 二进制：144 MB
ASCII run 总数：255,949
seeds 命中：37
quoted 抽取：857
合并候选：134,934
最终入表：1104（Tier-1: 39，Tier-2: 1065）
```

## 安装

```bash
cd ~/superpowers-zh/tools/opencode-i18n
# 软链到 ~/.opencode/i18n 方便 cd（可选）
ln -sf "$(pwd)" ~/.opencode/i18n
```

## 首次生成

```bash
# 1. 提取英文文案表（写入 catalog/strings.json）
node bin/extract.mjs

# 2. 编辑 catalog/zh-CN.json 填写中文译文
#    注意：每条 zh 的 UTF-8 字节数必须 ≤ 对应 en 的字节数。
#    超长会被 apply 拒绝并写入 overflow.json，需要你缩写后重试。

# 3. 生成 ~/.local/bin/opencode-zh
node bin/apply.mjs

# 4. 冒烟测试
node bin/verify.mjs

# 5. 使用
opencode-zh --help
```

## opencode 升级后的流程

```bash
# 1. 升级原版
opencode upgrade

# 2. 提取新版本字符串
node bin/extract.mjs --output catalog/strings.next.json

# 3. 合并：已翻译条目自动保留，新增/变更条目标记待审
node bin/diff-versions.mjs catalog/strings.json catalog/strings.next.json \
     --merge-translations catalog/zh-CN.json \
     --output-catalog catalog/strings.json

# 4. 处理 zh-CN.json 中 status=needs-review 与 status=pending 的条目

# 5. 重新生成
node bin/apply.mjs
node bin/verify.mjs
```

## 命令参考

### extract.mjs

```bash
node bin/extract.mjs [options]
  --binary <path>            原版二进制（默认 ~/.local/bin/opencode）
  --output <path>            输出 strings.json
  --min-len <n>              ASCII run 最小长度，默认 8
  --include-tier3            包含 Tier-3 候选（默认关闭）
  --large-run-threshold <n>  视为"大 run"的字节阈值，默认 2000
  --opencode-version <ver>   覆盖默认版本号
```

### apply.mjs

```bash
node bin/apply.mjs [options]
  --binary <path>          原版二进制
  --catalog <path>         strings.json
  --translations <path>    zh-CN.json
  --output <path>          输出 opencode-zh
  --dry-run                只检查不写入
  --force                  忽略 SHA256 不匹配（不推荐）
```

退出码：
- 0 = 成功
- 2 = SHA256 不匹配且未加 --force
- 3 = 输出大小异常（程序 bug，需上报）

### verify.mjs

```bash
node bin/verify.mjs [options]
  --binary <path>        opencode-zh 路径
  --original <path>      原版路径（用于对比 --help 行数）
  --translations <path>  zh-CN.json
```

5 项必须检查：`--version` 启动、`--help` 启动、`--help` 含中文、`--help` 不含已翻译英文、`--help` 行数差 ≤5%。

### diff-versions.mjs

```bash
node bin/diff-versions.mjs <old-strings.json> <new-strings.json> [options]
  --merge-translations <path>   合并到此 zh-CN.json
  --output-catalog <path>       同时输出新 catalog 到此处
```

输出四类：unchanged / modified / created / removed。modified 检测基于 3-gram Jaccard 相似度（同 category 内 ≥ 0.45 视为修改）。

## 常见问题

**Q: 我填的中文比英文长怎么办？**
A: 看 `catalog/overflow.json`，把超长条目缩写后重新 `apply`。例如 `manage AI providers and credentials`（35 字节）可缩写为 `管理 AI 提供商与凭证`（27 字节）。

**Q: 字节补齐会破坏对齐吗？**
A: opencode 的 `--help` 输出由 yargs 渲染，会重新计算列宽，所以中文 + 补齐空格通常不影响最终显示。但中文宽字符在终端中占两个 cell，列对齐可能略有偏移——这是显示问题，不是数据损坏。

**Q: `apply.mjs` 报 "binary sha256 mismatch"？**
A: 你升级了 opencode，需要先重新 `extract`。或者用 `--force` 强行套用旧表（不推荐，offsets 可能位移导致替换错位置）。

**Q: 可以替换工具描述（`description`）吗？**
A: 可以——内置工具的 description 也是二进制中的明文字符串，extract 的正则路径会把它们标为 Tier-1。

**Q: 安全性？这会不会引入漏洞？**
A: 等长字节替换不改变二进制结构，不引入新代码。但你需要自己审计 `zh-CN.json` 内容——往里塞奇怪字符（如终端控制序列）可能在显示时造成意外效果。

## 项目结构

```
tools/opencode-i18n/
├── bin/                      # CLI 入口
│   ├── extract.mjs
│   ├── apply.mjs
│   ├── verify.mjs
│   └── diff-versions.mjs
├── lib/                      # 可测试的纯函数模块
│   ├── io.mjs                # JSON / sha256 / byteLen
│   ├── scan.mjs              # 字符串提取 + seed 定位 + 正则
│   ├── classify.mjs          # Tier 分级
│   └── patch.mjs             # 长度检查 + 补齐 + 字节写入
├── filters/                  # 提取规则
│   ├── seeds.txt
│   ├── blocklist.txt
│   └── allowlist.txt
├── catalog/
│   ├── strings.json          # 自动生成的英文文案表（含字节偏移）
│   ├── zh-CN.json            # 中文译文表（人工/LLM 填写）
│   └── overflow.json         # 超长条目报告（apply 自动生成）
└── tests/                    # node:test 测试（32 个用例）
```

## 测试

```bash
npm test                 # 全部 32 个测试
npm run test:unit        # 单元（io / scan / classify / patch）
npm run test:integration # 集成（端到端 mock 二进制）
```

## 已知限制

- `manage MCP` 作为 seed 会替换 `manage MCP (Model Context Protocol) servers` 的前 10 字节——前缀型 seed 可能命中更长字符串的开头。如需精确控制，请把完整字符串加进 seeds.txt 而不是前缀。
- TUI 实时输出（Bubble Tea 渲染的状态栏、菜单等）能否被替换取决于具体字符串是否在二进制中以明文存在。当前 seeds 主要覆盖 `--help` 与工具 description，TUI 文案需要逐个调研。
- 不能改字符串内部的格式化插值（如 `${var}` 模板），blocklist 已默认排除。

## License

MIT
