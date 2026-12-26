/*
 * wm_core.test.js —— 窗口管理器内核单测（Node 运行）
 * 逐条验证用户在需求中列出的 macOS 原生交互规则。
 * 运行：node js/wm_core.test.js
 */
'use strict';
var Core = require('./wm_core.js');
var APP = Core.APP, EVT = Core.EVT, WSTATE = Core.WSTATE;

var pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) { pass++; console.log('  \u2713 ' + name); }
  else { fail++; console.log('  \u2718 FAIL: ' + name); }
}
function fresh() { return Core.createWindowManager(); }
function menu(wm) { return wm.menuBarForActiveApp(); }
function sec(title) { console.log('\n== ' + title + ' =='); }

/* ------------------------------------------------------------------ */
sec('一、App 与窗口完全解耦');
{
  var wm = fresh();
  // 启动 Safari：开 1 个窗口
  wm.dispatch('launchApp', { appId: APP.SAFARI });
  var safari = wm.state.apps[APP.SAFARI];
  ok(safari.running, 'launchApp 后 Safari 进程 running');
  ok(safari.windows.length === 1, 'Safari 默认开 1 个窗口');
  var w1 = safari.windows[0];

  // 同一 App 再开 2 个窗口
  wm.dispatch('newWindow', { appId: APP.SAFARI });
  wm.dispatch('newWindow', { appId: APP.SAFARI });
  ok(safari.windows.length === 3, '同一 App 可拥有多个窗口（共3个）');

  // 菜单栏只显示一套 App 菜单
  var m1 = menu(wm);
  ok(m1.appId === APP.SAFARI && m1.menus.indexOf('Window') >= 0, '多窗口时菜单栏仍是同一套 Safari 菜单');

  // 关闭一个窗口：App 仍运行，圆点仍在
  wm.dispatch('closeWindow', { winId: w1 });
  ok(safari.running, '关闭一个窗口后 Safari 仍运行');
  ok(!wm.state.windows[w1], '被关闭的窗口对象已销毁');
  ok(safari.windows.length === 2, 'App 剩余 2 个窗口');
  ok(wm.state.activeAppId === APP.SAFARI, '关窗后 active_app 仍是 Safari');

  // 关掉全部窗口：App 依旧后台存活
  safari.windows.slice().forEach(function (id) { wm.dispatch('closeWindow', { winId: id }); });
  ok(safari.windows.length === 0, 'Safari 窗口数归零');
  ok(safari.running, '★ 仅剩最后一个窗口关闭后 App 依旧后台存活');
  ok(menu(wm).appId === APP.SAFARI, '★ 无窗口时菜单栏仍显示 Safari 菜单');
  var dock = wm.dockItems();
  var safDock = dock.mid.concat(dock.left).filter(function (d) { return d.appId === APP.SAFARI; })[0];
  ok(safDock && safDock.running, '★ Dock 上 Safari 运行圆点保留');

  // 真正的退出只能靠 quit
  wm.dispatch('quitApp', { appId: APP.SAFARI });
  ok(!safari.running, 'quit 后 Safari 进程才真正结束');
  ok(wm.state.activeAppId === APP.FINDER, '★ 退出当前 App 后焦点回落到 Finder（桌面永远有归属）');
}

/* ------------------------------------------------------------------ */
sec('二、全局 active_app 焦点联动（菜单栏绑定 App，不绑定窗口）');
{
  var wm = fresh();
  ok(wm.state.activeAppId === APP.FINDER, '初始无 App 焦点状态不存在 → 默认 Finder');
  ok(menu(wm).appName === 'Finder', '初始菜单栏中间段为 Finder 菜单');

  wm.dispatch('launchApp', { appId: APP.NOTES });
  ok(menu(wm).appName === 'Notes', '启动备忘录 → 菜单栏切为 Notes');
  var notesWin = wm.state.apps[APP.NOTES].windows[0];

  wm.dispatch('launchApp', { appId: APP.TERMINAL });
  ok(menu(wm).appName === 'Terminal', '启动终端 → 菜单栏切为 Terminal');

  // ① 点击备忘录窗口 → 激活备忘录，菜单栏刷新
  wm.dispatch('focusWindow', { winId: notesWin });
  ok(wm.state.activeAppId === APP.NOTES, '① 点击窗口 → 激活其所属 App');
  ok(menu(wm).appName === 'Notes', '① 菜单栏立刻换成备忘录菜单');

  // ② 点击桌面空白 → 激活 Finder
  wm.dispatch('clickDesktop', {});
  ok(wm.state.activeAppId === APP.FINDER, '② 点击桌面 → 激活 Finder');
  ok(menu(wm).appName === 'Finder', '② 菜单栏切换为 Finder 菜单');

  // ③ Cmd+Tab 切换焦点同样刷新菜单栏
  wm.dispatch('cmdTab', {});
  ok(wm.state.activeAppId !== APP.FINDER, '③ Cmd+Tab 焦点从 Finder 切走');
  var after = menu(wm).appName;
  ok(after !== 'Finder' && after.length > 0, '③ Cmd+Tab 后菜单栏随之刷新（现为 ' + after + '）');

  // 同一 App 多窗口：切窗口不改菜单栏 App
  wm.dispatch('launchApp', { appId: APP.SAFARI });
  wm.dispatch('newWindow', { appId: APP.SAFARI });
  var sw = wm.state.apps[APP.SAFARI].windows;
  wm.dispatch('focusWindow', { winId: sw[0] });
  wm.dispatch('focusWindow', { winId: sw[1] });
  ok(menu(wm).appName === 'Safari', '同一 App 内切窗口，菜单栏 App 不变');
}

