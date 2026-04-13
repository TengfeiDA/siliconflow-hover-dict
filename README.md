# SiliconFlow Hover Dictionary

一个纯前端的 Chrome 扩展（Manifest V3），用于英文网页的悬停取词：

- 鼠标悬停在英文单词上 **超过 1 秒**，自动弹出半透明浮框，显示该单词的简单英英释义。
  释义优先使用 [Free Dictionary API](https://dictionaryapi.dev/)（免费、无 Key），查不到时回落到你配置的
  [硅基流动](https://cloud.siliconflow.cn/) LLM。
- 悬停中按下 macOS 的 **Option (⌥)** 键，浮框内容立刻切换为该单词 **在当前段落语境中的英文解释**
  （通过硅基流动 LLM 生成）。
- **左键单击浮框**，把该单词 + 释义保存到本地生词本，按 `网页标题 - YYYY-MM-DD` 分组。
- 工具栏弹窗可以一键 **导出 Markdown 或 JSON** 生词本。

## 安装

1. 打开 `chrome://extensions/`，右上角打开 **开发者模式**。
2. 点击 **加载已解压的扩展程序**，选择本项目目录。
3. 点击扩展图标 → **Open settings →**，填入硅基流动 API Key，
   选择或输入模型（默认 `Qwen/Qwen2.5-72B-Instruct`），点 **测试连接** 确认 ✓。
4. 打开任意英文网页，点击工具栏图标，勾选 **Enable on this site**。
5. 悬停英文单词即可使用。

## 安全说明

- API Key 只保存在本机 `chrome.storage.local`，**不会** 通过 Google 账号同步、
  也不会被发送到除 `api.siliconflow.cn` 外的任何服务器。
- 扩展没有后端，所有请求都是浏览器直连。
- 扩展的 `host_permissions` 只声明了 `api.dictionaryapi.dev` 与 `api.siliconflow.cn`，
  你可以在 DevTools 的 Network 面板核实。
- 请不要把导出的 `vocab-*.json` 跟 API Key 一起公开分享（JSON 导出只含生词，不含 Key；
  但你可以用 `chrome.storage.local` 的其他工具再次检查）。

## 调试提示

- 如果浮框不出现：先确认 **已为当前站点启用**；再检查 DevTools Console 是否有错误；
  某些站点（例如 `chrome://`、Chrome Web Store）禁止内容脚本注入。
- 如果 LLM 请求报错：到设置页点 **测试连接**，确认 Key 与模型名正确。
- 若词典 API 返回 404（变形词 / 专有名词），浮框会自动显示 "llm" 标签的回落释义。

## 文件结构

```
manifest.json
background.js
content/
  api.js         # 词典 / 硅基流动 API 封装
  content.js     # 悬停检测、Shadow DOM 浮框、Option 切换、单击保存
  hover.css      # 浮框样式
popup/           # 工具栏弹窗（站点开关 + 导出）
options/         # 设置页（API Key / 模型 / 测试）
icons/
```
