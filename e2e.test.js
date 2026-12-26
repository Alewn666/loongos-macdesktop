/*
 * e2e.test.js —— 端到端 DOM 测试（jsdom）
 * 加载真实 index.html + 三个 JS，模拟鼠标/键盘交互，断言渲染出的 DOM 与内核状态一致。
 * 运行：node e2e.test.js
 */
'use strict';
var fs = require('fs');
var path = require('path');
var { JSDOM } = require('jsdom');

var pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) { pass++; console.log('  \u2713 ' + name); }
  else { fail++; console.log('  \u2718 FAIL: ' + name); }
}
function sec(t) { console.log('\n== ' + t + ' =='); }

var html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
var dom = new JSDOM(html, {
  runScripts: 'outside-only',
  pretendToBeVisual: true,
  url: 'http://localhost/'
});
var win = dom.window;
var doc = win.document;

// jsdom 没有 window.innerWidth 布局，给个默认值
Object.defineProperty(win, 'innerWidth', { value: 1440, configurable: true });

// 依次注入脚本（模拟 <script> 顺序）
function loadScript(rel) {
  var code = fs.readFileSync(path.join(__dirname, rel), 'utf8');
  win.eval(code);
}
loadScript('js/wm_core.js');
loadScript('js/wm_render.js');
loadScript('js/main.js');

var wm = win.__WM__;
var APP = wm.EVT && win.WMCore.APP;

// 进入桌面
doc.getElementById('boot-btn').dispatchEvent(new win.Event('click', { bubbles: true }));

function menuCenterText() {
  return doc.getElementById('menu-center').textContent;
}
function clickDock(appId) {
  var el = doc.querySelector('#dock [data-app="' + appId + '"].dock-icon');
  ok(!!el, 'Dock 找到图标 ' + appId);
  el.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
}
function key(opts) {
  doc.dispatchEvent(new win.KeyboardEvent('keydown', Object.assign({ bubbles: true }, opts)));
}

/* ------------------------------------------------------------------ */
sec('端到端：交互 → 内核 → 渲染 DOM 一致');
{
  // 初始：Finder 菜单
  ok(menuCenterText().indexOf('Finder') >= 0, '初始菜单栏中间段显示 Finder');
  ok(doc.getElementById('desktop').classList.contains('hidden') === false, '已进入桌面');

  // 点击 Dock Safari → 启动 + 菜单切 Safari
  clickDock('safari');
  ok(menuCenterText().indexOf('Safari') >= 0, '★ 点击 Dock 启动 Safari → 菜单栏 DOM 显示 Safari');
  ok(wm.state.activeAppId === 'safari', '内核 active_app = safari');
  var safWin = doc.querySelector('#windows [data-win]');
  ok(!!safWin, 'Safari 窗口已渲染');

  // 再开备忘录
  clickDock('notes');
  ok(menuCenterText().indexOf('Notes') >= 0, '点击 Dock 备忘录 → 菜单栏显示 Notes');

  // 点击 Safari 窗口 → 菜单切回 Safari
  var safWinEl = doc.querySelector('#windows .window');
  if (safWinEl) safWinEl.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  ok(menuCenterText().indexOf('Safari') >= 0, '★ 点击 Safari 窗口 → 菜单栏刷新为 Safari');

  // 点桌面空白 → Finder
  doc.getElementById('spaces').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  ok(menuCenterText().indexOf('Finder') >= 0, '★ 点击桌面空白 → 菜单栏刷新为 Finder');

  // Cmd+Tab → 焦点切走，菜单随之变化
  var before = menuCenterText();
  key({ key: 'Tab', code: 'Tab', metaKey: true });
  var after = menuCenterText();
  ok(after !== before, '★ Cmd+Tab → 菜单栏 DOM 随之刷新（' + before.trim() + ' → ' + after.trim() + '）');

  // 关闭当前 App 所有窗口 → App 仍运行、菜单不变、Dock 圆点保留
  var active = wm.state.activeAppId;
  var activeApp = wm.state.apps[active];
  activeApp.windows.slice().forEach(function (id) { wm.dispatch('closeWindow', { winId: id }); });
  ok(wm.state.apps[active].running, '关掉全部窗口后 App 仍运行');
  ok(menuCenterText().length > 0, '无窗口时菜单栏仍有 App 菜单');
  var dockItem = doc.querySelector('#dock [data-app="' + active + '"]');
  ok(dockItem && dockItem.classList.contains('running'), 'Dock 运行圆点仍在');

  // Cmd+Q 退出 → 菜单回 Finder
  key({ key: 'q', metaKey: true });
  ok(wm.state.activeAppId === 'finder', 'Cmd+Q 退出后 active_app 回落 Finder');
  ok(menuCenterText().indexOf('Finder') >= 0, '退出后菜单栏回到 Finder');

  // Spotlight：Cmd+Space 唤起 + 输入计算
  key({ key: ' ', code: 'Space', metaKey: true });
  ok(doc.getElementById('spotlight').classList.contains('hidden') === false, 'Cmd+Space 唤起 Spotlight 弹窗');
  var inp = doc.getElementById('sp-input');
  inp.value = '12*13';
  inp.dispatchEvent(new win.Event('input', { bubbles: true }));
  ok(doc.getElementById('sp-results').textContent.indexOf('156') >= 0, 'Spotlight 输入算式显示计算结果 156');
}