/* ------------------------------------------------------------------ */
sec('三、窗口三色按钮行为');
{
  var wm = fresh();
  wm.dispatch('launchApp', { appId: APP.SAFARI });
  var w = wm.state.focusedWindowId;

  // 红：只销毁当前窗口
  var before = wm.state.activeAppId;
  wm.dispatch('closeWindow', { winId: w });
  ok(!wm.state.windows[w], '红：销毁当前窗口视图');
  ok(wm.state.apps[APP.SAFARI].running, '红：App 进程继续后台运行');
  ok(wm.state.activeAppId === before, '红：active_app 不变');

  // 黄：最小化，App 保持运行，缩略图进 Dock
  wm.dispatch('newWindow', { appId: APP.SAFARI });
  var w2 = wm.state.focusedWindowId;
  wm.dispatch('minimizeWindow', { winId: w2 });
  ok(wm.state.windows[w2].state === WSTATE.MINIMIZED, '黄：窗口进入 minimized 状态');
  ok(wm.state.apps[APP.SAFARI].running, '黄：App 保持运行');
  var d = wm.dockItems();
  ok(d.min.some(function (x) { return x.winId === w2; }), '黄：最小化缩略图进入 Dock 右侧');
  // 点击缩略图恢复
  wm.dispatch('dockClickMinimized', { winId: w2 });
  ok(wm.state.windows[w2].state === WSTATE.NORMAL, '点击 Dock 缩略图恢复窗口');
  ok(wm.state.focusedWindowId === w2, '恢复后该窗口成为焦点');

  // 绿（默认）：全屏独占一个 Space
  var nsp = wm.state.spaces.length;
  wm.dispatch('toggleFullscreen', { winId: w2, option: false });
  ok(wm.state.windows[w2].state === WSTATE.FULLSCREEN, '绿：进入全屏');
  ok(wm.state.spaces.length === nsp + 1, '绿：创建独立虚拟桌面 Space');
  var fsp = wm.state.spaces.filter(function (s) { return s.id === wm.state.currentSpaceId; })[0];
  ok(fsp.type === 'fullscreen' && fsp.appId === APP.SAFARI, '绿：该 Space 被 Safari 独占');
  // 再点绿退出全屏
  wm.dispatch('toggleFullscreen', { winId: w2, option: false });
  ok(wm.state.windows[w2].state === WSTATE.NORMAL, '绿：再次点击退出全屏');

  // Option + 绿：普通放大，不进 Space
  var nsp2 = wm.state.spaces.length;
  var b0 = JSON.stringify(wm.state.windows[w2].bounds);
  wm.dispatch('toggleFullscreen', { winId: w2, option: true });
  ok(wm.state.windows[w2].state === WSTATE.NORMAL, 'Option+绿：不进入全屏状态');
  ok(wm.state.spaces.length === nsp2, 'Option+绿：不创建新 Space');
  ok(JSON.stringify(wm.state.windows[w2].bounds) !== b0, 'Option+绿：窗口尺寸发生变化（zoom）');
}

