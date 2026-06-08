# Kyl SUB2API OAuth 自动流程扩展

这是一个 Chrome Manifest V3 扩展，用于自动执行 Kyl Invite 到 OpenAI OAuth 的完整流程，并在捕获 localhost callback 后通过 SUB2API 创建 OpenAI OAuth 账号。

## 文件说明

- `manifest.json`：Chrome 扩展清单文件。
- `background.js`：后台 Service Worker，负责流程状态、ChatGPT/OpenAI 清理、SUB2API 请求和 callback 处理。
- `content.js`：页面自动化脚本，负责 Kyl、OpenAI OAuth、provider 页面和 localhost callback 页面处理。
- `sidepanel/`：扩展侧边栏页面，用于启动流程、保存配置、选择分组和查看日志。

## 安装方式

1. 打开 `chrome://extensions/`。
2. 开启开发者模式。
3. 点击“加载已解压的扩展程序”。
4. 选择当前项目目录。

## 使用方式

1. 打开扩展侧边栏。
2. 填写 SUB2API 地址和 API Key。
3. 按需填写入口后缀和分组 ID。
4. 设置运行次数后点击“开始”。

API Key 会保存在扩展的 `chrome.storage.local` 中，不会提交到本仓库。

## 注意事项

- 扩展需要较宽的 host 权限，因为自动化流程会经过 Kyl 邀请页、OpenAI 认证页、provider 页面和 localhost callback 地址。
- 每轮开始前会清理匹配的 ChatGPT/OpenAI Cookie 和浏览器数据，降低旧登录状态对流程的影响。
- `.zip`、`.crx`、`.pem` 等打包产物和私钥文件已在 `.gitignore` 中排除。
