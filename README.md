# 🎡 转盘Bot笔记工坊（小红书互动转盘生成器）

纯前端、零构建、零后端依赖的小红书「转盘bot」笔记制作工具，**开箱即用，直接部署到 Cloudflare**。

## ✨ 核心功能

- **小红书标准画幅实时预览**：默认 `3:4` 竖版（1080×1440），可一键切换 `1:1` 方形、`9:16` 全屏。
- **6 套高颜值审美皮肤**：奶油蜜桃、薄荷汽水、复古备忘录、多巴胺糖果、暗夜霓虹、极简白卡。
- **6 套爆款预设模板**：今天吃什么、今日幸运签、周末去哪玩、学习打卡奖励、深夜心动塔罗、粉丝宠粉抽奖。
- **灵活选项编辑**：支持 Emoji、文字、扇区权重（概率/宽度）、一键打乱、批量多行粘贴导入。
- **真实物理试转体验**：点击转盘即可旋转，带减速曲线、指针越界回弹微抖与彩带粒子效果。
- **多种发布格式一键导出（100% 浏览器本地完成）**：
  - 📷 **高清封面 PNG**（1080P 无损清晰）
  - 🏆 **结果配图 PNG**（带「本次抽中结果」高亮卡片）
  - 🎞️ **循环旋转 GIF 动图**（内置零依赖纯 JS GIF89a 编码器，发小红书适合粉丝截图抽奖）
  - 🎬 **3 秒旋转视频 WebM**（浏览器原生 `MediaRecorder`，粉丝可长按暂停/截图）
- **4 种风格小红书文案生成器**：高互动爆款风、极简 Bot 风、治愈系碎片风、宠粉福利抽奖风，含标题、正文、标签与置顶评论话术，一键复制。
- **本地草稿库 + 零后端互动链接**：草稿保存在 `localStorage`；点击「复制互动链接」生成 `#play=...` 链接，粉丝打开即进入纯享全屏转盘模式，无需数据库。

## 🔍 参考的 GitHub 开源项目

在设计本项目时调研并借鉴了以下公开仓库的实现思路：

- **[CrazyTim/spin-wheel](https://github.com/CrazyTim/spin-wheel)** — 轻量、主题可定制的 Canvas 转盘组件设计思路。
- **[lvzhongpei/lucky-wheel](https://github.com/lvzhongpei/lucky-wheel)** — 自定义扇区权重、概率与中奖交互逻辑。
- **[wh131462/eh-tools](https://github.com/wh131462/eh-tools)** — 面向小红书小程序/H5 场景的自定义大转盘功能。
- **[geekfoxcharlie/XHS-TextCard](https://github.com/geekfoxcharlie/XHS-TextCard)** — 纯前端零后端的小红书卡片渲染与本地隐私方案。
- **[LgoLgo/md2pic](https://github.com/LgoLgo/md2pic)** — 零构建、纯静态、可直接部署至 Cloudflare Pages 的小红书 3:4 导出架构。
- **[zaneven/WePost](https://github.com/zaneven/WePost)** — 适配 Cloudflare Pages 部署的一站式社媒卡片工具结构。

## ☁️ 部署到 Cloudflare

本项目**无需任何构建步骤**（无 `package.json` / 无需 `npm run build`），所有文件均为原生 HTML / CSS / ES Modules。

### 方式一：Cloudflare Dashboard + GitHub（最简单）
1. 将本目录推送到你的 GitHub 仓库。
2. 登录 Cloudflare Dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**。
3. 选中仓库，构建设置保持：
   - **Framework preset**: `None`
   - **Build command**: *(留空)*
   - **Build output directory**: `/`（或留空）
4. 点击 **Save and Deploy**，几秒即可上线获得全球 CDN 域名。

### 方式二：使用 `cf` CLI 直接部署静态目录
在本机已安装并登录 Cloudflare `cf` CLI 后，直接在 `d:\wheelbot` 目录下执行静态站点/Pages 部署命令上传当前目录即可。

## 📁 项目结构

```text
wheelbot/
├── index.html          # 主界面（左侧实时预览 + 右侧编辑工作台）
├── styles.css          # 响应式现代卡片工坊样式
├── _headers            # Cloudflare Pages 响应头与缓存配置
├── js/
│   ├── presets.js      # 6 套主题配色与 6 套爆款转盘模板
│   ├── renderer.js     # 高清 Canvas 2D 渲染引擎（权重扇区/Emoji/指针/粒子）
│   ├── gif.js          # 纯前端零依赖 GIF89a 动图编码器
│   ├── copywriter.js   # 4 种小红书爆款文案生成器
│   └── app.js          # 交互控制、物理旋转、PNG/GIF/WebM 导出、草稿与分享
└── README.md
```
