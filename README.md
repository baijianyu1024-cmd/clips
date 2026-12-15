# Clips

在浏览器中边读边记，把摘录、想法、截图和视频引用保存到自己的文件夹。

Clips 是一个 Chrome 扩展，包含侧边栏和本地笔记库。**不需要 ChatGPT 账号、不需要部署服务器。** 普通记录无需 API Key；AI 功能按需配置 DeepSeek、Supadata 或火山方舟。

[下载安装包](https://github.com/baijianyu1024-cmd/clips/releases/latest/download/clips-chrome-extension.zip) · [更新日志](CHANGELOG.md) · [所有版本](https://github.com/baijianyu1024-cmd/clips/releases) · [隐私说明](PRIVACY.md) · [自行二次开发](DEVELOPMENT.md)

## 功能

- **边读边记**：摘录原文、写想法、粘贴或上传图片；切换网页时保留当前笔记，保存到不匹配的文章前再次确认。
- **笔记库**优先使用原文封面，取不到时在本地绘制插画。查看原文副本时，可以对照页边想法，或切换到专注阅读。
- **Markdown**：基本格式、列表、链接、表格、行内代码与代码块，编辑时直接渲染。
- **基于笔记提问**：检索笔记与已保存的原文片段，多轮追问、核对引用，再整理成新笔记。[使用说明](docs/LEARNING.md)。
- **核心摘要**：结合当前可读取的页面内容、阅读记录和补充信息生成，支持修改及重新生成。
- **理解 / 翻译**：支持引用、图片和多轮追问；可将问答整理成想法，经确认后保存。
- **YouTube 阅读**：获取原生字幕、生成 Overview、双语关键引用、字幕翻译、章节跳转与播放跟随；视频中可快速保存当前上下文的引用。
- **本地资料库**：笔记、图片与字幕直接写入所选文件夹，支持完整备份和 Markdown 导出。

## 安装（Windows / macOS）

### 让 Agent 帮你安装

可以把本仓库链接交给能访问本机文件、执行命令的 Agent（例如本地运行的 Codex），让它按照本说明协助安装。能否代为操作 Chrome 取决于 Agent 的浏览器工具及授权；加载扩展、授权笔记文件夹等步骤可能需要你亲自点击。只提供聊天或仅在云端运行、未连接本机的 Agent，可以提供操作指导，不能直接安装到你的电脑。

复制下面这段话，连同仓库链接一起发给 Agent：

> 请帮我安装 [Clips](https://github.com/baijianyu1024-cmd/clips)，用于日常使用。先阅读 README，识别我的 Windows 或 macOS 环境，优先下载最新 Release 中的 `clips-chrome-extension.zip`，解压到长期保留的目录，再协助我加载到 Chrome，并设置独立的本地笔记文件夹。需要我手动操作时，请明确告诉我步骤。安装完成后，检查侧栏能否打开，并陪我保存、重新打开一条测试笔记。API Key 我会自己在插件设置里填写。

普通安装使用不需要 Fork、Git 或 Node.js，也不需要从源码构建；想二次创作时再参考下方的「自行二次开发」。

### 手动安装

1. 使用桌面版 Chrome，下载上方的 `clips-chrome-extension.zip`。请选这个附件，而不是 GitHub 自动生成的 `Source code.zip`。
2. 解压到一个长期保留的文件夹，例如 `Documents/Clips/extension`。不要在 ZIP 压缩包里直接打开。
3. 在 Chrome 地址栏打开 `chrome://extensions`，开启右上角的「开发者模式」。
4. 点击「加载已解压的扩展程序」，选择刚解压的 `clips-chrome-extension` 文件夹；其中应直接包含 `manifest.json`。
5. 安装后打开本地笔记库，选择一个**单独的空文件夹**保存笔记。插件文件夹与笔记文件夹应分开。
6. 将 Clips 固定到工具栏；打开文章或视频，点击 Clips 图标，在侧边栏中手动开始笔记。

建议使用最新版 Chrome；扩展声明的最低版本为 116。当前以桌面 Chrome 为目标，尚未完成 Windows 真机和其他浏览器的兼容性实测。它不是 Chrome Web Store 安装包，首次需要按上述步骤加载，也不会自动更新。

### 更新

先保存草稿并做资料库备份，再下载新版 ZIP，将文件覆盖到**原插件目录**。回到 `chrome://extensions`，点击 Clips 卡片上的「重新加载」，重新打开侧栏；如需 YouTube 页面内入口，请刷新视频页面。不要先卸载插件，以免丢失本机设置与未保存的草稿。

### AI 设置

在侧栏或笔记库打开「阅读设置」，点击对应输入框旁的「获取 API Key」前往官方控制台：[DeepSeek](https://platform.deepseek.com/api_keys) · [Supadata](https://dash.supadata.ai/)。填写 Key 后保存并授予对应服务权限：

| 能力 | 需要的服务 |
| --- | --- |
| 普通笔记、图片、标签、导出 | 无 |
| 核心摘要、理解与翻译 | DeepSeek |
| AI 封面（选填） | [火山方舟](https://ark.volcengine.com/region:cn-beijing/apikey) · 豆包 Seedream 5.0 Flash（默认）或 4.0 |
| 获取 YouTube 字幕 | Supadata |
| YouTube Overview、字幕与引用翻译 | Supadata + DeepSeek |

首次设置或「阅读设置 → AI 封面」可选填独立的火山方舟 API Key。在侧栏点当前笔记的封面，或在笔记库选「更换封面」。点「AI 封面」确认模型，选风格后点「生成一张」，预览后再保存。每次生成都可能计费。留空可照常使用原图和本地插画。

DeepSeek 模型名称可在设置中修改，当前默认 `deepseek-flash`。图片理解要求模型支持图像输入，请使用服务商当前支持的模型。模型可用性、配额及 API 费用由各服务商决定。

Key 默认仅保留到浏览器会话结束，勾选「记住到本机」后才保存在插件本机存储中；不会写进笔记文件夹或 Markdown 导出。不提供公共 Key，也不要求把 Key 写入源码、`.env` 或 GitHub。

## 数据与迁移

资料库文件夹结构：

```text
My Clips/
  clips.json          # 笔记、标签和记录
  images/             # 图片
  transcripts/        # 字幕、Overview 和翻译
  conversations/      # 对话及材料快照
  materials/          # 已保存的原文片段
  backups/            # 上一次修改前的数据
  README.txt
```

换电脑时，先保存所有草稿，使用「资料库与备份 → 完整备份到文件夹」，或关闭编辑后复制整个资料库。在新电脑安装 Clips，再选择复制过去的资料库文件夹。Windows 和 Mac 使用同一种数据格式；API Key 和文件夹权限需要在新电脑重新配置。

笔记的正式数据保存在文件夹中。浏览器仍保存文件夹授权、设置、缓存和未提交的草稿，所以迁移前务必先保存。**此版本没有云同步，不支持多台电脑同时编辑同一个网盘文件夹。** Markdown 导出适合阅读和分享；完整恢复请保留整个原始资料库。

未提交的输入与 AI 笔记预览会在当前浏览器自动暂存，按资料库及对话／来源页面隔离，不包含在资料库文件夹备份中。迁移或清理浏览器数据前，请先正式保存需要保留的内容。

## 边界

- 仅在用户触发时读取已授权页面中的可获取内容；飞书、画板、懒加载页面和受限内容不保证完整提取，无法读取时会提示范围。
- YouTube 字幕依赖 Supadata 的原生字幕接口；没有可用字幕的视频不会自动转录音频。
- 插件设置页、浏览器内置 PDF 阅读器等页面可能不允许注入脚本。
- 本仓库仅包含可独立运行的本地版；不包含作者个人云端站点、托管配置、笔记数据或私人部署历史。

## 在 Codex 中操作笔记

通过 MCP 或 CLI，让 Codex 搜索笔记、读取已保存材料，把对话中的结论保存为独立笔记或追加记录。支持 Windows / Mac，连接自己选择的资料库，不需要共享 API Key。

先安装插件，再按 [Agent / MCP 安装说明](docs/AGENT.md) 配对。Chrome 需保持运行；保存不额外调用 DeepSeek。

## 自行二次开发

**原仓库由作者维护。** 开源不代表开放原仓库的写入权限。你可以点击 GitHub 上的 **Fork** 将项目复制到自己的账号，再克隆自己的仓库并独立修改、发布；这些改动不会影响原仓库或作者的笔记。也可以直接下载源码进行本地修改。

需要 Node.js 22.13 或更新版本与 npm：

```sh
git clone https://github.com/baijianyu1024-cmd/clips.git
cd clips
npm ci
npm test
npm run package
```

产物在 `dist/clips-chrome-extension/` 与 `dist/clips-chrome-extension.zip`。修改源码后重新打包，在扩展管理页加载或重载该目录即可。打包流程会重新构建富文本编辑器，并生成 `SHA256SUMS.txt`。

| 目录 | 内容 |
| --- | --- |
| `extension/` | Manifest V3 扩展、侧栏、本地笔记库及存储适配器 |
| `editor/` | Tiptap / ProseMirror 编辑器源码 |
| `scripts/` | 编辑器构建、打包与公开内容检查 |
| `tests/extension/` | 自动化测试，使用虚构数据和临时文件夹 |

代码中的 `adapter.cloud` / `CLOUD` 是历史命名的资料库接口；本发行版只路由到本地文件夹，不发送到笔记云服务。

## 许可证与致谢

项目使用 [MIT License](LICENSE)，允许修改、分发和二次开发，请保留许可证与版权声明。

### YouTube 功能来源

**Clips 的 YouTube 相关能力是在参考 Zara Zhang（[@zarazhangrui](https://github.com/zarazhangrui)）的开源项目 [youtube-digest](https://github.com/zarazhangrui/youtube-digest) 后进行的二次创作。**

字幕阅读、Overview、翻译和快捷引用等能力参考了原项目的实现与交互，并结合 Clips 的本地资料库、随读记录与笔记回顾流程进行了适配。感谢 Zara Zhang 分享原项目。原项目的 MIT 许可证与版权声明已保留在 [THIRD_PARTY_NOTICES](extension/THIRD_PARTY_NOTICES.txt) 中，也随安装包分发。

### 其他开源依赖

编辑和渲染使用 Tiptap、ProseMirror、Marked 与 markdown-it。完整声明见 [THIRD_PARTY_NOTICES](extension/THIRD_PARTY_NOTICES.txt) 和 `extension/vendor/` 中的许可证；这些声明也包含在安装包内。
