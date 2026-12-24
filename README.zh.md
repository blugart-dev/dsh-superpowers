# dsh-superpowers

[English](README.md) | 中文

为 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）打包的
[Superpowers](https://github.com/obra/superpowers)：Jesse Vincent 的智能体工程方法论技能库
（头脑风暴、编写计划、测试驱动开发、系统化调试、完成前验证、代码评审），以单个 DSH 插件包（bundle）交付。

| | |
|---|---|
| 上游 | `obra/superpowers` **v7.1.0**，提交 `522986da`（[pin](upstream/pin.json)） |
| 技能 | 全部 15 个技能，上游 `skills/` 下的 81 个文件，每个文件都经过 git blob 哈希校验；其中 80 个与上游逐字节一致 |
| 已测试 | DeepSeek Harness `0.3.0-rc.5`（无头会话），Windows 11。1.0.x 版本在 Desktop `0.2.0-rc.2` 上测试 |

## 包含什么

该插件包向 DSH profile 添加三行插件，每一行都可以单独开关：

| 行 | 默认 | 作用 |
|---|---|---|
| `dsh-superpowers-skills` | 开 | 在所有工作区的每个会话中提供技能。 |
| `dsh-superpowers-bootstrap` | 开 | 把上游的会话启动文本（包裹 `using-superpowers`），连同 DSH 工具映射，放进每个会话的系统提示词，替代 DSH 没有的 `SessionStart` 钩子。子智能体（`delegationDepth > 0`）不注入，与上游一致。 |
| `dsh-superpowers-gate` | **关** | 可选的强制机制：会话加载技能之前，拒绝对源文件的 `write`、`edit` 和 `apply_patch`。**并非**上游的一部分。 |

与上游的差异刻意保持最小。上游的
[移植指南](https://github.com/obra/superpowers/blob/main/docs/porting-to-a-new-harness.md)
要求永远不要为适配某个 harness 而修改技能正文，本移植遵循这一点：

- **技能原样交付：** 唯一的例外，是在 `using-superpowers` 的 “Platform Adaptation” 列表中加了一行指向 DSH 映射的说明，这也是指南唯一允许的改动。
- **一个 DSH 专用文件：** [`using-superpowers/references/dsh-tools.md`](skills/using-superpowers/references/dsh-tools.md)，把技能里的动作映射到 DSH 工具。它说明 `superpowers:<name>` 要按 `<name>` 加载、子智能体只有一层，以及如何在 Windows 上运行 bash 辅助脚本。引导文本会内联这份映射，因此每个会话都能看到。
- **改动记录：** 每处改动都是 [`overlays/`](overlays/) 中可审阅的文件；`skills/` 中没有任何手工维护的内容。

## 安装

在 DSH Desktop 的 **插件（Plugins）** 页面选择安装，输入：

```
@blugart-dev/dsh-superpowers
```

这会从 [npm](https://www.npmjs.com/package/@blugart-dev/dsh-superpowers) 安装最新版本，DSH 的插件管理器会在下载前检查兼容性。也可以直接从 GitHub 安装：`github:blugart-dev/dsh-superpowers#v1.1.0`（固定版本标签）或 `github:blugart-dev/dsh-superpowers`（跟随 `main`）。

也可以在 Creator 模式下让智能体执行：
`plugin_manager { action: install_bundle, spec: "@blugart-dev/dsh-superpowers" }`。

**安装或更新后请重启 DSH**：替换已安装的包需要加载新的模块代。

### 验证是否生效

在任意工作区新建会话并发送一条消息，然后在本仓库的克隆中运行：

```
npm run inspect-session
```

它读取 DSH 自己的会话日志，期望看到 `Bootstrap  present once in the system prompt`。
详见 [docs/VERIFYING.md](docs/VERIFYING.md)（英文）。

## 配置

可在插件页面开关各行，或执行：

```
plugin_manager { action: set_plugin, target: dsh-superpowers-bootstrap, enabled: false }
```

**开启门禁：** 启用 `dsh-superpowers-gate` 行，并在 profile 补丁中以 `gate: true` 覆盖其 `config`。
覆盖会整体替换 `config` 块，因此请写全所需字段。`requiredSkills` 可限定哪些技能能解除门禁，
例如 `[test-driven-development, systematic-debugging]`；默认空列表表示任何技能都可以。
门禁自带的恢复技能 `superpowers-workflow` 始终能解除门禁，因此会话不会被锁死。

门禁的局限：它覆盖 `write`、`edit` 和 `apply_patch`（只有补丁涉及的每个文件都是工作流产物时才豁免），但看不到 shell 写入，也看不到 `run_code` 程序直接进行的文件写入；它只在拒绝消息中给出恢复技能的名称，不会提前宣传。

技能名称冲突、子智能体与诊断日志（`diagnosticsLog`）等细节，请参阅 [README.md](README.md)。

## 已知局限

- **测试平台**：实际会话只在 Windows 11 上运行过；本版本在无头会话中测试，未在 DSH Desktop 中测试。`compat` 工作流在 Ubuntu 和 Windows 上检查捆绑包能否组装，但不调用模型。macOS 未测试。
- **模型**：只用 DeepSeek 的模型测试过，主要是 `deepseek-flash`。
- **没有效果数据**：测试检查的是方法论是否生效（写代码前加载正确的技能、先写测试、验证是新鲜的），并不衡量项目是否因此做得更好，也不声称任何此类数字。
- **子智能体的模型**：上游的子智能体驱动开发会为每个子智能体选择模型。在 DSH 上这需要开启子智能体模型选择设置（默认关闭）；否则所有子智能体都使用当前会话的模型。
- **映射仍在完善中**：到目前为止，每次长时间的实地测试都发现了 DSH 工具映射中需要修正的地方。预计后续补丁版本还会有修正。
- **收尾时的验证**：在大约三分之一的收尾回合中，模型会复述之前的测试结果，而不是重新运行测试，尽管 `verification-before-completion` 明确禁止这样做（见 [CHANGELOG.md](CHANGELOG.md)）。
- **门禁需要手动开启**，并且看不到通过 shell 或由 `run_code` 程序直接进行的写入。

## 卸载

在插件页面移除该插件包，或执行
`plugin_manager { action: remove_bundle, target: "@blugart-dev/dsh-superpowers" }`，然后重启 DSH。

## 开发

需要 Node ≥ 23.6 和 git：

```
npm run verify        # sync:check + 契约检查 + 单元测试
npm run compat        # 检查插件包能否在已安装的 DSH 上正确组合（不调用模型）
npm run eval:harness  # 用真实的无头 DSH 会话做行为测试（会消耗 API token）
```

参见 [CONTRIBUTING.md](CONTRIBUTING.md) 与 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)（英文）。

## 许可

MIT。技能源自 obra/superpowers，Copyright (c) 2025 Jesse Vincent，遵循 [LICENSE.superpowers](LICENSE.superpowers)
中的 MIT 许可；本包的许可见 [LICENSE](LICENSE)。
