# ✨ 怦然助手 — FiL Wardrobe Helper (Unofficial)

专为 [outfit.flippedinlove.app](https://outfit.flippedinlove.app/) 打造的 100% 本地配装优化助手（非官方），支持 **简体中文 / 繁體中文 / English / Tiếng Việt**（自动跟随网站右上角国旗语言切换）。

A 100% local, privacy-friendly outfit optimizer for [outfit.flippedinlove.app](https://outfit.flippedinlove.app/) (Unofficial), with automatic **CN / TW / EN / VN** localization synced to the website's language flag.

---

## 🌟 核心功能 / Key Features

1. **🔍 图鉴页一键扫页（Explore Upgrade Badges）**
   - 零额外服务器请求，在本地一键算完本页所有未拥有服饰，自动贴上 **`双涨` / `时装周` / `约会` / `加分` / `已有平替`** 角标，买前一眼决策。
   - Zero extra server requests — batch-scans all unowned items locally and badges them with **Both+ / FW+ / Date+ / Tag+ / Skip** before you buy.

2. **👗 服饰详情买前决策面板（Pre-Purchase Decision Panel）**
   - 点开任意服饰自动对比 **64 个官方时装周主题**、**约会关卡（带 1★–3★ 评星）** 以及 **自身主风格 + 标签** 的完整 13 部位总分差（含连身装 vs 上下装切换与 Top-6 联动说明）。
   - Click any item to view exact 13-slot global score upgrades across all **64 Fashion Show themes**, **Dating stages (with 1★–3★ ratings)**, and **Dress vs Top+Bottom** comparisons.

3. **⭐ 约会三星进度管理（3-Star Stage Progress Tracker）**
   - 可一键按当前衣柜自动标记已达 3★ 的约会关卡，开启 **「约会仅聚焦未三星关卡」** 后只看还没拿满 3★ 的关卡，支持 JSON 进度导入导出。
   - Track cleared 3★ dating stages, focus recommendations only on stages under 3★, and export/import progress as JSON.

4. **⚡ 13 部位全局最优搭配 & 候选差值（13-Slot Optimal Outfit Solver）**
   - 按任意时装周主题或男主约会关卡一键算出你的衣柜 13 部位严格全局最高分搭配，并在配装页直接标出候选单品的真实整套分差。
   - Computes the exact 13-slot global maximum outfit for any Fashion Show theme or Partner Dating stage, plus real full-outfit deltas on Tag Explorer candidates.

5. **🔒 快捷入库 + 只读安全模式（Quick Wardrobe Sync & Read-Only Mode）**
   - 支持手动点击快捷加入/移出衣柜；也可随时开启 **「🔒 只读安全模式」**，彻底禁用一切写入请求。
   - Optional manual one-click add/remove to wardrobe, or toggle **Read-Only Mode** ON for 100% read-only scoring.

---

## 📦 安装方式 / Installation

### 🦊 Firefox（电脑版 + 安卓手机版 / Desktop & Android）
- 即将上架 Firefox Add-ons 官方商店（审核中）。
- Coming soon to Mozilla Firefox Add-ons (submission in progress).

### 🌐 Chrome / Edge（电脑版 / Desktop）
- 即将上架 Chrome Web Store（审核中）；也可从本仓库克隆源码后在 `chrome://extensions/` 开启「开发者模式」→「加载已解压的扩展程序」选择仓库根目录加载。
- Coming soon to Chrome Web Store; developers can also clone this repo and load it unpacked via `chrome://extensions/`.

### 📱 iPhone / iPad（Safari）& 通用油猴脚本（Userscript）
1. 在 App Store 安装免费应用 **Stay**（或 **Userscripts**），并在 `设置 → Safari 浏览器 → 扩展` 中启用。
2. 打开本仓库右侧 **[Releases](../../releases)** 页面，点击附件 **`fil-wardrobe-helper.user.js`** 并导入到 Stay。
3. 使用 Safari 访问 [outfit.flippedinlove.app](https://outfit.flippedinlove.app/) 即可使用！
*(电脑端与安卓端已安装 Tampermonkey / Violentmonkey 的用户，同样可直接安装 `fil-wardrobe-helper.user.js`。)*

1. Install the free **Stay** (or **Userscripts**) app from the App Store and enable it in `Settings → Safari → Extensions`.
2. Open the **[Releases](../../releases)** page, tap **`fil-wardrobe-helper.user.js`**, and import it into Stay.
3. Visit [outfit.flippedinlove.app](https://outfit.flippedinlove.app/) in Safari!

---

## 🔒 隐私与免责声明 / Privacy & Disclaimer

- 详见 [PRIVACY.md](./PRIVACY.md)：本工具仅运行于 `https://outfit.flippedinlove.app/*`，**零数据收集、零统计追踪、零第三方服务器**。
- See [PRIVACY.md](./PRIVACY.md): Runs strictly on `https://outfit.flippedinlove.app/*` with **zero data collection, zero telemetry, and zero third-party servers**.
- *非官方玩家自制工具，与《怦然星动》官方及 outfit.flippedinlove.app 无任何隶属关系。Unofficial fan-made tool, not affiliated with Flipped in Love or outfit.flippedinlove.app.*

---

☕ 觉得好用？请作者喝杯咖啡 / Enjoying this free helper? [Buy Me a Coffee](https://buymeacoffee.com/console.log.itsestee)
