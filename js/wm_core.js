/*
 * wm_core.js —— macOS 桌面交互内核（纯逻辑 / 无 DOM / 可 Node 单测）
 * ---------------------------------------------------------------------------
 * 设计要点（严格对齐 macOS 原生行为）：
 *  1) App 进程 与 窗口 完全解耦：
 *       - 一个 AppInstance 拥有 0..N 个 Window；
 *       - 关闭窗口只销毁该窗口视图，App 进程继续后台运行，Dock 圆点保留；
 *       - 只有 quit(exit) 才真正结束 App 进程。
 *  2) 全局焦点是 activeAppId，不是 activeWindow；菜单栏中间段绑定 activeAppId。
 *       - 没有"无 App 焦点"状态：桌面属于 Finder，点桌面即激活 Finder。
 *  3) 事件循环：所有输入 → dispatch(action) → reducer 改状态 → notify 订阅者。
 *       - 订阅者（渲染层）只根据 state 重绘，不反向修改 state。
 *
 * UMD 导出：Node 下 module.exports，浏览器下挂 window.WMCore。
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WMCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* ============================ 常量 ============================ */
  var APP = {
    FINDER: 'finder',
    LAUNCHPAD: 'launchpad',
    SAFARI: 'safari',
    NOTES: 'notes',
    TERMINAL: 'terminal',
    CALCULATOR: 'calculator',
    PHOTOS: 'photos',
    MUSIC: 'music',
    SETTINGS: 'settings',
    MAIL: 'mail'
  };

  // 语义事件类型（渲染层订阅 'change' 即可，其余用于日志/动画钩子）
  var EVT = {
    CHANGE: 'change',
    APP_LAUNCH: 'app:launch',
    APP_QUIT: 'app:quit',
    APP_ACTIVATE: 'app:activate',
    APP_HIDE: 'app:hide',
    WIN_NEW: 'win:new',
    WIN_CLOSE: 'win:close',
    WIN_FOCUS: 'win:focus',
    WIN_MINIMIZE: 'win:minimize',
    WIN_RESTORE: 'win:restore',
    WIN_FULLSCREEN: 'win:fullscreen',
    WIN_ZOOM: 'win:zoom',
    MENU_OPEN: 'menu:open',
    MENU_CLOSE: 'menu:close',
    MENU_CLICK: 'menu:click',
    SPOTLIGHT: 'spotlight',
    LAUNCHPAD: 'launchpad',
    SPACE_SWITCH: 'space:switch',
    SYSTEM_ACTION: 'system:action'
  };

  // 窗口状态机
  var WSTATE = {
    NORMAL: 'normal',       // 普通窗口
    MINIMIZED: 'minimized', // 最小化到 Dock
    FULLSCREEN: 'fullscreen'// 全屏，独占一个 Space
  };

  /* ============================ App 静态定义 ============================ */
  // appMenus：App 专属菜单名列表（Window/Help 固定追加）。
  // 每个 App 的菜单在渲染时动态生成，Window 菜单内容取当前 App 的窗口列表。
  var APP_DEFS = {
    finder: {
      id: APP.FINDER, name: '访达', en: 'Finder', icon: '📁', tint: '#1e9cff',
      persistent: true,                       // 常驻，不可退出（ Dock 左侧固定 ）
      appMenus: ['File', 'Edit', 'View', 'Go', 'Window', 'Help'],
      defaultTitle: '访达'
    },
    launchpad: {
      id: APP.LAUNCHPAD, name: '启动台', en: 'Launchpad', icon: '🚀', tint: '#8e8e93',
      persistent: true, noWindow: true,
      appMenus: ['File', 'Edit', 'View', 'Window', 'Help'], defaultTitle: '启动台'
    },
    safari: {
      id: APP.SAFARI, name: 'Safari 浏览器', en: 'Safari', icon: '🧭', tint: '#1e9cff',
      appMenus: ['File', 'Edit', 'View', 'History', 'Bookmarks', 'Window', 'Help'],
      defaultTitle: 'Safari 浏览器'
    },
    notes: {
      id: APP.NOTES, name: '备忘录', en: 'Notes', icon: '📝', tint: '#ffcc00',
      appMenus: ['File', 'Edit', 'View', 'Format', 'Window', 'Help'],
      defaultTitle: '备忘录'
    },
    terminal: {
      id: APP.TERMINAL, name: '终端', en: 'Terminal', icon: '⌨️', tint: '#2c2c2e',
      appMenus: ['Shell', 'Edit', 'View', 'Window', 'Help'],
      defaultTitle: '终端 — zsh'
    },
    calculator: {
      id: APP.CALCULATOR, name: '计算器', en: 'Calculator', icon: '🧮', tint: '#ff9f0a',
      appMenus: ['File', 'Edit', 'View', 'Window', 'Help'],
      defaultTitle: '计算器'
    },
    photos: {
      id: APP.PHOTOS, name: '照片', en: 'Photos', icon: '🌅', tint: '#ff375f',
      appMenus: ['File', 'Edit', 'View', 'Window', 'Help'],
      defaultTitle: '照片'
    },
    music: {
      id: APP.MUSIC, name: '音乐', en: 'Music', icon: '🎵', tint: '#fa2d48',
      appMenus: ['File', 'Edit', 'View', 'Controls', 'Window', 'Help'],
      defaultTitle: '音乐'
    },
    settings: {
      id: APP.SETTINGS, name: '系统设置', en: 'System Settings', icon: '⚙️', tint: '#8e8e93',
      appMenus: ['File', 'Edit', 'View', 'Window', 'Help'],
      defaultTitle: '系统设置'
    },
    mail: {
      id: APP.MAIL, name: '邮件', en: 'Mail', icon: '📧', tint: '#007aff',
      appMenus: ['File', 'Edit', 'View', 'Go', 'Window', 'Help'],
      defaultTitle: '邮件'
    }
  };

  var APP_ORDER = [
    APP.FINDER, APP.LAUNCHPAD, APP.SAFARI, APP.MAIL, APP.PHOTOS,
    APP.MUSIC, APP.NOTES, APP.CALCULATOR, APP.TERMINAL, APP.SETTINGS
  ];

  /* ============================ 初始状态 ============================ */
  function createInitialState() {
    var apps = {};
    Object.keys(APP_DEFS).forEach(function (id) {
      apps[id] = {
        id: id,
        def: APP_DEFS[id],
        running: false,
        pid: 0,
        hidden: false,
        windows: [],          // Window id 列表（打开顺序）
        launchTs: 0
      };
    });

    var dock = [
      { type: 'app', refId: APP.FINDER, pinned: true, zone: 'left' },
      { type: 'app', refId: APP.LAUNCHPAD, pinned: true, zone: 'left' },
      { type: 'app', refId: APP.SAFARI, pinned: true, zone: 'mid' },
      { type: 'app', refId: APP.MAIL, pinned: true, zone: 'mid' },
      { type: 'app', refId: APP.PHOTOS, pinned: true, zone: 'mid' },
      { type: 'app', refId: APP.MUSIC, pinned: true, zone: 'mid' },
      { type: 'app', refId: APP.NOTES, pinned: true, zone: 'mid' },
      { type: 'app', refId: APP.CALCULATOR, pinned: true, zone: 'mid' },
      { type: 'app', refId: APP.TERMINAL, pinned: true, zone: 'mid' },
      { type: 'app', refId: APP.SETTINGS, pinned: true, zone: 'mid' }
    ];

    var spaces = [
      { id: 'space-desktop', type: 'desktop', appId: null, windows: [] }
    ];

    // Finder 是常驻进程：开机即运行（桌面是它的画布），分配首个 pid
    apps[APP.FINDER].running = true;
    apps[APP.FINDER].pid = 100;
    apps[APP.FINDER].launchTs = 0;

    return {
      apps: apps,
      windows: {},            // winId -> Window
      seq: { pid: 101, win: 1, space: 1 },
      zTop: 0,
      dock: dock,
      spaces: spaces,
      currentSpaceId: 'space-desktop',
      activeAppId: APP.FINDER,// 永远非空：桌面 = Finder
      focusedWindowId: null,  // App 内部焦点窗口（不影响菜单栏绑定）
      mru: [APP.FINDER],      // 最近使用的 App（Cmd+Tab 顺序）
      menu: { open: false, which: null, appId: null }, // which: 'apple'|'app'|'status'
      spotlight: { open: false, query: '' },
      launchpad: { open: false },
      forceQuit: { open: false },
      lastAction: null,       // 最近一次动作（便于 UI 提示 & 单测断言）
      t: 0                    // 逻辑时钟，每次 dispatch +1
    };
  }

  /* ============================ 小工具 ============================ */
  function cloneBounds(b) { return { x: b.x, y: b.y, w: b.w, h: b.h }; }
  function defaultBounds(n) {
    var i = (n || 0) % 6;
    return { x: 90 + i * 34, y: 60 + i * 26, w: 640, h: 430 };
  }

  function appOf(st, winId) {
    var w = st.windows[winId];
    return w ? st.apps[w.appId] : null;
  }

  function spaceOf(st, spaceId) {
    for (var i = 0; i < st.spaces.length; i++) if (st.spaces[i].id === spaceId) return st.spaces[i];
    return null;
  }

  // 把 app 提到 MRU 最前
  function touchMru(st, appId) {
    var i = st.mru.indexOf(appId);
    if (i > 0) st.mru.splice(i, 1);
    if (i !== 0) st.mru.unshift(appId);
  }

  // 可见窗口 = 属于某 app、非隐藏、非最小化
  function visibleWindowsOf(st, appId) {
    var app = st.apps[appId];
    if (!app) return [];
    return app.windows.map(function (id) { return st.windows[id]; })
      .filter(function (w) { return w && w.state === WSTATE.NORMAL && !w.hiddenByApp; });
  }

  // 选 App 内最合适的焦点窗口：优先当前 space 的普通窗口，其次任意普通窗口
  function pickFocused(st, appId) {
    var vis = visibleWindowsOf(st, appId);
    if (!vis.length) return null;
    var here = vis.filter(function (w) { return w.spaceId === st.currentSpaceId; });
    var pool = here.length ? here : vis;
    // 取 z 最高者
    return pool.reduce(function (a, w) { return (!a || w.z > a.z) ? w : a; }, null).id;
  }

  /* ============================ 内核构造器 ============================ */
  function createWindowManager(initial) {
    var st = initial || createInitialState();
    var subs = [];
    var log = [];
    var wm = { state: st, log: log, EVT: EVT, APP: APP, WSTATE: WSTATE, APP_DEFS: APP_DEFS };

    function notify(type, detail) {
      var rec = { type: type, detail: detail || null, t: st.t };
      log.push(rec);
      if (log.length > 500) log.shift();
      var snapshot = { type: type, detail: detail || null };
      subs.forEach(function (fn) { fn(st, snapshot); });
    }

    function dispatch(type, payload) {
      payload = payload || {};
      st.t++;
      st.lastAction = { type: type, payload: payload };
      reduce(type, payload);
      notify(type, payload);
      return st;
    }
    wm.dispatch = dispatch;
    wm.subscribe = function (fn) { subs.push(fn); return function () { subs = subs.filter(function (f) { return f !== fn; }); }; };

    /* -------------------- reducer：所有状态变更集中于此 -------------------- */
    function reduce(type, p) {
      switch (type) {
        case 'launchApp': return doLaunchApp(p.appId, p);
        case 'quitApp': return doQuitApp(p.appId || st.activeAppId, p.force);
        case 'activateApp': return doActivateApp(p.appId);
        case 'hideApp': return doHideApp(p.appId || st.activeAppId);
        case 'newWindow': return doNewWindow(p.appId || st.activeAppId, p);
        case 'focusWindow': return doFocusWindow(p.winId);
        case 'closeWindow': return doCloseWindow(p.winId);
        case 'minimizeWindow': return doMinimizeWindow(p.winId);
        case 'restoreWindow': return doRestoreWindow(p.winId);
        case 'toggleFullscreen': return doToggleFullscreen(p.winId, !!p.option);
        case 'dockClick': return doDockClick(p.appId, p);
        case 'dockClickMinimized': return doRestoreWindow(p.winId);
        case 'dockAdd': return doDockAdd(p.appId);
        case 'dockRemove': return doDockRemove(p.appId);
        case 'cmdTab': return doCmdTab(p.backward);
        case 'clickDesktop': return doActivateApp(APP.FINDER);
        case 'menuOpen': return doMenuOpen(p.which, p);
        case 'menuClose': st.menu.open = false; st.menu.which = null; return;
        case 'menuClick': return doMenuClick(p.action, p);
        case 'spotlightToggle': return doSpotlightToggle(p.open);
        case 'spotlightInput': st.spotlight.query = p.query || ''; return;
        case 'spotlightExec': return doSpotlightExec(p.query);
        case 'launchpadToggle': st.launchpad.open = p.open === undefined ? !st.launchpad.open : !!p.open; return;
        case 'forceQuitToggle': st.forceQuit.open = p.open === undefined ? !st.forceQuit.open : !!p.open; return;
        case 'spaceSwitch': return doSpaceSwitch(p.spaceId);
        case 'systemAction': st.menu.open = false; return; // 关机/睡眠等由 UI 呈现提示
        default: return;
      }
    }

    /* -------------------- App 生命周期 -------------------- */
    function doLaunchApp(appId, p) {
      var app = st.apps[appId];
      if (!app) return;
      if (!app.running) {
        app.running = true;
        app.pid = st.seq.pid++;
        app.hidden = false;
        app.launchTs = st.t;
        touchMru(st, appId);
        notify(EVT.APP_LAUNCH, { appId: appId, pid: app.pid });
      }
      // 应用默认开窗；noWindow 的应用（启动台）不开窗口
      if (!p.noWindow && !app.def.noWindow && app.windows.length === 0 && !p.withoutWindow) {
        doNewWindow(appId, p);
      }
      doActivateApp(appId);
    }

    function doQuitApp(appId, force) {
      var app = st.apps[appId];
      if (!app || !app.running) return;
      if (app.def.persistent && !force) return; // Finder/启动台不可普通退出
      // 结束该 App 的所有窗口（与"关窗不退出"相反：退出会销毁全部窗口）
      app.windows.slice().forEach(function (id) { destroyWindow(id); });
      app.windows = [];
      app.running = false;
      app.pid = 0;
      app.hidden = false;
      st.mru = st.mru.filter(function (x) { return x !== appId; });
      if (st.activeAppId === appId) {
        doActivateApp(APP.FINDER); // 焦点回到 Finder（桌面永远有归属）
      }
      notify(EVT.APP_QUIT, { appId: appId, force: !!force });
    }

    function doActivateApp(appId) {
      var app = st.apps[appId];
      if (!app) return;
      // 激活未运行 App：macOS 中从 Dock/切换器激活会顺带启动
      if (!app.running) {
        app.running = true;
        app.pid = st.seq.pid++;
        app.hidden = false;
        app.launchTs = st.t;
        notify(EVT.APP_LAUNCH, { appId: appId, pid: app.pid });
        if (!app.def.noWindow && app.windows.length === 0) doNewWindow(appId, {});
      }
      app.hidden = false;
      // 若该 App 某窗口处于全屏 Space，激活时切到该 Space
      var fs = app.windows.map(function (id) { return st.windows[id]; })
        .find(function (w) { return w && w.state === WSTATE.FULLSCREEN; });
      if (fs && fs.spaceId !== st.currentSpaceId) doSpaceSwitch(fs.spaceId);

      st.activeAppId = appId;                 // ★ 菜单栏中间段绑定这个值
      st.focusedWindowId = pickFocused(st, appId);
      touchMru(st, appId);
      st.menu.open = false;                   // 切换 App 关闭旧菜单
      notify(EVT.APP_ACTIVATE, { appId: appId });
    }

    function doHideApp(appId) {
      var app = st.apps[appId];
      if (!app || !app.running || app.def.persistent) return;
      app.hidden = true;
      app.windows.forEach(function (id) { if (st.windows[id]) st.windows[id].hiddenByApp = true; });
      if (st.activeAppId === appId) doActivateApp(prevRunningAppExcept(appId));
      notify(EVT.APP_HIDE, { appId: appId });
    }

    function prevRunningAppExcept(exceptId) {
      for (var i = 0; i < st.mru.length; i++) {
        if (st.mru[i] !== exceptId && st.apps[st.mru[i]].running && !st.apps[st.mru[i]].hidden) return st.mru[i];
      }
      return APP.FINDER;
    }

    /* -------------------- 窗口生命周期（与 App 解耦） -------------------- */
    function doNewWindow(appId, p) {
      var app = st.apps[appId];
      if (!app || !app.running) return null;
      var id = 'w' + (st.seq.win++);
      var targetSpace = (p.spaceId && spaceOf(st, p.spaceId)) ? p.spaceId : st.currentSpaceId;
      var win = {
        id: id,
        appId: appId,
        title: p.title || app.def.defaultTitle,
        bounds: cloneBounds(p.bounds || defaultBounds(app.windows.length)),
        restoreBounds: null,
        state: WSTATE.NORMAL,
        spaceId: targetSpace,
        hiddenByApp: false,
        z: ++st.zTop
      };
      st.windows[id] = win;
      app.windows.push(id);
      var sp = spaceOf(st, targetSpace); if (sp) sp.windows.push(id);
      st.focusedWindowId = id;
      st.activeAppId = appId;
      touchMru(st, appId);
      notify(EVT.WIN_NEW, { winId: id, appId: appId });
      return id;
    }

    // 只销毁窗口视图，不触碰 App.running
    function destroyWindow(id) {
      var w = st.windows[id];
      if (!w) return;
      var app = st.apps[w.appId];
      if (app) app.windows = app.windows.filter(function (x) { return x !== id; });
      var sp = spaceOf(st, w.spaceId);
      if (sp) sp.windows = sp.windows.filter(function (x) { return x !== id; });
      delete st.windows[id];
    }

    function doCloseWindow(id) {
      var w = st.windows[id];
      if (!w) return;
      var appId = w.appId;
      destroyWindow(id);
      if (st.focusedWindowId === id) st.focusedWindowId = pickFocused(st, appId);
      // ★ 关键：activeAppId 不变 —— 关掉最后一个窗口，App 仍在后台、菜单栏仍是它
      notify(EVT.WIN_CLOSE, { winId: id, appId: appId });
    }

    function doFocusWindow(id) {
      var w = st.windows[id];
      if (!w) return;
      doActivateApp(w.appId);      // 点窗口 → 激活其 App → 菜单栏刷新
      if (w.state === WSTATE.MINIMIZED) doRestoreWindow(id);
      if (w.spaceId !== st.currentSpaceId) doSpaceSwitch(w.spaceId);
      w.z = ++st.zTop;
      st.focusedWindowId = id;
      st.menu.open = false;
      notify(EVT.WIN_FOCUS, { winId: id, appId: w.appId });
    }

    function doMinimizeWindow(id) {
      var w = st.windows[id];
      if (!w || w.state === WSTATE.MINIMIZED) return;
      var appId = w.appId;
      // 全屏窗口先退出全屏再最小化
      if (w.state === WSTATE.FULLSCREEN) exitFullscreen(w);
      w.state = WSTATE.MINIMIZED;
      if (st.focusedWindowId === id) st.focusedWindowId = pickFocused(st, appId);
      notify(EVT.WIN_MINIMIZE, { winId: id, appId: appId });
    }

    function doRestoreWindow(id) {
      var w = st.windows[id];
      if (!w) return;
      w.state = WSTATE.NORMAL;
      w.hiddenByApp = false;
      st.apps[w.appId].hidden = false;
      if (w.spaceId !== st.currentSpaceId) doSpaceSwitch(w.spaceId);
      w.z = ++st.zTop;
      doActivateApp(w.appId);
      st.focusedWindowId = id;
      notify(EVT.WIN_RESTORE, { winId: id, appId: w.appId });
    }

    function doToggleFullscreen(id, option) {
      var w = st.windows[id];
      if (!w) return;
      if (option) {
        // Option + 绿：普通适配放大（zoom），不创建 Space
        if (w.restoreBounds) { w.bounds = w.restoreBounds; w.restoreBounds = null; }
        else { w.restoreBounds = cloneBounds(w.bounds); w.bounds = { x: 0, y: 24, w: 1440, h: 900 }; }
        notify(EVT.WIN_ZOOM, { winId: id, appId: w.appId });
        return;
      }
      if (w.state === WSTATE.FULLSCREEN) exitFullscreen(w);
      else enterFullscreen(w);
      notify(EVT.WIN_FULLSCREEN, { winId: id, appId: w.appId, state: w.state });
    }

    function enterFullscreen(w) {
      var spId = 'space-fs-' + (st.seq.space++);
      st.spaces.push({ id: spId, type: 'fullscreen', appId: w.appId, windows: [w.id] });
      var oldSp = spaceOf(st, w.spaceId);
      if (oldSp) oldSp.windows = oldSp.windows.filter(function (x) { return x !== w.id; });
      w.restoreBounds = cloneBounds(w.bounds);
      w.state = WSTATE.FULLSCREEN;
      w.spaceId = spId;
      st.currentSpaceId = spId;             // 全屏 App 独占并切入该 Space
      st.activeAppId = w.appId;
      st.focusedWindowId = w.id;
    }

    function exitFullscreen(w) {
      var sp = spaceOf(st, w.spaceId);
      if (sp && sp.type === 'fullscreen') {
        st.spaces = st.spaces.filter(function (s) { return s.id !== sp.id; });
      }
      var desk = spaceOf(st, 'space-desktop');
      w.spaceId = 'space-desktop';
      if (desk) desk.windows.push(w.id);
      w.state = WSTATE.NORMAL;
      if (w.restoreBounds) { w.bounds = w.restoreBounds; w.restoreBounds = null; }
      if (st.currentSpaceId === sp.id) st.currentSpaceId = 'space-desktop';
    }

    /* -------------------- Dock -------------------- */
    function doDockClick(appId) {
      var app = st.apps[appId];
      if (!app) return;
      if (!app.running) {
        doLaunchApp(appId, {});              // ① 未运行 → 启动 + 前置窗口
        return;
      }
      // ② 已运行（带圆点）→ 不新建进程
      if (app.hidden) {
        app.hidden = false;
        app.windows.forEach(function (id) { if (st.windows[id]) st.windows[id].hiddenByApp = false; });
      }
      var vis = visibleWindowsOf(st, appId);
      if (app.windows.length && vis.length === 0) {
        // 全部最小化 → 恢复
        app.windows.slice().forEach(function (id) {
          if (st.windows[id] && st.windows[id].state === WSTATE.MINIMIZED) doRestoreWindow(id);
        });
      }
      doActivateApp(appId);                   // 把该 App 全部窗口组切到前台
      // 前置全部窗口（保持相对 z）
      vis = visibleWindowsOf(st, appId);
      vis.forEach(function (w) { w.z = ++st.zTop; });
      if (vis.length) st.focusedWindowId = pickFocused(st, appId);
    }

    function doDockAdd(appId) {
      if (st.dock.some(function (d) { return d.type === 'app' && d.refId === appId; })) return;
      st.dock.push({ type: 'app', refId: appId, pinned: true, zone: 'mid' });
    }
    function doDockRemove(appId) {
      // 常驻项（左侧）不可移除
      st.dock = st.dock.filter(function (d) {
        return !(d.type === 'app' && d.refId === appId && d.zone !== 'left');
      });
    }

    /* -------------------- 焦点切换 -------------------- */
    function doCmdTab(backward) {
      var order = st.mru.filter(function (id) {
        var a = st.apps[id]; return a && a.running && !a.hidden;
      });
      if (!order.length) return;
      if (order.length === 1) { doActivateApp(order[0]); return; }
      var i = order.indexOf(st.activeAppId);
      if (i < 0) i = 0;
      var next = backward ? order[(i - 1 + order.length) % order.length]
                          : order[(i + 1) % order.length];
      doActivateApp(next);
    }

    /* -------------------- 菜单 -------------------- */
    function doMenuOpen(which, p) {
      // 兼容两种调用：doMenuOpen('apple') 或 doMenuOpen('app', {appId, currentMenu})
      if (typeof p === 'string') p = { currentMenu: p };
      p = p || {};
      st.menu.open = true;
      st.menu.which = which;                  // 'apple' | 'app' | 'status'
      st.menu.appId = (which === 'app') ? (p.appId || st.activeAppId) : null;
      st.menu.currentMenu = p.currentMenu || null; // 当前展开的子菜单名（用于高亮+内容）
    }

    function doMenuClick(action, p) {
      st.menu.open = false;
      switch (action) {
        case 'about': notify(EVT.SYSTEM_ACTION, { action: 'about' }); break;
        case 'settings': doLaunchApp(APP.SETTINGS, {}); break;
        case 'recent': notify(EVT.SYSTEM_ACTION, { action: 'recent' }); break;
        case 'forceQuit': st.forceQuit.open = true; break;
        case 'sleep': case 'restart': case 'shutdown': case 'lock':
          notify(EVT.SYSTEM_ACTION, { action: action }); break;
        case 'newWindow': doNewWindow(st.activeAppId, {}); break;
        case 'closeWindow': if (st.focusedWindowId) doCloseWindow(st.focusedWindowId); break;
        case 'minimize': if (st.focusedWindowId) doMinimizeWindow(st.focusedWindowId); break;
        case 'fullscreen': if (st.focusedWindowId) doToggleFullscreen(st.focusedWindowId, false); break;
        case 'hide': doHideApp(st.activeAppId); break;
        case 'quit': doQuitApp(st.activeAppId, false); break;
        case 'frontAll': {
          var vis = visibleWindowsOf(st, st.activeAppId);
          vis.forEach(function (w) { w.z = ++st.zTop; });
          if (vis.length) st.focusedWindowId = pickFocused(st, st.activeAppId);
          break;
        }
        case 'focusWindow': if (p && p.winId) doFocusWindow(p.winId); break;
        case 'spotlight': doSpotlightToggle(true); break;
        case 'launchpad': st.launchpad.open = true; break;
        case 'generic': notify(EVT.MENU_CLICK, p); break;
        default: notify(EVT.MENU_CLICK, p);
      }
    }

    /* -------------------- Spotlight -------------------- */
    function doSpotlightToggle(open) {
      st.spotlight.open = open === undefined ? !st.spotlight.open : !!open;
      if (!st.spotlight.open) st.spotlight.query = '';
      st.menu.open = false;
      notify(EVT.SPOTLIGHT, { open: st.spotlight.open });
    }

    // 返回搜索结果（纯函数，供渲染层调用）
    function spotlightSearch(query) {
      var q = (query || '').trim();
      var res = { apps: [], files: [], calc: null };
      if (!q) return res;
      var ql = q.toLowerCase();
      Object.keys(APP_DEFS).forEach(function (id) {
        var d = APP_DEFS[id];
        if (d.name.toLowerCase().indexOf(ql) >= 0 || d.en.toLowerCase().indexOf(ql) >= 0 || id.indexOf(ql) >= 0)
          res.apps.push({ id: id, name: d.name, icon: d.icon });
      });
      // 演示用虚拟文件集
      var files = [
        { name: '项目计划书.pdf', path: '~/Documents/项目计划书.pdf' },
        { name: '会议纪要.md', path: '~/Documents/会议纪要.md' },
        { name: '壁纸.jpg', path: '~/Pictures/壁纸.jpg' },
        { name: 'README.txt', path: '~/Desktop/README.txt' },
        { name: '预算表.numbers', path: '~/Documents/预算表.numbers' }
      ];
      files.forEach(function (f) {
        if (f.name.toLowerCase().indexOf(ql) >= 0 || f.path.toLowerCase().indexOf(ql) >= 0) res.files.push(f);
      });
      // 简单四则计算：仅允许数字与运算符
      if (/^[\d\s+\-*/().]+$/.test(q) && /[+\-*/]/.test(q)) {
        try {
          var v = Function('"use strict";return (' + q + ')')();
          if (typeof v === 'number' && isFinite(v)) res.calc = { expr: q, value: v };
        } catch (e) { /* 忽略非法表达式 */ }
      }
      return res;
    }
    wm.spotlightSearch = spotlightSearch;

    function doSpotlightExec(query) {
      var r = spotlightSearch(query);
      if (r.apps.length) doLaunchApp(r.apps[0].id, {});
      else if (r.calc) notify(EVT.SYSTEM_ACTION, { action: 'calc', value: r.calc.value });
      st.spotlight.open = false;
      st.spotlight.query = '';
    }

    /* -------------------- Space -------------------- */
    function doSpaceSwitch(spaceId) {
      if (!spaceOf(st, spaceId)) return;
      st.currentSpaceId = spaceId;
      var sp = spaceOf(st, spaceId);
      // 切到某 Space 时，激活该 Space 中窗口所属的 App
      if (sp.type === 'fullscreen' && sp.appId) doActivateApp(sp.appId);
      else if (sp.windows.length) doActivateApp(st.windows[sp.windows[sp.windows.length - 1]].appId);
      else doActivateApp(APP.FINDER); // 空桌面 → Finder
      notify(EVT.SPACE_SWITCH, { spaceId: spaceId });
    }

    /* -------------------- 派生查询（供渲染层） -------------------- */
    // 中间菜单栏数据：跟随 activeAppId；同一 App 多窗口只一套
    wm.menuBarForActiveApp = function () {
      var app = st.apps[st.activeAppId];
      if (!app) return null;
      return {
        appId: app.id,
        appName: app.def.en.charAt(0).toUpperCase() + app.def.en.slice(1),
        appNameCn: app.def.name,
        icon: app.def.icon,
        menus: app.def.appMenus.slice()   // 含 Window / Help
      };
    };

    // Window 菜单内容：当前 App 的所有窗口 + 固定项
    wm.windowMenuForActiveApp = function () {
      var app = st.apps[st.activeAppId];
      if (!app) return { windows: [], fixed: [] };
      var wins = app.windows.map(function (id) { return st.windows[id]; }).filter(Boolean)
        .map(function (w) {
          return { winId: w.id, title: w.title, focused: w.id === st.focusedWindowId,
                   minimized: w.state === WSTATE.MINIMIZED, spaceId: w.spaceId };
        });
      return {
        windows: wins,
        fixed: [
          { label: '最小化', action: 'minimize' },
          { label: '前置全部窗口', action: 'frontAll' },
          { label: '全屏', action: 'fullscreen' }
        ]
      };
    };

    // Dock 渲染数据：运行圆点 = app.running
    wm.dockItems = function () {
      var out = { left: [], mid: [], min: [], right: [] };
      st.dock.forEach(function (d) {
        if (d.type !== 'app') {
          out.right.push(d); return;
        }
        var app = st.apps[d.refId];
        var item = {
          type: 'app', appId: d.refId, icon: app.def.icon, name: app.def.name,
          running: app.running, active: d.refId === st.activeAppId,
          hidden: app.hidden, pinned: d.pinned, hasWindows: app.windows.length > 0
        };
        out[d.zone === 'left' ? 'left' : 'mid'].push(item);
      });
      // 最小化窗口缩略图 → Dock 右侧（废纸篓之前）
      Object.keys(st.windows).forEach(function (id) {
        var w = st.windows[id];
        if (w.state === WSTATE.MINIMIZED) {
          out.min.push({ type: 'min', winId: id, appId: w.appId,
                         icon: st.apps[w.appId].def.icon, title: w.title });
        }
      });
      out.right.push({ type: 'trash', icon: '🗑️', name: '废纸篓' });
      return out;
    };

    // 常驻状态栏 App 数（用于托盘角标等）
    wm.runningApps = function () {
      return st.mru.filter(function (id) { return st.apps[id] && st.apps[id].running; });
    };

    // 强制退出列表
    wm.forceQuitList = function () {
      return Object.keys(st.apps).filter(function (id) {
        return st.apps[id].running && !st.apps[id].def.persistent;
      }).map(function (id) { return { appId: id, name: st.apps[id].def.name, icon: st.apps[id].def.icon }; });
    };

    return wm;
  }

  return {
    createWindowManager: createWindowManager,
    createInitialState: createInitialState,
    APP: APP, EVT: EVT, WSTATE: WSTATE, APP_DEFS: APP_DEFS, APP_ORDER: APP_ORDER
  };
});
