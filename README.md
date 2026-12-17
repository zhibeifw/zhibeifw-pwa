# 智悲佛网 PWA

原生 HTML、CSS、JavaScript 模块，不依赖框架或第三方运行库。在线课程数据、封面、音频沿用 App 的公开服务。没有账号、统计或音频下载。

## 本地运行

在仓库根目录执行：

```sh
python3 build.py
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist
```

打开 http://127.0.0.1:4173 。Service Worker 需要 localhost 或 HTTPS；手机不能通过普通局域网 HTTP 验证安装功能。

## 首页周榜

「本周热门」沿用课程目录 `index.json` 中的 `featured` 列表，每条包含 `title` 和 `seriesId`。按列表顺序去重，跳过已下架或没有单集的课程，最多展示十门。没有有效条目时隐藏该栏。网页随课程目录刷新榜单，不单独请求统计服务。

## 测试与打包

```sh
python3 build.py
node --test tests/*.test.mjs
```

构建输出在 `dist/`，可部署到 HTTPS 静态托管服务。线上 PWA 通过 Cloudflare Workers Builds 跟踪本仓库的 `main` 分支。推送到 `main` 后，Cloudflare 在根目录运行 `python3 build.py`，再按 `wrangler.jsonc` 部署静态资源。页面版本由 `Version.xcconfig` 生成。可在该提交的 GitHub 检查项 `Workers Builds: zhibeifw-pwa` 查看部署结果。

`prepare.py` 从共用设计令牌及官方 Material 图标生成网页资源。样式改 `style.template.css`，尺寸和配色改 `doc/design-tokens.json` 中 `_pwa`，然后重新生成。Logo 与 App 图标随 `assets` 提供。Material SVG 来自 `doc/icons-material`，许可证和来源见根目录 NOTICE。