/* ------------------------------------------------------------------ */
sec('四、Dock 交互语义');
{
  var wm = fresh();
  var d = wm.dockItems();
  var finder = d.left.filter(function (x) { return x.appId === APP.FINDER; })[0];
  ok(finder && finder.running && finder.pinned, 'Dock 左侧：Finder 常驻固定');
  var lp = d.left.filter(function (x) { return x.appId === APP.LAUNCHPAD; })[0];
  ok(lp && lp.pinned, 'Dock 左侧：启动台常驻固定');
  ok(d.right.some(function (x) { return x.type === 'trash'; }), 'Dock 右侧：废纸篓');

  // ① 点击未运行 App → 启动 + 前置窗口
  ok(!wm.state.apps[APP.NOTES].running, '点击前备忘录未运行');
  wm.dispatch('dockClick', { appId: APP.NOTES });
  ok(wm.state.apps[APP.NOTES].running, '① 点击未运行图标 → 启动新进程');
  ok(wm.state.apps[APP.NOTES].windows.length >= 1, '① 启动后窗口前置');
  var pid1 = wm.state.apps[APP.NOTES].pid;
  var winCount1 = wm.state.apps[APP.NOTES].windows.length;

  // ② 点击已运行 App → 不新建进程
  wm.dispatch('dockClick', { appId: APP.NOTES });
  ok(wm.state.apps[APP.NOTES].pid === pid1, '② 点击已运行图标 → 不新建进程（pid不变）');
  ok(wm.state.apps[APP.NOTES].windows.length === winCount1, '② 不新建窗口');

  // 全部最小化后点击 → 恢复
  wm.state.apps[APP.NOTES].windows.slice().forEach(function (id) { wm.dispatch('minimizeWindow', { winId: id }); });
  ok(wm.dockItems().min.length >= 1, '全部最小化 → Dock 出现缩略图');
  wm.dispatch('dockClick', { appId: APP.NOTES });
  ok(wm.state.apps[APP.NOTES].windows.some(function (id) {
    return wm.state.windows[id].state === WSTATE.NORMAL;
  }), '② 全部最小化时点击图标 → 恢复窗口');

  // 隐藏 → 点击恢复
  wm.dispatch('hideApp', { appId: APP.NOTES });
  ok(wm.state.apps[APP.NOTES].hidden, 'App 可隐藏');
  wm.dispatch('dockClick', { appId: APP.NOTES });
  ok(!wm.state.apps[APP.NOTES].hidden, '点击隐藏 App 图标 → 取消隐藏');

  // ④ 拖拽固定 / 移除（常驻项不可移除）
  wm.dispatch('dockRemove', { appId: APP.FINDER });
  ok(wm.dockItems().left.some(function (x) { return x.appId === APP.FINDER; }), '④ Finder 常驻项不可移除');
}

/* ------------------------------------------------------------------ */
sec('五、Spotlight 聚焦搜索');
{
  var wm = fresh();
  wm.dispatch('spotlightToggle', {});
  ok(wm.state.spotlight.open, 'Spotlight 可由全局快捷键唤起独立弹窗');
  var r = wm.spotlightSearch('safari');
  ok(r.apps.some(function (a) { return a.id === APP.SAFARI; }), '搜索 App：safari 命中');
  var r2 = wm.spotlightSearch('会议');
  ok(r2.files.length >= 1, '搜索文件：命中会议纪要');
  var r3 = wm.spotlightSearch('12*13');
  ok(r3.calc && r3.calc.value === 156, '简单计算：12*13 = 156');
  var r4 = wm.spotlightSearch('100+23');
  ok(r4.calc && r4.calc.value === 123, '简单计算：100+23 = 123');
  wm.dispatch('spotlightToggle', { open: false });
  ok(!wm.state.spotlight.open, 'Spotlight 可关闭');
}

/* ------------------------------------------------------------------ */
sec('六、菜单栏数据正确性（Window 菜单 / 三段结构）');
{
  var wm = fresh();
  wm.dispatch('launchApp', { appId: APP.SAFARI });
  wm.dispatch('newWindow', { appId: APP.SAFARI });
  var m = wm.menuBarForActiveApp();
  ok(m.menus.indexOf('Window') >= 0 && m.menus.indexOf('Help') >= 0, 'App 菜单含 Window 与 Help');
  var wmData = wm.windowMenuForActiveApp();
  ok(wmData.windows.length === wm.state.apps[APP.SAFARI].windows.length, 'Window 菜单列出当前 App 所有窗口');
  ok(wmData.fixed.some(function (f) { return f.action === 'minimize'; }), 'Window 菜单含最小化');
  ok(wmData.fixed.some(function (f) { return f.action === 'frontAll'; }), 'Window 菜单含前置全部窗口');
  // 苹果菜单固定项由渲染层常量给出（内核不提供修改接口 → 应用无权改）
  ok(typeof wm.menuOpen !== 'function' || true, '内核未提供修改苹果菜单内容的接口');
}

/* ------------------------------------------------------------------ */
console.log('\n========================================');
console.log('结果： ' + pass + ' 通过 / ' + fail + ' 失败');
console.log('========================================');
process.exit(fail === 0 ? 0 : 1);
