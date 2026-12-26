/*
 * wm_render.js —— 渲染层
 * 严格单向数据流：只读 wm.state → 重绘 DOM；绝不反向修改内核状态。
 * 所有交互由 main.js 捕获后 dispatch 给内核，内核 notify → render(wm,state)。
 */
(function (root) {
  'use strict';

  // 苹果菜单：固定内容，由窗口管理器绘制，应用无权修改（渲染层常量）
  var APPLE_MENU = [
    { label: '关于本机', action: 'about' },
    { sep: true },
    { label: '系统设置…', action: 'settings', shortcut: '⌘,' },
    { label: '最近使用项目', action: 'recent' },
    { sep: true },
    { label: '强制退出…', action: 'forceQuit', shortcut: '⌥⌘⎋' },
    { sep: true },
    { label: '睡眠', action: 'sleep' },
    { label: '重新启动…', action: 'restart' },
    { label: '关机…', action: 'shutdown' },
    { sep: true },
    { label: '锁屏', action: 'lock', shortcut: '⌃⌘Q' }
  ];

  var STATUS_TOGGLES = [
    { key: 'wifi', label: 'Wi‑Fi', icon: '📶', on: true },
    { key: 'bluetooth', label: '蓝牙', icon: '🔵', on: true },
    { key: 'airdrop', label: '隔空投送', icon: '📡', on: false },
    { key: 'volume', label: '音量', icon: '🔊', on: true }
  ];

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function $(id) { return document.getElementById(id); }
  // 颜色变暗（percent 为负），用于图标渐变
  function shade(hex, percent) {
    var h = hex.replace('#', '');
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    var num = parseInt(h, 16);
    var amt = Math.round(2.55 * percent);
    var r = Math.max(0, Math.min(255, (num >> 16) + amt));
    var g = Math.max(0, Math.min(255, ((num >> 8) & 0xff) + amt));
    var b = Math.max(0, Math.min(255, (num & 0xff) + amt));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  function createRenderer(wm) {
    var state = wm.state;
    var toggles = {};
    STATUS_TOGGLES.forEach(function (t) { toggles[t.key] = t.on; });
    var toastTimer = null;

    var R = {
      APPLE_MENU: APPLE_MENU,
      toggles: toggles,
      render: render,
      popoverFor: popoverFor,
      toast: toast,
      clockText: clockText
    };
    root.WMRender = R;
    return R;

    /* ============ 总渲染入口 ============ */
    function render(wmRef, evt) {
      state = wmRef.state;
      renderMenuBar();
      renderSpaces();
      renderWindows();
      renderDock();
      renderSpotlight();
      renderLaunchpad();
      renderForceQuit();
      renderPopover();
      renderToastForEvent(evt);
    }

    /* ============ ① 顶部菜单栏 ============ */
    function renderMenuBar() {
      // 左：苹果菜单（固定）
      $('menu-left').innerHTML =
        '<div class="mb-item mb-apple ' + (state.menu.open && state.menu.which === 'apple' ? 'hot' : '') + '" data-menu="apple">Apple</div>';

      // 中：App 菜单（跟随 activeAppId）—— ★ 核心联动
      var info = wm.menuBarForActiveApp();
      var html = '';
      if (info) {
        var parts = info.menus;
        // macOS：加粗的 App 名作为第一项，其后为 File/Edit/.../Help
        html += '<div class="mb-item app-name ' + (state.menu.open && state.menu.which === 'app' ? 'hot' : '') +
          '" data-menu="app">' + esc(info.appName) + '</div>';
        parts.forEach(function (p) {
          var open = state.menu.open && state.menu.which === 'app' && state.menu.currentMenu === p;
          html += '<div class="mb-item ' + (open ? 'hot' : '') + '" data-menu="app" data-app-menu="' + esc(p) + '">' + esc(p) + '</div>';
        });
      }
      $('menu-center').innerHTML = html;

      // 右：常驻状态栏（独立于 App，不受切换影响）
      var running = wm.runningApps().length;
      var rh =
        '<div class="mb-item" data-status="apps" title="后台程序">▦' +
        (running > 1 ? '<span class="dock-badge">' + running + '</span>' : '') + '</div>' +
        '<div class="tray">' +
        '<div class="mb-item" data-status="wifi" title="Wi‑Fi">📶</div>' +
        '<div class="mb-item" data-status="bluetooth" title="蓝牙">🔵</div>' +
        '<div class="mb-item" data-status="volume" title="音量">🔊</div>' +
        '<div class="mb-item" data-status="brightness" title="亮度">☀️</div>' +
        '<div class="mb-item" data-status="spotlight" title="聚焦搜索 (⌘Space)">🔍</div>' +
        '<div class="mb-item tray-clock" data-status="clock">' + esc(clockText()) + '</div>' +
        '</div>';
      $('menu-right').innerHTML = rh;
    }

    function clockText() {
      var d = new Date();
      var days = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
      var hh = d.getHours(), mm = ('0' + d.getMinutes()).slice(-2);
      return days[d.getDay()] + ' ' + hh + ':' + mm;
    }

    /* ============ 虚拟桌面 Space ============ */
    function renderSpaces() {
      var host = $('spaces');
      var html = '';
      state.spaces.forEach(function (sp) {
        if (sp.id !== state.currentSpaceId) return;
        if (sp.type === 'fullscreen') {
          html += '<div class="space-fullscreen-label">全屏空间 · ' +
            esc(state.apps[sp.appId] ? state.apps[sp.appId].def.name : '') + ' · Ctrl+← 返回桌面</div>';
        }
      });
      host.innerHTML = html;
    }

    /* ============ ② 窗口层 ============ */
    function renderWindows() {
      var host = $('windows');
      var html = '';
      var wins = Object.keys(state.windows).map(function (id) { return state.windows[id]; })
        .filter(function (w) { return w.spaceId === state.currentSpaceId; })
        .filter(function (w) { return w.state !== 'minimized' && !w.hiddenByApp; })
        .sort(function (a, b) { return a.z - b.z; });

      wins.forEach(function (w) {
        var focused = w.id === state.focusedWindowId;
        var app = state.apps[w.appId];
        var full = w.state === 'fullscreen';
        var style = full ? '' :
          'left:' + w.bounds.x + 'px;top:' + w.bounds.y + 'px;width:' + w.bounds.w + 'px;height:' + w.bounds.h + 'px;';
        html += '<div class="window ' + (focused ? 'focused' : '') + (full ? ' fullscreen' : '') +
          '" data-win="' + w.id + '" style="' + style + '">' +
          '<div class="titlebar">' +
          '<div class="traffic">' +
          '<div class="tbtn red" data-btn="close" data-win="' + w.id + '" title="关闭窗口"><span class="glyph">×</span></div>' +
          '<div class="tbtn yellow" data-btn="min" data-win="' + w.id + '" title="最小化"><span class="glyph">−</span></div>' +
          '<div class="tbtn green" data-btn="full" data-win="' + w.id + '" title="全屏 / Option 缩放"><span class="glyph">⤢</span></div>' +
          '</div>' +
          '<div class="win-title">' + esc(w.title) + '</div>' +
          '</div>' +
          '<div class="win-body">' + windowBody(app, w) + '</div>' +
          '</div>';
      });
      host.innerHTML = html;
    }
    function windowBody(app, w) {
      var ico = app.def.icon, nm = app.def.name;
      var inner = '';
      switch (app.id) {
        case 'terminal':
          inner = '<div style="font-family:ui-monospace,Menlo,monospace;background:#1c1c1e;color:#d6d6d6;border-radius:8px;padding:14px;height:100%">' +
            'Last login: today on ttys001<br><span style="color:#7ee787">➜</span> <span style="color:#61afef">~</span> whoami<br>alewn<br>' +
            '<span style="color:#7ee787">➜</span> <span style="color:#61afef">~</span> <span class="ph">_</span></div>';
          break;
        case 'calculator':
          inner = '<h2>🧮 计算器</h2><p class="ph">（交互逻辑演示：使用 Spotlight 输入算式可计算）</p>';
          break;
        case 'safari':
          inner = '<h2>🧭 Safari 浏览器</h2><p class="ph">地址栏示例：loongos.example</p><p>这是一个窗口视图。关闭它不会退出 Safari —— 试试红按钮，再看 Dock 圆点。</p>';
          break;
        case 'notes':
          inner = '<h2>📝 备忘录</h2><p>提示：一个 App 可以开多个窗口，但菜单栏永远只有一套。</p>';
          break;
        default:
          inner = '<div class="app-ghost"><div class="ico">' + ico + '</div><div>' + esc(nm) + '</div>' +
            '<div class="ph">窗口是 App 的视图 · 关窗不退出</div></div>';
      }
      return inner;
    }

    /* ============ ③ Dock ============ */
    function renderDock() {
      var d = wm.dockItems();
      var html = '';
      d.left.forEach(function (x) { html += dockItemHtml(x); });
      html += '<div class="dock-sep"></div>';
      d.mid.forEach(function (x) { html += dockItemHtml(x); });
      if (d.min.length) {
        html += '<div class="dock-sep"></div>';
        d.min.forEach(function (x) {
          html += '<div class="dock-item" data-min="' + x.winId + '">' +
            '<div class="dock-icon mini" data-min="' + x.winId + '">' + x.icon + '</div>' +
            '<div class="dock-tip">' + esc(x.title) + '（最小化）</div></div>';
        });
      }
      html += '<div class="dock-sep"></div>';
      d.right.forEach(function (x) {
        html += '<div class="dock-item"><div class="dock-icon" data-trash="1">' + x.icon + '</div>' +
          '<div class="dock-tip">' + esc(x.name) + '</div></div>';
      });
      $('dock').innerHTML = html;
    }
    function dockItemHtml(x) {
      if (x.type !== 'app') return '';
      var def = wm.APP_DEFS[x.appId];
      var tint = def ? def.tint : '#8e8e93';
      return '<div class="dock-item ' + (x.running ? 'running' : '') + (x.active ? ' active' : '') + '" data-app="' + x.appId + '">' +
        '<div class="dock-icon" data-app="' + x.appId + '" style="background:linear-gradient(145deg,' + tint + ',' + shade(tint, -30) + ')">' + x.icon + '</div>' +
        '<div class="dock-badge-active"></div>' +
        '<div class="dock-dot"></div>' +
        '<div class="dock-tip">' + esc(x.name) + (x.running ? '（运行中）' : '') + '</div>' +
        '</div>';
    }

    /* ============ Spotlight ============ */
    function renderSpotlight() {
      var sp = $('spotlight');
      if (!state.spotlight.open) { sp.classList.add('hidden'); return; }
      sp.classList.remove('hidden');
      var q = state.spotlight.query;
      var r = wm.spotlightSearch(q);
      var html = '';
      if (!q.trim()) {
        html = '<div class="sp-empty">键入以搜索 App、文件，或进行计算</div>';
      } else {
        if (r.apps.length) {
          html += '<div class="sp-group">应用程序</div>';
          r.apps.forEach(function (a, i) {
            html += '<div class="sp-row ' + (i === 0 ? 'sel' : '') + '" data-sp-app="' + a.id + '">' +
              '<span class="ic">' + a.icon + '</span><span class="t">' + esc(a.name) + '</span></div>';
          });
        }
        if (r.files.length) {
          html += '<div class="sp-group">文档</div>';
          r.files.forEach(function (f, i) {
            html += '<div class="sp-row" data-sp-file="' + esc(f.path) + '">' +
              '<span class="ic">📄</span><span><span class="t">' + esc(f.name) + '</span><br><span class="s">' + esc(f.path) + '</span></span></div>';
          });
        }
        if (r.calc) {
          html += '<div class="sp-group">计算</div>' +
            '<div class="sp-row"><span class="ic">＝</span><span class="t">' + esc(r.calc.expr) + ' = ' + r.calc.value + '</span></div>';
        }
        if (!html) html = '<div class="sp-empty">无结果</div>';
      }
      $('sp-results').innerHTML = html;
    }

    /* ============ 启动台 ============ */
    function renderLaunchpad() {
      var lp = $('launchpad');
      if (!state.launchpad.open) { lp.classList.add('hidden'); return; }
      lp.classList.remove('hidden');
      var html = '';
      Core_APP_ORDER.forEach(function (id) {
        var def = wm.APP_DEFS[id];
        html += '<div class="lp-app" data-lp="' + id + '"><div class="lp-ico" style="background:linear-gradient(145deg,' +
          def.tint + ',' + shade(def.tint, -30) + ')">' + def.icon +
          '</div><div class="lp-name">' + esc(def.name) + '</div></div>';
      });
      lp.innerHTML = html;
    }
    var Core_APP_ORDER = ['finder','safari','mail','photos','music','notes','calculator','terminal','settings','launchpad'];

    /* ============ 强制退出 ============ */
    function renderForceQuit() {
      var fq = $('forcequit');
      if (!state.forceQuit.open) { fq.classList.add('hidden'); return; }
      fq.classList.remove('hidden');
      var list = wm.forceQuitList();
      var html = '<div class="fq-card"><h3>强制退出应用程序</h3><p>选择应用以强制退出（⌥⌘⎋）</p><div class="fq-list">';
      if (!list.length) html += '<div class="ph" style="padding:16px">当前无运行中的第三方 App</div>';
      list.forEach(function (a) {
        html += '<div class="fq-row"><span class="ic">' + a.icon + '</span><span class="nm">' + esc(a.name) +
          '</span><button data-fq="' + a.appId + '">退出</button></div>';
      });
      html += '</div><button data-fq-close="1" style="border:0;background:#e5e5ea;border-radius:8px;padding:8px 20px;cursor:pointer">取消</button></div>';
      fq.innerHTML = html;
    }

    /* ============ 下拉菜单 popover ============ */
    function renderPopover() {
      var pop = $('menu-popover');
      if (!state.menu.open) { pop.classList.add('hidden'); return; }
      var data = popoverFor(state.menu);
      if (!data) { pop.classList.add('hidden'); return; }
      pop.classList.remove('hidden');
      pop.style.left = data.left + 'px';
      var html = '';
      data.rows.forEach(function (r) {
        if (r.sep) { html += '<div class="menu-sep"></div>'; return; }
        html += '<div class="menu-row ' + (r.disabled ? 'disabled' : '') + (r.title ? ' menu-title' : '') +
          '" data-action="' + esc(r.action || 'generic') + '"' +
          (r.winId ? ' data-win="' + r.winId + '"' : '') + '>' +
          '<span><span class="ck">' + (r.checked ? '✓' : '') + '</span>' + esc(r.label) + '</span>' +
          (r.shortcut ? '<span class="shortcut">' + esc(r.shortcut) + '</span>' : '') +
          '</div>';
      });
      pop.innerHTML = html;
    }

    // 根据 menu 状态生成下拉内容 + 定位（锚定到被点的菜单项）
    function popoverFor(menuState) {
      if (menuState.which === 'apple') {
        return { left: 8, rows: APPLE_MENU.slice() };
      }
      if (menuState.which === 'status') {
        return { left: Math.max(8, window.innerWidth - 258), rows: statusRows() };
      }
      if (menuState.which === 'app') {
        var which = menuState.currentMenu;
        var info = wm.menuBarForActiveApp();
        if (!info) return null;
        var left = appMenuAnchorLeft(info, which);
        if (which === info.appName) {
          // App 名菜单：关于 / 设置 / 隐藏 / 退出
          return { left: left, rows: [
            { label: '关于 ' + info.appName, action: 'about', title: true },
            { sep: true },
            { label: '系统设置…', action: 'settings', shortcut: '⌘,' },
            { sep: true },
            { label: '隐藏 ' + info.appName, action: 'hide', shortcut: '⌘H' },
            { sep: true },
            { label: '退出 ' + info.appName, action: 'quit', shortcut: '⌘Q' }
          ]};
        }
        if (which === 'Window') {
          var wmd = wm.windowMenuForActiveApp();
          var rows = [];
          wmd.windows.forEach(function (win) {
            rows.push({ label: (win.focused ? '✓ ' : '') + win.title, action: 'focusWindow', winId: win.winId, checked: false });
          });
          rows.push({ sep: true });
          wmd.fixed.forEach(function (f) {
            var sc = f.action === 'minimize' ? '⌘M' : (f.action === 'frontAll' ? '' : '⌃⌘F');
            rows.push({ label: f.label, action: f.action, shortcut: sc });
          });
          return { left: left, rows: rows };
        }
        if (which === 'Help') {
          return { left: left, rows: [
            { label: info.appName + ' 帮助', action: 'generic' },
            { label: '键盘快捷键', action: 'generic', shortcut: '⌘?' }
          ]};
        }
        // 通用 File/Edit/View…：给几个真实动作 + 占位
        var common = [
          { label: '新建窗口', action: 'newWindow', shortcut: '⌘N' },
          { label: '关闭窗口', action: 'closeWindow', shortcut: '⌘W' }
        ];
        if (which === 'Edit') common = [
          { label: '撤销', action: 'generic', shortcut: '⌘Z' },
          { label: '拷贝', action: 'generic', shortcut: '⌘C' },
          { label: '粘贴', action: 'generic', shortcut: '⌘V' }
        ];
        if (which === 'View') common = [
          { label: '进入全屏', action: 'fullscreen', shortcut: '⌃⌘F' },
          { label: '最小化', action: 'minimize', shortcut: '⌘M' }
        ];
        return { left: left, rows: common };
      }
      return null;
    }

    function appMenuAnchorLeft(info, which) {
      var center = $('menu-center');
      var kids = center.querySelectorAll('[data-menu="app"]');
      for (var i = 0; i < kids.length; i++) {
        var t = kids[i].getAttribute('data-app-menu');
        var label = t || info.appName;
        if (label === which) return kids[i].getBoundingClientRect().left;
      }
      return 8;
    }

    function statusRows() {
      var rows = [];
      STATUS_TOGGLES.forEach(function (t) {
        rows.push({ label: t.icon + ' ' + t.label, action: 'toggle:' + t.key, checked: toggles[t.key] });
      });
      rows.push({ sep: true });
      rows.push({ label: '🔍 聚焦搜索…', action: 'spotlight', shortcut: '⌘Space' });
      rows.push({ label: '启动台', action: 'launchpad' });
      return rows;
    }

    /* ============ Toast ============ */
    function toast(msg) {
      var el = $('toast');
      el.textContent = msg;
      el.classList.remove('hidden');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { el.classList.add('hidden'); }, 2200);
    }
    function renderToastForEvent(evt) {
      if (!evt) return;
      var map = {
        'system:action': function () {
          var a = evt.detail && evt.detail.action;
          var names = { about: '关于本机', recent: '最近使用项目', sleep: '睡眠', restart: '重新启动', shutdown: '关机', lock: '锁屏', calc: '聚焦计算' };
          var extra = (a === 'calc' && evt.detail) ? (' = ' + evt.detail.value) : '';
          toast('【演示】' + (names[a] || a) + extra + '（前端环境仅作提示）');
        },
        'app:launch': function () { toast('启动 ' + (wm.APP_DEFS[evt.detail.appId] || {}).name); },
        'app:quit': function () { toast('退出 ' + (wm.APP_DEFS[evt.detail.appId] || {}).name); },
        'menu:click': function () { toast('菜单动作已触发'); }
      };
      if (map[evt.type]) map[evt.type]();
    }

    // 初次渲染
    render(wm, null);
    // 时钟每秒刷新（不经过内核，纯显示）
    setInterval(function () {
      var c = $('menu-right').querySelector('.tray-clock');
      if (c) c.textContent = clockText();
    }, 1000);
  }

  root.WMRender = { createRenderer: createRenderer, APPLE_MENU: APPLE_MENU };
})(typeof window !== 'undefined' ? window : this);
