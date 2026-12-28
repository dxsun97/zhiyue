# 贡献指南

## 反馈问题

请注明浏览器和脚本管理器版本、脚本版本、页面类型、相关设置、复现步骤及预期结果。区分首次打开、滚动加载、站内切换和浏览器后退。请勿附带 Cookie、账号信息、真实私信或完整页面快照。

## 开发流程

1. 从 `main` 创建分支。使用 Node.js 22 或更高版本，执行 `npm ci --ignore-scripts`。
2. 修改 `src/` 下的模块。样式、配置字段和 DOM 选择器应与对应功能一起维护。不要直接修改生成的安装包。
3. 用虚构内容在 `test/` 添加回归样例。提交前执行 `npm run format` 和 `npm test`。CI 使用 `npm run format:check` 检查格式，并验证实际安装脚本。
4. 用脚本管理器导入 `dist/zhiyue.user.js`。验证受影响页面的首次加载、滚动加载、切换标签和返回，不应出现重复按钮或误隐藏相邻内容。
5. 提交合并请求时说明新增权限、手工验证范围及仍未覆盖的场景。

## 发布

脚本图标由[知乎站点图标](https://www.zhihu.com/favicon.ico)转换为 `assets/icon.png`，构建时内嵌到脚本中。

本地构建使用 `package.json` 的 `homepage` 作为仓库地址，GitHub Actions 构建使用当前仓库。反馈地址默认为该仓库的 Issues 页面，可通过 `bugs.url` 单独指定。

日常开发保持版本号不变，改动统一记入 [变更记录](CHANGELOG.md) 的「未发布」章节。

1. 确认 `package.json` 和 `package-lock.json` 的版本一致。后续发版可用 `npm version 1.0.1 --no-git-tag-version` 同步更新两者。
2. 在 `CHANGELOG.md` 中将本次变更移到对应的二级标题下，例如 `## 1.0.0 - 2026-01-01`。使用实际版本号和发布日期，版本号不带 `v`。
3. 运行 `npm test`，提交并推送发布所需的改动。在该提交上创建并推送标签，例如 `git tag v1.0.0`、`git push origin v1.0.0`。

[Release 工作流](.github/workflows/release.yml) 校验版本，提取对应章节作为发布说明，并复用 Node.js 22 和 24 的测试任务。全部通过后，工作流将同一构建的 `zhiyue.meta.js` 和 `zhiyue.user.js` 上传到 GitHub Release，使用仓库自带的 `GITHUB_TOKEN`。

正式版会标记为 Latest，供 Tampermonkey 通过 `releases/latest/download/` 检查更新。请确保新版本高于上一正式版。带预发布后缀的标签（如 `v1.0.1-rc.1`）会创建预发布版，不替换最新正式版。