/* ------------------------------------------------------------------ */
sec('端到端：三色按钮 DOM 事件');
{
  clickDock('safari');
  var winEl = doc.querySelector('#windows .window');
  ok(!!winEl, 'Safari 窗口存在');
  var wid = winEl.getAttribute('data-win');

  // 黄：最小化
  var minBtn = winEl.querySelector('[data-btn="min"]');
  minBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  ok(wm.state.windows[wid].state === 'minimized', '点黄按钮 → 窗口 minimized');
  var minThumb = doc.querySelector('#dock [data-min="' + wid + '"]');
  ok(!!minThumb, '最小化缩略图出现在 Dock');

  // 点缩略图恢复
  minThumb.querySelector('.dock-icon').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  ok(wm.state.windows[wid].state === 'normal', '点缩略图 → 窗口恢复 normal');

  // 绿：全屏
  var winEl2 = doc.querySelector('#windows .window[data-win="' + wid + '"]');
  winEl2.querySelector('[data-btn="full"]').dispatchEvent(new win.MouseEvent('click', { bubbles: true, altKey: false }));
  ok(wm.state.windows[wid].state === 'fullscreen', '点绿按钮 → 全屏');
  ok(doc.querySelector('#windows .window.fullscreen') !== null, '全屏窗口带 fullscreen 样式类');

  // Option+绿：缩放（先退出全屏再测）
  wm.dispatch('toggleFullscreen', { winId: wid, option: false });
  var winEl3 = doc.querySelector('#windows .window[data-win="' + wid + '"]');
  var b0 = JSON.stringify(wm.state.windows[wid].bounds);
  winEl3.querySelector('[data-btn="full"]').dispatchEvent(new win.MouseEvent('click', { bubbles: true, altKey: true }));
  ok(wm.state.windows[wid].state === 'normal', 'Option+绿 → 不进全屏');
  ok(JSON.stringify(wm.state.windows[wid].bounds) !== b0, 'Option+绿 → 窗口尺寸变化');

  // 红：关闭窗口但 App 存活
  var winEl4 = doc.querySelector('#windows .window[data-win="' + wid + '"]');
  winEl4.querySelector('[data-btn="close"]').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  ok(!wm.state.windows[wid], '点红按钮 → 窗口销毁');
  ok(wm.state.apps['safari'].running, '红按钮后 Safari 仍运行');
}

/* ------------------------------------------------------------------ */
sec('端到端：菜单栏三段结构');
{
  ok(doc.querySelector('#menu-left [data-menu="apple"]') !== null, '左侧苹果菜单固定存在');
  ok(doc.querySelectorAll('#menu-center [data-menu="app"]').length >= 5, '中间 App 菜单含多项（App名+File...Help）');
  ok(doc.querySelector('#menu-right [data-status="clock"]') !== null, '右侧状态栏含时钟');
  ok(doc.querySelector('#menu-right [data-status="spotlight"]') !== null, '右侧状态栏含聚焦入口');

  // 点苹果菜单 → 固定项出现，且不含 App 专属项
  doc.querySelector('#menu-left [data-menu="apple"]').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  var pop = doc.getElementById('menu-popover');
  ok(pop.textContent.indexOf('关于本机') >= 0 && pop.textContent.indexOf('关机') >= 0, '苹果菜单含 关于本机/关机 固定项');
  ok(pop.textContent.indexOf('新建窗口') < 0, '苹果菜单不含 App 专属项（应用无权修改）');

  // Window 菜单列出当前 App 所有窗口
  clickDock('notes');
  wm.dispatch('newWindow', { appId: 'notes' });
  var wmenu = Array.from(doc.querySelectorAll('#menu-center [data-app-menu]')).find(function (el) {
    return el.getAttribute('data-app-menu') === 'Window';
  });
  ok(!!wmenu, '找到 Window 菜单项');
  wmenu.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  var pop2 = doc.getElementById('menu-popover');
  ok(pop2.textContent.indexOf('前置全部窗口') >= 0, 'Window 菜单含 前置全部窗口');
  ok(pop2.textContent.indexOf('最小化') >= 0, 'Window 菜单含 最小化');
}

console.log('\n========================================');
console.log('E2E 结果： ' + pass + ' 通过 / ' + fail + ' 失败');
console.log('========================================');
process.exit(fail === 0 ? 0 : 1);
