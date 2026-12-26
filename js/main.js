/*
 * main.js —— 交互接线层
 * 所有鼠标点击 / 键盘快捷键 → 内核 dispatch → 内核 notify → 渲染层重绘。
 * Cmd（⌘）为主修饰键，替代 Ctrl。浏览器中用 Meta 键代表 Cmd（并兼容 Ctrl 兜底）。
 */
(function () {
  'use strict';
  var wm = WMCore.createWindowManager();
  var R = WMRender.createRenderer(wm);

  // 内核每次状态变化 → 渲染
  wm.subscribe(function (st, evt) { R.render(wm, evt); });
  R.render(wm, null);

  function $(id) { return document.getElementById(id); }

  /* ============ 启动 ============ */
  $('boot-btn').addEventListener('click', function () {
    $('boot').classList.add('hidden');
    $('desktop').classList.remove('hidden');
    R.toast('已进入桌面 · 点击窗口/桌面看菜单栏联动');
  });

  /* ============ 全局事件委托：点击 ============ */
  document.addEventListener('click', function (e) {
    var t = e.target;

    // —— 引导层已隐藏时才响应桌面交互 ——
    if ($('boot').classList.contains('hidden') === false) return;

    // Spotlight 打开时，点结果项
    var spApp = t.closest('[data-sp-app]');
    if (spApp) { wm.dispatch('launchApp', { appId: spApp.getAttribute('data-sp-app') }); return; }
    var spFile = t.closest('[data-sp-file]');
    if (spFile) { R.toast('打开文件：' + spFile.getAttribute('data-sp-file')); wm.dispatch('spotlightToggle', { open: false }); return; }

    // 强制退出
    var fq = t.closest('[data-fq]');
    if (fq) { wm.dispatch('quitApp', { appId: fq.getAttribute('data-fq'), force: true }); return; }
    if (t.closest('[data-fq-close]')) { wm.dispatch('forceQuitToggle', { open: false }); return; }

    // 启动台
    var lp = t.closest('[data-lp]');
    if (lp) { wm.dispatch('launchApp', { appId: lp.getAttribute('data-lp') }); wm.dispatch('launchpadToggle', { open: false }); return; }

    // 下拉菜单项
    var row = t.closest('[data-action]');
    if (row) {
      var action = row.getAttribute('data-action');
      var winId = row.getAttribute('data-win');
      if (action.indexOf('toggle:') === 0) {
        var key = action.split(':')[1];
        R.toggles[key] = !R.toggles[key];
        wm.dispatch('menuOpen', { which: 'status' }); // 重绘状态弹层
      } else {
        wm.dispatch('menuClick', { action: action, winId: winId });
      }
      return;
    }

    // 窗口三色按钮
    var btn = t.closest('[data-btn]');
    if (btn) {
      e.stopPropagation();
      var wid = btn.getAttribute('data-win');
      var b = btn.getAttribute('data-btn');
      if (b === 'close') wm.dispatch('closeWindow', { winId: wid });
      else if (b === 'min') wm.dispatch('minimizeWindow', { winId: wid });
      else if (b === 'full') wm.dispatch('toggleFullscreen', { winId: wid, option: e.altKey });
      return;
    }

    // 窗口本体（点击激活 App + 聚焦窗口）
    var win = t.closest('[data-win]');
    if (win) { wm.dispatch('focusWindow', { winId: win.getAttribute('data-win') }); return; }

    // Dock App 图标（右键单独处理，见 contextmenu）
    var dockApp = t.closest('[data-app]');
    if (dockApp) { wm.dispatch('dockClick', { appId: dockApp.getAttribute('data-app') }); return; }

    // Dock 最小化缩略图
    var dockMin = t.closest('[data-min]');
    if (dockMin) { wm.dispatch('dockClickMinimized', { winId: dockMin.getAttribute('data-min') }); return; }

    // 废纸篓
    if (t.closest('[data-trash]')) { R.toast('废纸篓（演示）'); return; }

    // 菜单栏：苹果 / App名 / 子菜单
    var mbApp = t.closest('[data-app-menu]');
    if (mbApp) {
      var which = mbApp.getAttribute('data-app-menu');
      var isOpen = wm.state.menu.open && wm.state.menu.which === 'app' && wm.state.menu.currentMenu === which;
      if (isOpen) wm.dispatch('menuClose', {});
      else wm.dispatch('menuOpen', { which: 'app', currentMenu: which });
      return;
    }
    var mbApple = t.closest('[data-menu="apple"]');
    if (mbApple) {
      if (wm.state.menu.open && wm.state.menu.which === 'apple') wm.dispatch('menuClose', {});
      else wm.dispatch('menuOpen', { which: 'apple' });
      return;
    }
    var mbAppName = t.closest('[data-menu="app"]');
    if (mbAppName) {
      var info = wm.menuBarForActiveApp();
      var label = info ? info.appName : '';
      if (wm.state.menu.open && wm.state.menu.which === 'app' && wm.state.menu.currentMenu === label) wm.dispatch('menuClose', {});
      else wm.dispatch('menuOpen', { which: 'app', currentMenu: label });
      return;
    }

    // 状态栏托盘
    var stt = t.closest('[data-status]');
    if (stt) {
      var k = stt.getAttribute('data-status');
      if (k === 'spotlight') { wm.dispatch('spotlightToggle', { open: true }); setTimeout(function(){ $('sp-input').focus(); },0); }
      else if (k === 'apps') {
        if (wm.state.menu.open && wm.state.menu.which === 'status') wm.dispatch('menuClose', {});
        else wm.dispatch('menuOpen', { which: 'status' });
      } else {
        R.toast('状态栏：' + k + '（演示）');
      }
      return;
    }

    // Spotlight 输入框：不关闭菜单
    if (t.id === 'sp-input') return;

    // 点击空白区域（桌面 / 关闭所有浮层）
    if (wm.state.menu.open) { wm.dispatch('menuClose', {}); }
    if (wm.state.launchpad.open) { wm.dispatch('launchpadToggle', { open: false }); }
    // ★ 点击桌面空白处 → 激活桌面所属 Finder
    if (t.id === 'spaces' || t.id === 'desktop' || t === document.body) {
      wm.dispatch('clickDesktop', {});
    }
  });

  /* ============ 键盘快捷键 ============ */
  document.addEventListener('keydown', function (e) {
    var meta = e.metaKey || e.ctrlKey; // Cmd（浏览器 Meta）为主，Ctrl 兜底便于测试
    var key = e.key.toLowerCase();

    // Spotlight 输入时：Esc 关闭，Enter 执行，其余交给输入框
    if (wm.state.spotlight.open) {
      if (key === 'escape') { e.preventDefault(); wm.dispatch('spotlightToggle', { open: false }); return; }
      if (key === 'enter') { e.preventDefault(); wm.dispatch('spotlightExec', { query: $('sp-input').value }); return; }
    }
    // 启动台 Esc
    if (wm.state.launchpad.open && key === 'escape') { e.preventDefault(); wm.dispatch('launchpadToggle', { open: false }); return; }
    // 菜单 Esc
    if (wm.state.menu.open && key === 'escape') { e.preventDefault(); wm.dispatch('menuClose', {}); return; }

    // ⌘Space 聚焦
    if (meta && e.code === 'Space') {
      e.preventDefault();
      wm.dispatch('spotlightToggle', {});
      if (wm.state.spotlight.open) setTimeout(function () { $('sp-input').focus(); }, 0);
      return;
    }
    // ⌘Tab 切换 App（Shift 反向）
    if (meta && key === 'tab') { e.preventDefault(); wm.dispatch('cmdTab', { backward: e.shiftKey }); return; }
    // ⌘Q 退出当前 App
    if (meta && key === 'q') { e.preventDefault(); wm.dispatch('quitApp', { appId: wm.state.activeAppId }); return; }
    // ⌘H 隐藏
    if (meta && key === 'h') { e.preventDefault(); wm.dispatch('hideApp', { appId: wm.state.activeAppId }); return; }
    // ⌘W 关闭窗口
    if (meta && key === 'w') {
      e.preventDefault();
      if (wm.state.focusedWindowId) wm.dispatch('closeWindow', { winId: wm.state.focusedWindowId });
      return;
    }
    // ⌘M 最小化
    if (meta && key === 'm') {
      e.preventDefault();
      if (wm.state.focusedWindowId) wm.dispatch('minimizeWindow', { winId: wm.state.focusedWindowId });
      return;
    }
    // ⌘N 新窗口
    if (meta && key === 'n') { e.preventDefault(); wm.dispatch('newWindow', { appId: wm.state.activeAppId }); return; }
    // ⌃⌘F 全屏
    if (meta && e.ctrlKey && key === 'f') {
      e.preventDefault();
      if (wm.state.focusedWindowId) wm.dispatch('toggleFullscreen', { winId: wm.state.focusedWindowId, option: false });
      return;
    }
    // 虚拟桌面切换：Ctrl+← / Ctrl+→（避开 Cmd 组合）
    if (e.ctrlKey && (key === 'arrowleft' || key === 'arrowright')) {
      e.preventDefault();
      switchSpace(key === 'arrowright' ? 1 : -1);
      return;
    }
  });

  // Spotlight 输入实时搜索
  $('sp-input').addEventListener('input', function (e) {
    wm.dispatch('spotlightInput', { query: e.target.value });
  });

  /* ============ Dock 右键菜单：退出/隐藏/设置 ============ */
  document.addEventListener('contextmenu', function (e) {
    var dockApp = e.target.closest('[data-app]');
    if (!dockApp) return;
    e.preventDefault();
    var appId = dockApp.getAttribute('data-app');
    var app = wm.state.apps[appId];
    var items = [
      { label: '显示简介', action: 'generic' },
      { sep: true },
      { label: app.hidden ? '取消隐藏' : '隐藏', action: 'hide', shortcut: '⌘H' },
      { label: '在访达中显示', action: 'generic' },
      { label: '设置…', action: 'settings' },
      { sep: true },
      { label: app.def.persistent ? '（常驻 App 不可退出）' : '退出', action: app.def.persistent ? 'generic' : 'quit', shortcut: '⌘Q', disabled: app.def.persistent }
    ];
    showCustomMenu(e.clientX, e.clientY, items, function (action) {
      if (action === 'hide') wm.dispatch('hideApp', { appId: appId });
      else if (action === 'quit') wm.dispatch('quitApp', { appId: appId });
      else if (action === 'settings') wm.dispatch('launchApp', { appId: 'settings' });
      else wm.dispatch('menuClick', { action: 'generic', label: 'Dock 右键' });
    });
  });

  /* ============ 拖拽 App 到 Dock / 拖出移除 ============ */
  var dragAppId = null;
  document.addEventListener('dragstart', function (e) {
    var lp = e.target.closest('[data-lp]');
    if (lp) { dragAppId = lp.getAttribute('data-lp'); }
  });
  // 启动台图标设为可拖拽
  var lpObserver = setInterval(function () {
    var apps = document.querySelectorAll('#launchpad [data-lp]');
    if (apps.length) {
      apps.forEach(function (a) { a.draggable = true; });
      clearInterval(lpObserver);
    }
  }, 300);
  $('dock').addEventListener('dragover', function (e) { e.preventDefault(); });
  $('dock').addEventListener('drop', function (e) {
    e.preventDefault();
    if (dragAppId) { wm.dispatch('dockAdd', { appId: dragAppId }); R.toast('已固定到 Dock：' + wm.APP_DEFS[dragAppId].name); dragAppId = null; }
  });
  // 从 Dock 拖到桌面空白处 → 移除固定项（非左侧常驻）
  $('dock').querySelectorAll ? null : null;
  document.addEventListener('mousedown', function (e) {
    var dockApp = e.target.closest('[data-app]');
    if (!dockApp) return;
    var appId = dockApp.getAttribute('data-app');
    var app = wm.state.apps[appId];
    if (app.def.persistent) return; // 常驻不可拖出
    var startX = e.clientX, startY = e.clientY, moved = false;
    function mm(ev) { if (Math.abs(ev.clientX-startX) > 60 || Math.abs(ev.clientY-startY) > 40) moved = true; }
    function mu(ev) {
      document.removeEventListener('mousemove', mm);
      document.removeEventListener('mouseup', mu);
      if (moved && ev.target.id !== 'dock' && !ev.target.closest('#dock')) {
        wm.dispatch('dockRemove', { appId: appId });
        R.toast('已从 Dock 移除固定项（未卸载）：' + wm.APP_DEFS[appId].name);
      }
    }
    document.addEventListener('mousemove', mm);
    document.addEventListener('mouseup', mu);
  });

  /* ============ 虚拟桌面切换辅助 ============ */
  function switchSpace(dir) {
    var spaces = wm.state.spaces;
    var idx = spaces.findIndex(function (s) { return s.id === wm.state.currentSpaceId; });
    var next = (idx + dir + spaces.length) % spaces.length;
    wm.dispatch('spaceSwitch', { spaceId: spaces[next].id });
    R.toast('切换到空间 ' + (next + 1) + '/' + spaces.length);
  }

  /* ============ 自定义右键菜单（Dock） ============ */
  function showCustomMenu(x, y, items, onAction) {
    var old = $('ctx-menu'); if (old) old.remove();
    var el = document.createElement('div');
    el.id = 'ctx-menu';
    el.style.cssText = 'position:absolute;z-index:9600;left:' + x + 'px;top:' + y + 'px;min-width:190px;background:rgba(250,250,252,.96);backdrop-filter:blur(30px);border:1px solid rgba(0,0,0,.1);border-radius:8px;box-shadow:0 18px 50px rgba(0,0,0,.35);padding:5px;font-size:13px';
    items.forEach(function (it) {
      var d = document.createElement('div');
      if (it.sep) { d.style.cssText = 'height:1px;background:rgba(0,0,0,.1);margin:5px 8px'; }
      else {
        d.textContent = it.label + (it.shortcut ? '    ' + it.shortcut : '');
        d.style.cssText = 'padding:6px 10px;border-radius:5px;white-space:pre;' + (it.disabled ? 'color:#b0b0b5' : 'cursor:default');
        if (!it.disabled) {
          d.onmouseenter = function () { d.style.background = '#0a6cff'; d.style.color = '#fff'; };
          d.onmouseleave = function () { d.style.background = ''; d.style.color = ''; };
          d.onclick = function () { el.remove(); onAction(it.action); };
        }
      }
      el.appendChild(d);
    });
    document.body.appendChild(el);
    setTimeout(function () {
      document.addEventListener('click', function close(ev) {
        if (!el.contains(ev.target)) { el.remove(); document.removeEventListener('click', close); }
      });
    }, 0);
  }

  // 暴露给浏览器自动化/调试
  window.__WM__ = wm;
  window.__RENDER__ = R;
})();
