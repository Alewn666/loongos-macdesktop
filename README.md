# LoongOS 桌面 · macOS 交互逻辑复刻（网页版）

用原生 HTML / CSS / JavaScript 在浏览器里复刻 LoongOS（macOS 风格）桌面的交互逻辑：
App 与窗口解耦、全局菜单栏、Dock、窗口拖拽 / 缩放 / 最小化 / 关闭、Cmd 快捷键。

零构建依赖，直接打开 `index.html` 即可运行。

## 功能

- 引导页进入桌面（解锁音频 / 全屏等浏览器限制）
- 窗口系统：拖拽标题栏、右下角缩放、最小化到 Dock、关闭、z 序切换
- 全局菜单栏 + Dock（应用启动、运行指示、点击恢复）
- 快捷键：`Cmd+Tab` 切换 App、`Cmd+Space` 聚焦搜索、`Cmd+Q` 退出
- 纯逻辑层与渲染层分离：`wm_core.js`（状态机） / `wm_render.js`（DOM 渲染） / `main.js`（事件绑定）

## 运行

```bash
# 方式一：直接双击 index.html，或
python3 -m http.server 8000   # 然后访问 http://localhost:8000

# 方式二：跑测试（需要 Node.js）
npm install
node js/wm_core.test.js      # 核心逻辑单测
node e2e.test.js             # jsdom 端到端（加载真实 index.html）
```

## 目录

| 文件 | 说明 |
| --- | --- |
| `index.html` | 页面骨架（桌面、菜单栏、Dock、引导遮罩） |
| `css/wm.css` | 桌面与窗口样式 |
| `js/wm_core.js` | 窗口/应用/焦点状态机（纯逻辑，无 DOM 依赖） |
| `js/wm_render.js` | 把状态渲染为 DOM |
| `js/main.js` | 鼠标 / 键盘事件绑定与启动流程 |
| `js/wm_core.test.js` | 核心逻辑单测 |
| `e2e.test.js` | jsdom 端到端测试 |
| `preview.png` | 桌面预览图 |

## 许可

MIT License，详见 [LICENSE](LICENSE)。
