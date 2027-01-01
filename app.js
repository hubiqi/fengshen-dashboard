/* 风神考核看板 · 前端（CF Pages / GitHub Pages 双部署 + 账号登录） */
'use strict';

var CF_ORIGIN = 'https://fengshen-dashboard.pages.dev';

/* 2026-10-22：按用户要求【取消】镜像站自动跳转到直连入口，
   恢复 GitHub Pages / Cloudflare Pages 各自的静态托管（接口仍走 CF 边缘网关）。
   直连入口 http://158.178.244.142.sslip.io:8080/ 保留可用，只是不再自动跳。 */
var LS_API = 'fs_api', LS_TOKEN = 'fs_token', LS_KEY = 'fs_key', LS_ACCT = 'fs_acct';
var LS_USER = 'fs_user';

/* ★★ 2026-12-04（用户要求）：GitHub Pages 版的接口地址【改回和 CF 一模一样】——
   都走 https://fengshen-dashboard.pages.dev（CF Pages Functions 反代 /api）。
   直连 8081 只作为备用地址保留，不再自动使用：跨境直连实测首屏 13 秒，
   而且和 CF 版的账号体系（KV 会话）不是同一套，两边登录态会打架。 */
var DIRECT_HTTPS = 'https://158.178.244.142.sslip.io:8081';

function defaultApi() {
  // ★★ 2026-12-05（用户「gh 版还是给我直接用直连吧」）：
  //   GitHub Pages 不跑 Functions，API 必然跨域；走 CF 还要多一跳
  //   （GH 静态 → CF 预检 → CF 反代 → 源站），而且 CF 边缘偶发 35 秒挂起。
  //   直连只有一跳（GH → 源站 8081），跨域预检省不掉，但少绕一次 CF。
  // ★★ 2026-12-16 20:45（用户「cf 前端进得去，gh 前端卡住」）：
  //   GH 版之前锁直连 8081（158.178.244.142），那台是境外单点，运营商线路一抖就
  //   整站超时（AbortError）；CF 版走 pages.dev 边缘（国内可用的 CDN 节点）一直好。
  //   改回：GH 版也走 CF 网关（CORS 已放行 *，会话同一套），直连只当备用。
  // ★★ 2026-12-16 22:10（用户「还是修复下直链，让 gh 版走直链，cf 后台作为备用切换」）：
  //   GH 版回到【直连 8081 优先】；CF 网关当备用 —— api() 里主线路超时/网络失败
  //   会自动换另一条线重试一次并记住（见 api 的 fallback）。
  if (/github\.io$/i.test(location.hostname)) return DIRECT_HTTPS;
  return '';
}
var API = localStorage.getItem(LS_API);
if (API === null) API = defaultApi();
// ★ 2026-12-21：直连到 Oracle 的线路经常整段超时，切到备用线路后至少用 24 小时
//   再尝试回主线路，避免每 20 分钟重新踩一次 15 秒超时 + 一堆切换提示。
try {
  var _altAt = Number(localStorage.getItem('fs_api_alt_at') || 0);
  if (_altAt && Date.now() - _altAt > 24 * 60 * 60 * 1000) {
    var _prime = defaultApi();
    if (_prime !== API) {
      API = _prime;
      localStorage.setItem(LS_API, API);
      localStorage.removeItem('fs_api_alt_at');
    }
  }
} catch (e) {}
// ★ 2026-12-05：GH 页面统一锁直连。老用户存过 CF 地址（或空）的一并迁过来，
//   CF 的 token 在直连上无效，清掉让用户重登一次。
if (/github\.io$/i.test(location.hostname)) {
  // ★ 2026-12-16 22:10：GH 版默认直连；之前迁到 CF 的（或空的）自动迁回直连。
  //   不删 token —— 两条线代理到同一后端，会话通用。
  //   ★ 只迁一次（fs_api_gen 标记）：否则自动切到备用线路(CF)后一刷新又被拉回直连。
  var _migOnce = false;
  try {
    if (!localStorage.getItem('fs_api_gen')) { _migOnce = true; localStorage.setItem('fs_api_gen', '2'); }
  } catch (e) {}
  var _needMig = _migOnce && (!API || /pages\.dev/i.test(API));
  if (_needMig && API !== DIRECT_HTTPS) {
    try {
      localStorage.setItem(LS_API, DIRECT_HTTPS);
      /* ★★ 2026-12-11 事故：这里原来还有 removeItem(LS_KEY)，是错的。
         LS_KEY 是【后端访问密钥】（CF KV 的 cfg:backend_key 与源站
         backend/api_key.txt 是同一把），CF 版和直连版通用。
         把它删掉 → token 还在所以不会回登录页，但每个 /api 请求都
         403 {"error":"forbidden"} → 所有卡片静默空白，
         用户看到的就是「数字全空 / 数据刷不出来」。
         只清会话 token（CF 的会话直连不认），密钥留着。 */
    } catch (e) {}
    API = DIRECT_HTTPS;
  }
}
// 老版本在 CF 页面上存了绝对地址（含 pages.dev）→ 回到同源相对路径
if (API && /pages\.dev/i.test(API) && /pages\.dev$/i.test(location.hostname)) {
  API = '';
  try { localStorage.setItem(LS_API, API); } catch (e) {}
}

var TOKEN = localStorage.getItem(LS_TOKEN) || '';
var APIKEY = localStorage.getItem(LS_KEY) || '';
var USER = localStorage.getItem(LS_USER) || '';
var ACCT = localStorage.getItem(LS_ACCT) || '';

var S = { level: 'agency', quick: 'today', from: '', to: '', key: '', keyName: '' };
var ACC = { active: null, list: [] };
var LOGIN = { sid: null, account: '' };

/* ── 工具 ─────────────────────────────────────────────────────────── */
function dstr(d) { var z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 10); }
function today() { return dstr(new Date()); }
function shift(n) { var d = new Date(); d.setDate(d.getDate() + n); return dstr(d); }
function pct(v, dp) { return v == null ? '—' : (v * 100).toFixed(dp == null ? 2 : dp) + '%'; }
function num(v) { return v == null ? '—' : Number(v).toLocaleString('zh-CN'); }
function scoreCls(s) { return s == null ? '' : (s >= 90 ? 'g' : s >= 60 ? '' : 'r'); }
function $ (id) { return document.getElementById(id); }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }
function q(s) { return encodeURIComponent(s == null ? '' : s); }

/* ★ 2026-12-02（用户要求）：整屏视图要真正"独立弹窗" ——
   原来只 overflow:hidden，手机上滚到底继续划，滚动会穿透到后面的主页，
   背景跟着滚、露出主页内容。这里统一锁 body（iOS 必须 position:fixed 才彻底），
   用引用计数支持嵌套（如财务 → 扣款方案）。 */
var _BODY_LOCK = 0, _BODY_Y = 0;
function lockBody() {
  if (_BODY_LOCK++ > 0) return;
  _BODY_Y = window.scrollY || window.pageYOffset || 0;
  document.body.style.top = (-_BODY_Y) + 'px';
  document.body.classList.add('noScroll');
}
function unlockBody() {
  if (_BODY_LOCK === 0) return;
  if (--_BODY_LOCK > 0) return;
  document.body.classList.remove('noScroll');
  document.body.style.top = '';
  window.scrollTo(0, _BODY_Y);
}
function resetBodyLock() {
  _BODY_LOCK = 0;
  document.body.classList.remove('noScroll');
  document.body.style.top = '';
}

/* ★★ 2026-12-16 22:10：备用线路自动切换。
   主线路（GH=直连 8081 / CF 版=同源 CF 网关）超时或网络不通时，
   同一个请求自动拿另一条线再试一次；成功就把它记成新的 API 并提示一句。
   401/403 不触发切换（那是会话/密钥问题，换线也一样）。 */
var _LINE_SWITCH_T = 0;
function _altBase(b) {
  var isDirect = String(b || '').indexOf('158.178.244.142') >= 0;
  return isDirect ? CF_ORIGIN : DIRECT_HTTPS;
}

function api(path, opt) {
  opt = opt || {};
  var sep = path.indexOf('?') >= 0 ? '&' : '?';
  var _base = (opt.__base !== undefined) ? opt.__base : API;
  var url = (_base || '').replace(/\/$/, '') + path;
  var h = Object.assign({}, opt.headers || {});
  if (TOKEN) h['Authorization'] = 'Bearer ' + TOKEN;
  if (APIKEY) h['X-Api-Key'] = APIKEY;
  // ★ 2026-11-02：直连入口（GH Pages → 8081）没有 CF 网关，后端拿不到登录名，
  //   会把所有人都当成 webUser（= 管理员）→ 子账号能看主账号数据。这里显式带上。
  if (USER) h['X-FS-User'] = USER;
  opt.headers = h;
  // ★ 2026-10-18：CF 边缘节点偶发 30 秒无响应（实测同一接口连打 3 次，
  //   1 次 000、1 次 1.1s、1 次 9.9s），手机上就表现成「无法连接接口：Failed to fetch」。
  //   这里对 GET 做 2 次自动重试；POST/DELETE 不重试（避免重复建账号、重复删除）。
  // ★ 2026-10-18 第二版：重试 2 次 → 1 次。页面首屏同时发 6~8 个请求，
  //   每个都重试两次的话，CF 一抖动就会堆出十几秒白屏（用户反馈"刷新变慢"）。
  //   一次重试已能把 10% 的偶发失败压到 1%。
  // ★ 自带长超时的请求（排班等重型接口）不重试 —— 否则最坏要等两轮
  var _tries = (opt.timeout ? 0 : (String(opt.method || 'GET').toUpperCase() === 'GET' ? 1 : 0));
  function _go(n) {
    // 每次尝试最多等 9 秒：CF 那边卡住时要 30 秒才断，不设超时就是干等
    var ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var o = opt;
    if (ctl) { o = Object.assign({}, opt, { signal: ctl.signal }); }
    // ★ 2026-11-05：默认 7 秒，但排班矩阵要遍历每个站点（20~35 秒），
    //   用默认超时必然 abort（"signal is aborted without reason"）。
    // ★ 2026-11-17：7 秒 → 15 秒。服务器在 Oracle 云，国内手机走 5G 时
    //   后端响应本身就波动到 3~6 秒（实测登录接口 0.9s ~ 5.7s），
    //   7 秒上限会让登录、首屏批量请求经常 abort，用户看到的就是
    //   「接口暂时连不上（已自动重试 2 次）：signal is aborted without reason」。
    var _to = opt.timeout || 15000;
    // 备用线路存在时，直连默认 8 秒就判定不通，别让 20 个并发请求都干等 15 秒
    if (!opt.timeout && String(_base || '').indexOf('158.178.244.142') >= 0) _to = 8000;
    var tid = ctl ? setTimeout(function () { ctl.abort(); }, _to) : 0;
    function done() { if (tid) clearTimeout(tid); }
    return fetch(url, o).then(function (r) { done(); return r; }, function (e) { done(); throw e; })
      .catch(function (e) {
        if (n > 0) {
          return new Promise(function (r) { setTimeout(r, 700); })
            .then(function () { return _go(n - 1); });
        }
        throw e;
      });
  }
  return _go(_tries).then(function (r) {
    return r.json().catch(function () { return {}; }).then(function (j) {
      if (opt.__base !== undefined && r.ok) {
        // 备用线路成功 → 直接记住并长期使用（直到它也不行）
        API = opt.__base;
        try {
          localStorage.setItem(LS_API, API);
          localStorage.setItem('fs_api_alt_at', String(Date.now()));
        } catch (e) {}
        // ★ 2026-12-21：并发请求会同时切备线，提示只弹一次，避免刷一屏 toast
        try {
          if (!_LINE_SWITCH_T || Date.now() - _LINE_SWITCH_T > 30000) {
            _LINE_SWITCH_T = Date.now();
            toast('主线路不通，已自动切到备用线路', 3000);
          }
        } catch (e) {}
      }
      if (r.status === 401) {
        // ★ 区分两种 401：
        //   · 看板自己的会话过期（NO_SESSION / BAD_KEY）→ 必须清本地登录态
        //   · 后端探测到【风神账号】登录态失效（needRelogin，如「账户下线」）
        //     → 那是风神那边的问题，跟看板账号无关，登出会把用户白踢出看板。
        if (opt.__base !== undefined) {           // 备用线路回来 401：不慌着登出
          throw new Error((j && j.error) || '备用线路未登录');
        }
        if (!j || !j.needRelogin) {
          logoutLocal();
          // ★ 2026-10-18：原来只清 token、不跳转 —— 页面停在看板上，
          //   hero 里挂着一行「后端不可用：未登录或会话已过期」，用户以为系统坏了。
          //   会话确实过期了就老老实实回登录页（用户名会预填）。
          forceLogin();
        }
        throw new Error((j && j.error) || '未登录');
      }
      if (r.status === 403 && /forbidden/i.test(String((j && j.error) || ''))) {
        /* ★ 2026-12-11：403 forbidden = 请求没带 X-Api-Key 或密钥不对。
           以前直接 throw，各加载函数 catch 后静默 → 整页数字空白，
           用户完全看不出发生了什么（本次事故就是这个）。 */
        /* 密钥丢了（比如 GH 版迁移误删）时无法自愈 —— 登录接口才会下发
           apiKey，所以直接清本地态回登录页，别让用户对着空白猜。 */
        if (opt.__base !== undefined) throw new Error((j && j.error) || 'forbidden');
        toast('接口密钥失效，请重新登录', 4200);
        logoutLocal();
        forceLogin();
        throw new Error('接口密钥失效（403 forbidden），已返回登录页，请重新登录');
      }
      if (!r.ok) throw new Error(j.error || j.detail || ('HTTP ' + r.status));
      return j;
    });
  }).catch(function (e) {
    // ★ 主线路 超时/断网 → 备用线路重试一次（401/403/业务错误不切，照常抛）
    if (opt.__base !== undefined) throw e;
    var msg = String((e && e.message) || e);
    if (!/abort|timeout|timed out|fetch|network|load failed/i.test(msg)) throw e;
    var alt = _altBase(_base);
    if ((alt || '') === (_base || '')) throw e;
    var o2 = Object.assign({}, opt);
    o2.__base = alt;
    return api(path, o2);
  });
}

/* ── 轻提示 ─────────────────────────────────────────────────────────
   ★★ 2026-12-11：全文件有 24 处调 toast()，但【从来没有定义过】。
   check_js.py 把它当「外部已知符号」白名单放过了，所以一直没被发现。
   实际后果：凡是走 toast 的分支都抛 ReferenceError ——
   例如 openAtt() 里 `if (!ATT.data) { loadAtt(1); toast(...); return; }`
   第一次点出勤就是「点了没反应」。这里补一个真正可用的实现。 */
function toast(msg, ms) {
  try {
    var box = document.getElementById('fsToastBox');
    if (!box) {
      box = document.createElement('div');
      box.id = 'fsToastBox';
      box.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);' +
        'z-index:99999;display:flex;flex-direction:column;gap:8px;align-items:center;' +
        'pointer-events:none;max-width:92vw';
      document.body.appendChild(box);
    }
    var el = document.createElement('div');
    el.style.cssText = 'background:rgba(17,24,39,.92);color:#fff;font-size:13px;' +
      'line-height:1.45;padding:9px 16px;border-radius:10px;max-width:92vw;' +
      'box-shadow:0 6px 20px rgba(0,0,0,.18);opacity:0;transition:opacity .18s';
    el.textContent = String(msg == null ? '' : msg);
    box.appendChild(el);
    /* 下一帧再置 1，让 transition 生效 */
    setTimeout(function () { el.style.opacity = '1'; }, 16);
    setTimeout(function () {
      el.style.opacity = '0';
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 200);
    }, ms || 2200);
  } catch (e) {}
}

/* ── 登录 ─────────────────────────────────────────────────────────── */
var MODE = 'login';

/* ══ 切换风神账号：彻底清空前端状态 ══════════════════════════════════
   ★★ 2026-11-03（用户要求「完全隔离，单独运行」）：
   原来切换只清了 S.key，看板/财务/趋势/方案都还留着上一个账号的数据，
   切过去看到的是混合内容。这里统一重置所有缓存与选择。 */
function resetForAccount() {
  try { S.level = 'agency'; S.key = ''; S.keyName = ''; S.quick = 'today'; } catch (e) {}
  try { SB.districts = []; SB.sel = null; } catch (e) {}
  try { TREND = { key: null, points: null, metric: null, loading: false }; } catch (e) {}
  // ★ 2026-11-24：维度趋势也要清 —— 否则切换代理商后迷你图还是上一个公司的曲线
  try { DIM.series = {}; DIM.sig = ''; } catch (e) {}
  // ★ 2026-11-04：罗盘缓存也要清，否则切换完商还显示上一个公司的实时值
  try { RT_PLAT = {}; RT_ERR = ''; MOM = {}; } catch (e) {}
  try { FIN.data = null; FIN.tab = 'agency'; FIN.kw = ''; } catch (e) {}
  try { FRULE = { tiers: [], vios: [], districts: [], loaded: false, busy: false }; } catch (e) {}
  try { FPLAN = { plans: [], ym: '', busy: false, sel: {}, loaded: false, open: {} }; } catch (e) {}
  // ★ 2026-11-05（用户「待办任务有时候不随切换商刷新」）：
  //   原来切账号没清待办缓存，也没重新拉 —— 一直显示上一个代理商的待办。
  try {
    TODO = { items: [], errors: {}, summary: {}, fetchedAt: 0, loaded: false };
    clearTimeout(TODO.pendTimer);
    var tb = $('todoChart'); if (tb) tb.innerHTML = '';
    var ts = $('todoStat'); if (ts) ts.textContent = '加载中…';
  } catch (e) {}
  // ★ 2026-11-13（用户「切换代理商，骑手管理模块不会自动切换」）：
  //   HR.data 是上一个公司的名册，切账号后不清就会一直渲染旧数据。
  try {
    HR.data = null;
    HR.leadsAll = null;
    HR.busy = false;
    HR.tab = 'staff';
    HR.filt = { status: '1', dept: '', kw: '' };
    HR.lfilt = { entry: '', onjob: false, kw: '' };
    var hs = $('hrState'); if (hs) hs.textContent = '';
  } catch (e) {}
  // 关掉所有可能还开着的浮层
  ['cfgModal', 'abnModal', 'capModal', 'trendBox'].forEach(function (id) {
    var el = document.getElementById(id); if (el) el.hidden = true;
  });
  try { resetBodyLock(); } catch (e) {}
  // 页面上的表格先清空，避免"旧数据一闪而过"
  ['sbChart', 'sbTable', 'finTable', 'finBody', 'groupWrap'].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) el.innerHTML = '';
  });
}

function showLogin(needSetup) {
  MODE = needSetup ? 'setup' : 'login';
  // ★★ 2026-11-03（用户反馈「退出后还残留」）：
  //   弹窗 modal 都挂在 body 上、不在 appView 里，只隐藏 appView 的话
  //   设置框/异常单框/验证码框会盖在登录页上，看起来像没退出去。
  ['cfgModal', 'abnModal', 'capModal', 'trendBox'].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) el.hidden = true;
  });
  try { resetBodyLock(); } catch (e) {}
  try { window.__toLogin = 0; } catch (e) {}
  $('appView').hidden = true;
  $('loginView').hidden = false;
  $('setupTip').hidden = !needSetup;
  $('lgPwd2Wrap').hidden = !needSetup;
  $('lgBtn').textContent = needSetup ? '创建并进入' : '登录';
  $('lgMsg').textContent = '';
  var lu = $('lgUser');
  if (lu && !lu.value) lu.value = localStorage.getItem(LS_USER) || USER || '';
  $('apiHint').textContent = '接口：' + (API || location.origin);
  // ★ 自动选线刚切过 → 明确告诉用户这是哪条线路、要用哪套账号
  try {
    var _auto = sessionStorage.getItem('__lineAuto');
    if (_auto) {
      sessionStorage.removeItem('__lineAuto');
      $('lgMsg').textContent = '已按测速自动切换到' + (_auto === 'direct' ? '直连' : 'CF') +
        '线路（' + (_auto === 'direct' ? '少一跳，通常更快' : '走 CDN') + '）。';
    }
  } catch (e) {}
  renderLineSpeed();          // ★ 2026-12-05：登录页顺带测两条线路的延迟
  autoPickLine();             // ★ 停在登录页说明没登进去 → 按测速自动挑线路
}

/* ══ 线路测速（2026-12-05）═════════════════════════════════════
 * 背景：GH 版默认走 CF（github.io → CF Pages → 源站），源站在 Oracle 云。
 * 国内网络到 CF 边缘经常抖成 3~45 秒，而直连 8081 只有一跳。
 *
 * ★ 为什么不做「全自动切换」：CF 和直连是【两套账号体系】（CF 用 KV 里签发的
 *   token，直连用它自己的账号密码），token 互不承认。静默切线路会把用户
 *   踢回登录页，体验更糟。所以这里只测速 + 给建议，点一下才切，并明确提示
 *   需要重新登录。
 */
var LINE_PING = {};           // { cf: ms|null, direct: ms|null, at: ts }
function pingApi(base) {
  return new Promise(function (resolve) {
    var t0 = Date.now();
    var ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var fired = 0;
    var tid = setTimeout(function () {
      if (ctl) { try { ctl.abort(); } catch (e) {} }
      if (!fired) { fired = 1; resolve(null); }
    }, 5000);
    var url = (base || '').replace(/\/$/, '') + '/api/auth/state?ping=' + t0;
    fetch(url, { cache: 'no-store', signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.text().then(function () { return r.ok; }); })
      .then(function (ok) {
        clearTimeout(tid);
        if (!fired) { fired = 1; resolve(ok ? (Date.now() - t0) : null); }
      })
      .catch(function () {
        clearTimeout(tid);
        if (!fired) { fired = 1; resolve(null); }
      });
  });
}
function fmtMs(v) { return v == null ? '超时' : (v >= 1000 ? (v / 1000).toFixed(1) + 's' : v + 'ms'); }

function curLine() { return (API === DIRECT_HTTPS) ? 'direct' : 'cf'; }
function lineApi(which) {
  if (which === 'direct') return DIRECT_HTTPS;
  return /pages\.dev$/.test(location.hostname) ? '' : CF_ORIGIN;
}

/* 自动选线：只在【未登录】时做，且每次会话最多一次。
 * 判定：另一条线路耗时不到当前的 60% 才切（差距不够大就别折腾用户）。 */
function autoPickLine() {
  // ★ 2026-12-05：GH 页面固定直连，不参与自动选线（跨域 + 两套账号，切了要重登）
  if (/github\.io$/i.test(location.hostname)) return;
  // 只在登录页调用（showLogin），此时一定是未登录态；已登录用户不会被切线路。
  try {
    if (sessionStorage.getItem('__linePicked')) return;
    sessionStorage.setItem('__linePicked', '1');
  } catch (e) { return; }
  Promise.all([pingApi(CF_ORIGIN), pingApi(DIRECT_HTTPS)]).then(function (r) {
    LINE_PING = { cf: r[0], direct: r[1], at: Date.now() };
    var cf = r[0], dr = r[1], cur = curLine(), best = null;
    if (cf != null && dr != null) {
      if (dr < cf * 0.6) best = 'direct';
      else if (cf < dr * 0.6) best = 'cf';
    } else if (cf == null && dr != null) best = 'direct';
    else if (dr == null && cf != null) best = 'cf';
    if (!best || best === cur) { paintLineSpeed(); return; }
    try { localStorage.setItem(LS_API, lineApi(best)); } catch (e) {}
    // 未登录时切线路不需要清凭证（本来就没有），直接重载生效
    try { sessionStorage.setItem('__lineAuto', best); } catch (e) {}
    location.reload();
  });
}

function renderLineSpeed() {
  var el = $('apiHint');
  if (!el) return;
  var now = Date.now();
  if (LINE_PING.at && now - LINE_PING.at < 600000 && LINE_PING.cf !== undefined) {
    paintLineSpeed();
    return;
  }
  el.textContent = '线路测速中…';
  Promise.all([pingApi(CF_ORIGIN), pingApi(DIRECT_HTTPS)]).then(function (r) {
    LINE_PING = { cf: r[0], direct: r[1], at: Date.now() };
    paintLineSpeed();
  });
}
function paintLineSpeed() {
  var el = $('apiHint');
  if (!el) return;
  var cf = LINE_PING.cf, dr = LINE_PING.direct;
  var cur = (API === DIRECT_HTTPS) ? 'direct' : 'cf';
  var faster = (cf == null) ? 'direct' : (dr == null ? 'cf' : (dr < cf ? 'direct' : 'cf'));
  var h = '线路：<a data-line="cf" class="' + (cur === 'cf' ? 'on' : '') + '">CF ' +
          fmtMs(cf) + '</a> · <a data-line="direct" class="' + (cur === 'direct' ? 'on' : '') + '">直连 ' +
          fmtMs(dr) + '</a>';
  if (faster !== cur) h += '<em class="tip">建议切' + (faster === 'direct' ? '直连' : 'CF') + '</em>';
  el.innerHTML = h;
  Array.prototype.forEach.call(el.querySelectorAll('a[data-line]'), function (a) {
    a.onclick = function (e) { e.preventDefault(); switchLine(a.getAttribute('data-line')); };
  });
}
function switchLine(which) {
  var base = which === 'direct' ? DIRECT_HTTPS : CF_ORIGIN;
  if (/pages\.dev$/.test(location.hostname) && which === 'cf') base = '';
  if ((API || '') === base) return;
  try {
    localStorage.setItem(LS_API, base);
    // ★ 2026-12-05：不清 fs_key —— 两条线路共用同一把 X-Api-Key
    //   （CF 反代带的 key 与后端 config.json 里的 key 相同，后端只校验 key），
    //   有 key 就能直接访问数据，不必重新登录。token 是各线路自己的，留着也无害。
  } catch (e) {}
  $('lgMsg').textContent = '已切到' + (which === 'direct' ? '直连' : 'CF') + '，正在重新加载…';
  setTimeout(function () { location.reload(); }, 700);
}
function logoutLocal() {
  TOKEN = ''; APIKEY = '';
  localStorage.removeItem(LS_TOKEN); localStorage.removeItem(LS_KEY);
  // ★ 保留 USER：下次登录页预填用户名，少打一遍
}
/* 会话过期时把用户送回登录页（只做一次，避免并发请求重复触发） */
function forceLogin() {
  if (window.__toLogin) return;
  window.__toLogin = 1;
  try { showLogin(false); } catch (e) { location.reload(); }
}

/* ==================== 钉钉 CLI 授权到期提醒（2026-12-14） ====================
   用户：「增加一个钉钉 cli 健康检测模块。当授权只剩下 7 天的时候，
         在网页弹窗提示，点击提示可以跳转钉钉完成授权」
   · refresh token 30 天有效，剩 <= 7 天顶部出横幅
   · 点横幅 → 弹窗 → 后端发起设备流，给出 8 位码 + 授权链接
   · 弹窗里每 5 秒问一次状态，授权完成自动消失
   ★ 只在进主界面后检测一次 + 每 30 分钟一次，不参与首屏关键路径。 */
var CLIA = { state: null, timer: null, poll: null, shown: false };

function cliaBar(html) {
  var bar = $('cliaBar');
  if (!html) { if (bar) bar.parentNode.removeChild(bar); return; }
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'cliaBar';
    bar.className = 'clia-bar';
    var host = $('appView') || document.body;
    host.insertBefore(bar, host.firstChild);
  }
  bar.innerHTML = html;
}

function cliaCheck() {
  return api('/api/cli_auth').then(function (j) {
    if (!j || j.ok === false) return;
    CLIA.state = j;
    if (!j.warn) { cliaBar(''); return; }
    var d = j.daysLeft;
    var msg = !j.authenticated
      ? '钉钉 CLI 未授权，值班卡片推送会失败'
      : (d == null ? '钉钉 CLI 授权到期时间未知'
        : ('钉钉 CLI 授权还剩 <b>' + (d <= 0 ? '已过期' : d.toFixed(1) + ' 天') + '</b>'));
    cliaBar('<span class="clia-ico">⚠</span><span class="clia-txt">' + msg +
      '，请尽快重新授权</span><button class="clia-btn" onclick="cliaOpen()">去授权</button>' +
      '<span class="clia-x" onclick="cliaBar(\'\')">✕</span>');
  }).catch(function () { /* 静默 */ });
}

function cliaOpen() {
  applyModal({
    head: '<b>钉钉 CLI 重新授权</b><em>剩余 ' +
      (CLIA.state && CLIA.state.daysLeft != null ? CLIA.state.daysLeft.toFixed(1) + ' 天' : '未知') +
      '</em>',
    body: '<div id="cliaBody">' + modalSkel(4) + '</div>'
  });
  cliaStart();
}

function cliaStart() {
  api('/api/cli_auth?action=login').then(cliaPaint).catch(function (e) {
    var h = $('cliaBody');
    if (h) h.innerHTML = '<div class="empty">发起授权失败：' + esc(e.message) + '</div>';
  });
}

function cliaPaint(j) {
  var h = $('cliaBody');
  if (!h) return;
  var lg = (j && j.login) || {};
  var st = (j && j.state) || {};
  if (lg.done || (st.authenticated && st.warn === false)) {
    h.innerHTML = '<div class="clia-ok">✓ 授权已更新，剩余 ' +
      (st.daysLeft != null ? st.daysLeft.toFixed(1) + ' 天' : '—') + '</div>';
    cliaBar('');
    toast('授权成功');
    return;
  }
  if (!lg.code) {
    if (lg.err) { h.innerHTML = '<div class="empty">' + esc(lg.err) + '</div>'; return; }
    h.innerHTML = modalSkel(3) + '<div class="hint">正在向钉钉申请授权码…</div>';
    setTimeout(function () { cliaStart(); }, 2500);   // 码还没出来，稍后再取
    return;
  }
  var link = lg.url || lg.urlNoCode || '';
  h.innerHTML =
    '<div class="clia-step">1. 用手机钉钉扫下面这段码，或在浏览器打开授权链接</div>' +
    '<div class="clia-code">' + esc(lg.code) + '</div>' +
    (link ? '<div style="text-align:center;margin:10px 0">' +
      '<a class="ap-btn" style="display:inline-block;text-decoration:none" href="' +
      esc(link) + '" target="_blank" rel="noopener">在钉钉中打开授权</a></div>' : '') +
    '<div class="clia-step">2. 授权完成后这个窗口会自动关闭</div>' +
    '<div class="hint" id="cliaWait">等待授权…（每 5 秒检查一次）</div>';
  if (CLIA.poll) clearInterval(CLIA.poll);
  CLIA.poll = setInterval(function () {
    if (!$('cliaBody')) { clearInterval(CLIA.poll); CLIA.poll = null; return; }
    api('/api/cli_auth').then(function (x) {
      if (x && x.login && (x.login.done || x.login.busy === false && x.login.done)) {
        clearInterval(CLIA.poll); CLIA.poll = null;
        cliaPaint({ state: x, login: x.login });
      }
    }).catch(function () {});
  }, 5000);
}

function cliaBoot() {
  cliaCheck();
  if (CLIA.timer) clearInterval(CLIA.timer);
  CLIA.timer = setInterval(cliaCheck, 30 * 60 * 1000);
}

function enterApp() {
  $('loginView').hidden = true;
  $('appView').hidden = false;
  updateChip();
  if (!window.__chipTimer) window.__chipTimer = setInterval(updateChip, 30000);
  var _w = document.getElementById('whoName');
  if (_w) _w.textContent = USER || '—';
  $('d1').value = today(); $('d2').value = today();
  $('pFrom').value = today(); $('pTo').value = today();
  // ★ 2026-10-18：原来 loadAccounts() 是前置串行 —— 首屏白白多等一个 RTT
  //   （CF 边缘国内响应 1~4 秒，等于白等 1~4 秒）。账号下拉和看板数据互不依赖，
  //   并行发出去，谁先回谁先渲染。
  // ★ 有缓存账号（localStorage）就并行发；首次访问（新域名 localStorage 为空）
  //   必须等 loadAccounts 回来拿到 ACCT，否则 metrics 不带 acct 参数、
  //   后端按 default 用户查 → 卡片一片空白。
  var _needAcct = !ACCT;
  var _accP = loadAccounts().catch(function (e) {
    $('heroState').textContent = '后端不可用：' + e.message;
  });
  // ★ 2026-12-21：前端访问只读服务器已有数据，不因为打开页面自动触发拉取/刷新平台
  if (_needAcct) {
    _accP.then(function () { loadState(); loadAll(); });
  } else {
    loadState(); loadAll();
  }
  cliaBoot();          // 钉钉 CLI 授权提醒（后台跑，不挡首屏）
  // ★ 进入看板就要显示同步条。
  //   原来 syncTick 只在【手动拉取】时才被调用，正常打开页面从不调用 ——
  //   于是 syncBar 一直带着 HTML 里的 hidden，同步条从来没出现过
  //   （用户反馈"看不到同步条"，而拉取后又能看到，才更迷惑）。
  // 顺带把「正在拉取的任务」也拉起来，用户能随时看到并取消。
  syncTick();
  pollPulling();
  // ★ 2026-12-05：初始化 首页/运营 视图（记住上次选择），并加载首页数据
  try {
    var _v = localStorage.getItem('fs_view') || 'home';
    setView(_v);
  } catch (e) { setView('home'); }
}

$('lgBtn').onclick = function () {
  var u = $('lgUser').value.trim(), p = $('lgPwd').value;
  if (!u || !p) { $('lgMsg').textContent = '请填账号和密码'; return; }
  if (MODE === 'setup') {
    if (p.length < 8) { $('lgMsg').textContent = '密码至少 8 位'; return; }
    if (p !== $('lgPwd2').value) { $('lgMsg').textContent = '两次密码不一致'; return; }
  }
  $('lgMsg').textContent = '处理中…';
  api('/api/auth/' + (MODE === 'setup' ? 'setup' : 'login'), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: u, password: p })
  }).then(function (j) {
    TOKEN = j.token; APIKEY = j.apiKey; USER = j.user;
    localStorage.setItem(LS_TOKEN, TOKEN);
    localStorage.setItem(LS_KEY, APIKEY);
    localStorage.setItem(LS_USER, USER);
    $('lgPwd').value = ''; $('lgPwd2').value = '';
    enterApp();
  }).catch(function (e) {
    var msg = String((e && e.message) || e);
    $('lgMsg').textContent = '✗ ' + msg;
    // ★ 网络类失败（不是账号密码错）→ 自动换另一条线路再试
    if (/Failed to fetch|NetworkError|abort|timeout|网络/i.test(msg)) tryOtherLine();
  });
};
/* 当前线路连不上时，自动换另一条（只换一次，换完重载） */
function tryOtherLine() {
  var isDirect = curLine() === 'direct';
  var other = isDirect ? CF_ORIGIN : DIRECT_HTTPS;
  var name = isDirect ? 'CF' : '直连';
  var el = $('lgMsg');
  if (el) el.textContent = '当前线路连不上，正在试' + name + '…';
  pingApi(other).then(function (ms) {
    if (ms == null) {
      if (el) el.textContent = '两条线路都连不上，请检查网络后重试';
      return;
    }
    var base = other;
    if (!isDirect && /pages\.dev$/.test(location.hostname)) base = '';
    try { localStorage.setItem(LS_API, base); } catch (e) {}
    try { sessionStorage.setItem('__lineAuto', isDirect ? 'cf' : 'direct'); } catch (e) {}
    if (el) el.textContent = '已切到' + name + '（' + fmtMs(ms) + '），正在重新加载…';
    setTimeout(function () { location.reload(); }, 800);
  });
}
/* ★ 2026-12-05：首页/运营 切换 */
(function () {
  var tabs = document.getElementById('viewTabs');
  if (!tabs) return;
  tabs.addEventListener('click', function (ev) {
    var b = ev.target.closest('button[data-view]');
    if (b) setView(b.getAttribute('data-view'));
  });
})();

$('lgCfg').onclick = function () {
  var v = prompt('接口地址（留空 = 同源）', API);
  if (v === null) return;
  API = v.trim();
  localStorage.setItem(LS_API, API);
  $('apiHint').textContent = '接口：' + (API || location.origin);
  LINE_PING = {};             // 手动改过地址，重新测速
  renderLineSpeed();
};

/* ── 日期区间 ─────────────────────────────────────────────────────── */
function computeRange() {
  if (S.quick === 'today') return [today(), today()];
  if (S.quick === 'yesterday') return [shift(-1), shift(-1)];
  if (S.quick === 'before') return [shift(-2), shift(-2)];
  return [S.from, S.to];
}

/* 趋势取数区间 —— 行内迷你图与趋势弹窗【共用这一份】。
 * · 区间模式：跟随用户选的区间
 * · 单日模式（今天/昨天/前天/选日期）：所在月月初 ~ 当天
 * ★ 2026-11-26 用户要求：「骑手趋势图不管是否选择单日，都要映射下面的趋势图表」。
 *   原来迷你图直接用 S.from~S.to，单日时就只有一个点，等于没有图。
 *   大趋势图一直是「整月」口径，这里跟它对齐，两处不再各算各的。 */
/* ★★ 2026-12-04（用户要求）：趋势图的时间跨度可选 —— 近七天 / 本月 / 近30天，
   默认【近30天】，且对【所有维度】生效（单量/人效/得分/准时率/妥投率/不满意/复合）。 */
var TSPAN = '30d';
try { var _tspan = localStorage.getItem('fs_tspan'); if (_tspan) TSPAN = _tspan; } catch (e) {}

function dadd(base, n) {
  var d = new Date((base || today()) + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' +
    ('0' + d.getDate()).slice(-2);
}

function trendRange() {
  var r = computeRange();
  var to = r[1] || today();
  var from;
  if (TSPAN === '7d') from = dadd(to, -6);
  else if (TSPAN === 'month') from = to.slice(0, 7) + '-01';
  else from = dadd(to, -29);                 // 默认：近 30 天（含当天）
  if (from > to) from = to;
  return [from, to];
}

/* 切换趋势时间跨度：同时刷新大趋势图（若开着）和所有行的迷你趋势图 */
function setTrendSpan(s) {
  if (!s || TSPAN === s) return;
  TSPAN = s;
  try { localStorage.setItem('fs_tspan', s); } catch (e) {}
  TREND.points = null;
  TREND.key = null;
  DIM.series = {};
  DIM.sig = '';
  renderTrendSpan();
  var box = trendBox();
  if (TREND.label && box && !box.hidden) openTrend(TREND.label);
  loadDimSeries(true);
}

/* 区间栏上的三档按钮高亮 */
function renderTrendSpan() {
  var box = $('trSpan');
  if (!box) return;
  Array.prototype.forEach.call(box.querySelectorAll('button'), function (b) {
    b.classList.toggle('on', b.getAttribute('data-span') === TSPAN);
  });
}

/* ── 指标卡 ───────────────────────────────────────────────────────── */
function card(k, v, u, d, mom, upIsGood) {
  // ★ mom = 环比昨日（罗盘 compareDayRate）。原来卡片只有静态数字，
  //   完全没有上下文 —— 看不出"掉了还是涨了"。数据本来就在罗盘接口里，搬上来零成本。
  // ★ upIsGood：涨是好事还是坏事。准时率涨=好，不满意率/复合时长涨=坏，
  //   同一套红绿会误导，所以按指标区分颜色。
  var m = '';
  if (mom != null && !isNaN(mom)) {
    var up = mom >= 0;
    var good = upIsGood == null ? true : (up ? upIsGood : !upIsGood);
    m = '<div class="mom ' + (good ? 'good' : 'bad') + '">环比 ' +
        (up ? '▲' : '▼') + Math.abs(mom * 100).toFixed(1) + '%</div>';
  }
  return '<div class="card"><div class="k">' + k + '</div><div class="v">' + v +
    (u ? '<span class="u">' + u + '</span>' : '') + '</div>' + m +
    (d ? '<div class="d">' + d + '</div>' : '') + '</div>';
}

// 罗盘环比缓存（/api/realtime 拉一次，按指标名索引）
var MOM = {};
function momOf(name) {
  for (var k in MOM) {
    if (k.indexOf(name) >= 0 && MOM[k] && MOM[k].dayRate != null) return MOM[k].dayRate;
  }
  return null;
}
/* 预取得分：用 /api/trend 的 dayNet 序列，顺带填卡片与趋势缓存。
 * /api/scoreboard 只在用户点开某行时才用（那时才需要该对象的完整月得分）。 */
/** 用 trend 缓存把得分填进行内明细（不再单独请求） */
function fillRowScore(key) {
  var row = LIST_ROWS[key];
  if (!row) return;
  row.score = { cur: curScoreFor(), month: monScoreFor() };
  var box = $('list').querySelector('.item[data-id="' + key + '"] .row3');
  if (box) box.innerHTML = detailGrid(row);
}

function prefetchScore(from, to) {
  // ★ from/to 可省略（点某行时只关心【当前对象】的得分，日期沿用当前区间）
  var r0 = computeRange();
  from = from || r0[0]; to = to || r0[1];
  var lv = S.level, key = S.key || '';
  // ★ 缓存只服务于【当前层级 + 当前对象】。切维度/切对象后旧的立刻作废，
  //   否则新维度还没算出来时会拿【上一个层级】的分数顶上，
  //   表现为「还没点明细就显示别的层级的数据」。
  if (CUR_SCORE.scope !== (lv + '|' + key)) {
    CUR_SCORE.cur = null; CUR_SCORE.month = null; CUR_SCORE.scope = '';
    if (TREND && TREND.key !== (lv + '|' + key)) TREND.points = null;   // 换层级才清空
  }
  var ym = from.slice(0, 7);
  // ★ 与 openTrend 用【同一个取数区间】，否则两处写进 TREND.points 的
  //   数据范围不同、key 又是同一个，谁后跑谁覆盖 —— 打开图表时
  //   拿到的可能是另一个范围的数据（7点 vs 30点），滑动也就触发不了。
  // ★ 2026-11-26：改用 trendRange()，与弹窗、行内迷你图三处完全一致。
  var m0 = trendRange()[0];
  var tkey = lv + '|' + key + '|' + m0 + '~' + to;
  var aq = ACCT ? 'acct=' + q(ACCT) + '&' : '';
  api('/api/trend?' + aq + 'level=' + q(lv) + '&key=' + q(key) + '&from=' + q(m0) + '&to=' + q(to))
    .then(function (j) {
      TREND.points = j.points || [];
      TREND.key = tkey;
      CUR_SCORE.cur = j.todayBigNet;
      CUR_SCORE.month = j.monthBigNet;
      CUR_SCORE.scope = lv + '|' + key;
      var hi = $('cards').querySelector('.tcard.hi');
      if (hi) {
        var v = hi.querySelector('.v'), cm = hi.querySelector('.cmp');
        if (v) v.textContent = j.todayBigNet == null ? '—' : Number(j.todayBigNet).toFixed(2);
        if (cm) cm.innerHTML = '<span>全月 ' + (j.monthBigNet == null ? '—' : Number(j.monthBigNet).toFixed(2)) + '</span>';
      }
    }).catch(function () {});
}

/* KPI 奖励 / 订单 / 单均奖励（整商 + 商圈片；站点与骑手层级平台不下发） */
var KPI = {};
function loadKpi(from, to) {
  var lv = S.level;
  // ★ 2026-11-14：站点层级也要走 —— 平台 KPI 只考核到商圈片，
  //   后端会返回该站点【所属商圈片】的值（带 viaDistrict 标注）。
  //   以前这里 `lv !== 'agency' && lv !== 'district'` 直接清空 KPI，
  //   切到站点后 KPI 三行凭空消失，看起来就是「不刷新」。
  if (lv !== 'agency' && lv !== 'district' && lv !== 'site') { KPI = {}; return; }
  // ★ 2026-11-14：记下发起时的 level+key，慢回来的旧响应直接丢弃 ——
  //   否则快速点两个站点时，前一个的 KPI 会盖掉后一个（看着像"数字不对"）。
  var _lv = lv, _sk = S.key || '';
  var aq = ACCT ? 'acct=' + q(ACCT) + '&' : '';
  api('/api/kpi_reward?' + aq + 'level=' + q(lv) + '&key=' + q(S.key || ''))
    .then(function (j) {
      if (S.level !== _lv || (S.key || '') !== _sk) return;
      KPI = {};
      (j.items || []).forEach(function (x) {
        KPI[x.level + '|' + x.key] = x;
      });
      /* ★ 2026-12-10（用户「这几个数据为什么不是最新的」）：
         KPI 是月累计、涨得慢，页面必须写清「这批数什么时候拉的」，
         否则无法区分「没更新」和「更新了但数就是这个」。 */
      KPI.at = j.pulledAt || '';
      renderCards(LAST_TOTAL || {});
    }).catch(function () {});
}

function kpiOf() {
  // 选中具体对象 → 取该对象那一行
  if (S.key) return KPI[S.level + '|' + S.key] || null;
  // 未选中：整商取 agency 行（它的 key 是 agencyId，不能用 'agency|' 精确匹配）
  if (S.level === 'agency') {
    var ks = Object.keys(KPI);
    for (var i = 0; i < ks.length; i++) {
      if (ks[i].indexOf('agency|') === 0) return KPI[ks[i]];
    }
  }
  return null;
}

function renderCards(t) {
  var mi = t.mealImpact || {}, sci = t.secondcallImpact || {};
  var t8d = '考核口径', dud = '复合超时时长 ÷ 有效完单';
  // ★ 只报【超时单数 + 比例】，不显示"若剔除后指标变动多少"——
  //   那个是推导值，含义绕而且看不出到底有多少单受影响。
  // ★★ 用户 2026-10-14：改成【分数】显示 ——
  //   分子 = 卡餐超时单，分母 = 卡餐单量（卡餐且妥投）；
  //   括号里是 (分子占比, 分母占比) —— 即两者各占【完单量】的比重，不是两者的比值。
  function lateTxt(imp) {
    if (!imp.orders) return '';
    var late = imp.late != null ? imp.late : 0;
    var den = imp.delivered != null ? imp.delivered : null;      // 卡餐/二呼 且妥投 = 单量
    var ns = imp.lateShare != null ? imp.lateShare + '%' : '—';  // 分子占比 = 超时单/完单量
    var ds = imp.share != null ? imp.share + '%' : '—';          // 分母占比 = 单量/完单量
    var frac = (den != null) ? (num(late) + '/' + num(den) + '单') : (num(late) + '单');
    return '超时 ' + frac + '(' + ns + ', ' + ds + ')';
  }
  if (mi.orders) {
    t8d += ' · 卡餐' + lateTxt(mi);
    dud += ' · 卡餐' + lateTxt(mi);
  }
  // ★ 二呼单：考核口径下【不记复合时长】，准时判定用骑手T（无 8 分钟缓冲）。
  if (sci.orders) {
    t8d += ' · 二呼' + lateTxt(sci);
    dud += ' · 二呼' + lateTxt(sci) + '（不计复合）';
  }
  // ★★★ 统一在一处显示：所选日期 / 全月 / 环比昨天，三行合一。
  //   数据全部本地运单自算（全月与前一天走同一条 _range_parts 路径，只是区间不同）。
  //   「得分 + 对比 + 环比」原本散在三个地方（明细展开区 / objScore / 罗盘），
  //   现在合并到顶部「当前对象」卡片。
  var mp = t.monthParts || {}, pv = t.prevParts || {};
  // ★★ 环比「今天」时改用【昨天同一时刻】做基准（用户 2026-10-06）。
  //   原因：今天还没过完 —— 10-06 13:07 实测
  //       今天 1,931 vs 昨天全天 6,007 → -67.9%  ← 假的暴跌
  //       今天 1,931 vs 昨天同期 1,809 →  +6.7%  ← 真实
  //   昨天同期数由后端按 finished_at 切到"当前时刻"算出（sameTimeOrders）。
  //   同理，环比的"基准值"显示也要用同期，否则左边显示昨天全天、右边标同期，不一致。
  var pvSame = (pv && pv.sameTime);
  var pvSt = (pv && pv.sameTimeParts) || {};
  var sameUsable = pvSame && pvSt && Object.keys(pvSt).length > 0 && pvSt.orders != null;      // 昨天同一时刻的各指标
  // ★ 选今天时，除出勤外全部改用【昨天同期】做基准（用户 2026-10-06）。
  //   实测"截至此刻 vs 全天"的偏差：完单 -68.5% / 人效 -68.1% /
  //   单均复合 -6.00s / T8准时率 +1.79pp / 完全妥投 0.01pp。
  //   完单与人效偏差极大（今天才跑了一半），必须同期。
  //   【出勤骑手数不同期】—— 骑手早在线，偏差仅 1.4%，
  //   拿它当基准只会给一个本来稳定的数字平添误差。
  function pvV(v, same) {
    return (pvSame && same != null) ? same : v;
  }
  var pvOrders = pv ? pvV(pv.orders, pvSt.orders) : null;
  // monthLabel: 覆盖第二栏的标签文字。默认「全月」，
  //   像完单量这格显示的是【日均】时，写「全月日均」才不会让人误读成月累计。
  function cell(label, cur, month, prev, kind, hint, monthLabel) {
    var f = function (v) {
      if (v == null) return '—';
      if (kind === 'num') return num(v);
      if (kind === 'score') return v == null ? '—' : Number(v).toFixed(2);
      if (kind === 'money') return v == null ? '—' : Number(v).toLocaleString('zh-CN',
        { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      if (kind === 'int') return v == null ? '—' : num(Math.round(v));
      if (kind === 'sec') return Number(Number(v).toFixed(2)) + 's';
      return pct(v, kind === 'rate3' ? 3 : 2);
    };
    var d = '';
    if (cur != null && prev != null && prev !== 0) {
      var diff, txt, upIsGood;
      if (kind === 'num') {
        diff = (cur - prev) / Math.abs(prev) * 100;
        txt = (diff > 0 ? '+' : '') + diff.toFixed(1) + '%';
        upIsGood = label.indexOf('满意') < 0;
      } else if (kind === 'sec') {
        diff = cur - prev;
        txt = (diff > 0 ? '+' : '') + Number(diff.toFixed(2)) + 's';
        upIsGood = false;
      } else {
        diff = (cur - prev) * 100;
        txt = (diff > 0 ? '+' : '') + diff.toFixed(2) + 'pp';
        upIsGood = label.indexOf('满意') < 0;
      }
      var good = diff >= 0 ? upIsGood : !upIsGood;
      d = '<span class="dl ' + (good ? 'good' : 'bad') + '">' + txt + '</span>';
    }
    /* ★★ 2026-12-15 改版 v2：口径/诊断说明（「考核口径 · 卡餐超时 43/368单…」）
       不再铺在卡片正文里 —— 手机上又小又灰还占两三行。
       收进标题旁的 ⓘ，点一下才弹出来。 */
    return '<div class="tcard' + (label.indexOf('大网质量得分') === 0 ? ' hi' : '') +
      '" data-trend="' + esc(label) + '" title="点击查看整月趋势">' +
      '<div class="k">' + esc(label) +
      (hint ? '<i class="ci" data-hint="' + esc(hint) + '">i</i>' : '') + '</div>' +
      '<div class="v">' + f(cur) + '</div>' +
      '<div class="cmp"><span>' + (monthLabel || '全月') + ' ' + f(month) + '</span>' + d + '</div>' +
    '</div>';
  }

  var c = [
    cell('大网质量得分', t.bigNet != null ? t.bigNet : curScoreFor(),
      t.monthBigNet != null ? t.monthBigNet : monScoreFor(), null, 'score'),
    // ★ 全月显示【日均订单】而非月累计（用户 2026-10-06）。
    //   左边是单日 1,692、右边是月累计 29,975 —— 日 vs 月放一起没法比。
    //   环比昨天那栏同理：prevDays 绝大多数是 1，日均=原值，
    //   但若昨天那天无数据（days=0）就不显示，避免除零/误导。
    //   单日区间时 ordersDailyAvg === orders，显示完全不变。
    cell('完单量', t.orders,
      mp.ordersDailyAvg != null ? mp.ordersDailyAvg : mp.orders,
      pvOrders,
      'num', '全月为日均', '全月日均'),
    // ★ 多天区间显示【日均】出勤（累计 ÷ 有数据天数），单日区间等于当天人数。
    //   人效仍用累计出勤做分母，两者等价：总订单/累计出勤 = (订单/天)/(出勤/天)。
    cell('出勤骑手数', t.attendRiders, mp.attendRiders, pv.attendRiders, 'num',
      '按天去重后跨天累加 ÷ 天数', '全月日均'),
    cell('人效', t.efficiency, mp.efficiency, pvV(pv.efficiency, pvSt.efficiency),
      'num', '完单 ÷ 出勤（当前选今天时按昨日同期）'),
    cell('完全妥投率', t.likt, mp.likt, pvV(pv.likt, pvSt.likt), null,
      '考核口径' + (sameUsable ? ' · 环比按昨日同期' : (pvSame ? ' · 环比为昨日全天（同期数据缺失）' : ''))),
    cell('预测T8准时率', t.t8, mp.ontime, pvV(pv.ontime, pvSt.t8), null,
      t8d + (sameUsable ? ' · 环比按昨日同期' : (pvSame ? ' · 环比为昨日全天（同期数据缺失）' : ''))),
    cell('单均复合时长', t.duration, mp.dur, pvV(pv.dur, pvSt.duration), 'sec',
      '有效完单' + (sameUsable ? ' · 环比按昨日同期' : (pvSame ? ' · 环比为昨日全天（同期数据缺失）' : ''))),
    cell('非时效不满意率', t.dissat, mp.dissat, pv.dissat, 'rate3', '差评×5+投诉×5+索赔×1')
  ];
  // ★ 标明这排数字是"谁"的 —— 否则点了站点，卡片数字变了却看不出在讲哪个站点。
  var scope = (S.level === 'agency') ? '整商（全部商圈片）'
            : S.key ? (S.keyName || S.key)
            : ({ district: '商圈片（UB考核单位）' })[S.level] || '全部';
  // KPI 奖励三行（仅整商/商圈片）
  var kk = kpiOf();
  var kpiCells = '';
  if (kk) {
    function money(v) {
      return v == null ? '—' : Number(v).toLocaleString('zh-CN',
        { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    // ★ KPI 是【当月结算口径】的数据，本身就是月的累计值，
    //   所以"所选日期"和"全月"是同一个数（不存在日/月的区别）。
    //   原来 month/prev 都传 null → 三栏永远显示「全月 —」，看起来像没数据。
    // ★ 站点层级显示的是【所属商圈片】的考核值 —— 必须写出来，
    //   否则会以为平台真有站点级 KPI 结算。
    var kpiScope = S.level === 'agency' ? '整商'
      : (kk.viaDistrict ? ('所属商圈片：' + kk.viaDistrict) : '商圈片');
    /* 拉取时间：updated_at 是服务器 UTC 的 ISO 串，转成 HH:MM（+8）给人看 */
    var _pulled = '';
    if (KPI.at) {
      try {
        var _pd = new Date(String(KPI.at).replace(' ', 'T') + 'Z');
        _pulled = ' · ' + ('0' + _pd.getHours()).slice(-2) + ':' +
          ('0' + _pd.getMinutes()).slice(-2) + ' 拉取';
      } catch (e) { _pulled = ''; }
    }
    kpiScope += _pulled;
    kpiCells =
      cell('KPI奖励(元)', kk.reward, kk.reward, null, 'money',
           '考核方案结算 · ' + kpiScope) +
      cell('订单(大网接单)', kk.orders, kk.orders, null, 'int', '单均奖励的分母') +
      cell('单均奖励(元/单)', kk.perOrder, kk.perOrder, null, 'money',
           'KPI奖励 ÷ 订单');
  }
  // ★ 月度指标只统计 T-1 及之前（今日 T0 还在跑，数据不完整）。
  //   必须写明截止日，否则用户看到「全月」数字对不上今天，会以为漏算了。
  var thru = mp && mp.through === 'T-1'
    ? '<span class="wtag">全月截至 T-1（今日未完）</span>' : '';
  // ★ 哪些格按同期比、哪些不按（依据实测"截至此刻 vs 全天"的偏差）：
  //     完单量    -68.5%   → 同期（偏差极大，今天才跑一半）
  //     人效      -68.1%   → 同期（同分子逻辑）
  //     单均复合   -6.00s   → 同期（白天以短单为主）
  //     T8准时率  +1.79pp  → 同期（下午高峰更易超时）
  //     完全妥投率  0.01pp  → 同期（偏差极小，同期后仍一致，不引入误差）
  //     出勤骑手数 -1.4%    → 【不同期】骑手早在线，同期化只添噪声
  //   为什么不因"判责口径不同"而全部拒绝：口径差异是纵向的（T0 vs T-1），
  //   同期化消除的是横向的时间窗口偏差（今天半场 vs 昨天全天），后者大得多。
  // ★ 只有【同期数据真的拿到了】才敢写"已按昨日同期"——
  //   sameTimeParts 为 null 时前端会退回昨天全天，若文案还写"已按同期"，
  //   用户就会把 -30.6% 的假暴跌当成业务结论。数据缺失必须说出来。
  if (sameUsable) {
    thru += '<span class="wtag" title="今天还没过完，完单/人效/准时率/复合时长均与昨天同一时刻相比，'
      + '避免把今天进度落后误读成业务变差；出勤骑手数例外（骑手早在线，偏差仅约 1.4%，同期化反而添噪）">'
      + '环比已按昨日同期（出勤除外）</span>';
  } else if (pvSame) {
    thru += '<span class="wtag wtag-warn" title="同一时刻的切片数据没有取到，当前环比仍显示昨日全天做基准">'
      + '⚠ 同期数据缺失（环比为昨日全天）</span>';
  }
  $('cards').innerHTML = '<div class="cardScope">当前对象：<b>' + esc(scope) + '</b>' +
    '<span class="hint">　每格＝所选日期 · 全月 · 环比昨天　· 点卡片看整月趋势</span>' + thru + '</div>' +
    c.join('') + kpiCells;
  // ★ 点任一卡片 → 展开该指标的整月趋势（四层级通用）
  Array.prototype.forEach.call($('cards').querySelectorAll('[data-trend]'), function (el) {
    el.onclick = function () { openTrend(el.getAttribute('data-trend')); };
  });
  Array.prototype.forEach.call($('cards').querySelectorAll('.ci'), function (el) {
    el.onclick = function (ev) {
      ev.stopPropagation();                       // 别把点击冒泡成「打开趋势」
      toast(el.getAttribute('data-hint') || '', 3600);
    };
  });
}

/* ── 得分（按商圈片）──────────────────────────────────────────────── */
var SB = { districts: [], sel: null };
var LIST_ROWS = {};   // 行 id → 行数据（objScore 回写分数时要用）
// ★ 必须带 scope：记录这份得分属于【哪个层级 + 哪个对象】。
//   否则切到商圈片/站点时，该维度得分还没回来，就会拿【整商的缓存】顶上，
//   看起来像"数据出来了"，实际是别的层级的数字（用户反馈「没点明细就显示整商缓存」）。
var CUR_SCORE = { cur: null, month: null, scope: '' };
function scoreScope() { return S.level + '|' + (S.key || ''); }
function curScoreFor() {
  return CUR_SCORE.scope === scoreScope() ? CUR_SCORE.cur : null;
}
function monScoreFor() {
  return CUR_SCORE.scope === scoreScope() ? CUR_SCORE.month : null;
}
var LAST_TOTAL = {};
var SUPPRESS_AUTO = false;  // 保留字段（已无「返回全量」交互）
function fmt1(v) { return v == null ? '—' : Number(v).toFixed(1); }

/* ⚠️ 本函数当前【没有调用方】—— 全月得分板（#scorePanel）已隐藏，
   得分改在列表每行内联显示。保留代码是为了万一要恢复面板。

   ★★ 若要恢复它，记得【后端已经不再默认返回逐日明细】了：
       drawChart 读的 d.series 现在是空数组（后端为了省流量，
       默认不带 series，177 个对象能省 600KB+）。
       恢复面板时要改成请求 /api/scoreboard?series=1，
       否则图表会是空白的 —— 而页面不会报任何错。 */
function renderScoreBoard(j) {
  SB.districts = j.districts || [];
  if (!SB.districts.length) {
    $('sbSummary').innerHTML = '<div class="empty">该月暂无数据（先去 ⚙ 拉取）</div>';
    $('sbChart').innerHTML = ''; $('sbLegend').innerHTML = '';
    $('scoreHint').textContent = '';
    return;
  }
  if (!SB.sel || !SB.districts.some(function (d) { return d.id === SB.sel; })) SB.sel = SB.districts[0].id;

  var M4 = ['likt', 'ontime', 'dissat', 'dur'];
  function pctOrNum(k, v) {
    if (v == null) return '—';
    return (k === 'dur') ? (Number(v).toFixed(2)) : (v * 100).toFixed(k === 'dissat' ? 3 : 2) + '%';
  }
  function block(title, obj) {
    if (!obj) return '<div class="sb-sec">' + title + '</div><div class="sb-none">暂无数据</div>';
    var h = '<div class="sb-sec">' + title + '</div><div class="sb-grid">';
    M4.forEach(function (k) {
      var m = (obj.metrics || {})[k] || {};
      h += '<div class="sb-cell"><div class="k">' + esc(m.label || k) + '</div>' +
        '<div class="row2"><span class="val">' + pctOrNum(k, m.value) + '</span>' +
        '<span class="sc ' + scoreCls(m.score) + '">' + (m.score == null ? '—' : Number(m.score).toFixed(2)) + '</span></div></div>';
    });
    return h + '</div>';
  }

  $('sbSummary').innerHTML = SB.districts.map(function (d) {
    var m = d.month || {}, t = d.today;
    return '<div class="sb-card' + (d.id === SB.sel ? ' on' : '') + '" data-id="' + esc(d.id) + '">' +
      '<div class="sb-name">' + esc(d.name) + ' <span class="badge">' + d.days + '天</span></div>' +
      '<div class="sb-head">' +
        '<div class="sb-h"><div class="k">' + scoreLabel() +
          ' <span class="wtag">未判责·仅供参考</span></div>' +
        '<div class="v ' + scoreCls(t && t.dayNet) + '">' +
          ((t && t.dayNet != null) ? Number(t.dayNet).toFixed(2) : '—') + '</div>' +
          '<div class="k2">' + (t ? ('完单 ' + num(t.orders) + ' · 出勤 ' + num(t.attend) +
            ' · 人效 ' + (t.efficiency == null ? '—' : t.efficiency)) : '当日无数据') + '</div></div>' +
        '<div class="sb-h"><div class="k">全月得分</div><div class="v ' + scoreCls(m.bigNet) + '">' +
          (m.bigNet != null ? Number(m.bigNet).toFixed(2) : '—') + '</div>' +
          '<div class="k2">' + (j.from + ' ~ ' + j.to) + '</div></div>' +
      '</div>' +
      block('今日（' + (t ? t.date.slice(5) : '—') + '）', t) +
      block('全月', m) +
      '</div>';
  }).join('');
  Array.prototype.forEach.call($('sbSummary').querySelectorAll('.sb-card'), function (el) {
    el.onclick = function () { SB.sel = el.getAttribute('data-id'); renderScoreBoard(j); loadAbn(); };
  });

  $('scoreHint').textContent = '（本表恒为整月，不受顶部日期区间影响；今日数据来自运单分页，全月来自 T-1 考核明细）';
  drawChart();
}

function loadCompare() {
  api('/api/compare' + (ACCT ? ('?acct=' + q(ACCT)) : '')).then(function (j) {
    var c = j.compare;
    if (!c) { $('cmpBox').hidden = true; return; }
    var rows = Object.keys(c).map(function (k) {
      var n = c[k][0], same = c[k][1], diff = c[k][2];
      var rate = n ? (100 * same / n) : 0;
      return '<tr><td>' + esc((j.labels || {})[k] || k) + '</td><td>' + num(n) + '</td>' +
        '<td class="' + (rate >= 99 ? 'g' : rate >= 90 ? '' : 'r') + '"><b>' + rate.toFixed(1) + '%</b></td>' +
        '<td>' + num(diff) + '</td></tr>';
    }).join('');
    $('cmpBox').hidden = false;
    $('cmpMeta').textContent = j.from + ' ~ ' + j.to + ' · 比对于 ' + (j.at || '').replace('T', ' ');
    $('cmpTbl').innerHTML = '<thead><tr><th>字段</th><th>可比对</th><th>一致率</th><th>不一致</th></tr></thead><tbody>' + rows + '</tbody>';
  }).catch(function () { $('cmpBox').hidden = true; });
}

function drawChart() {
  var d = SB.districts.filter(function (x) { return x.id === SB.sel; })[0];
  if (!d || !d.series || !d.series.length) { $('sbChart').innerHTML = ''; $('sbLegend').innerHTML = ''; return; }
  var rows = d.series;
  // 同趋势图：容器宽与点数所需宽取大者，宽屏铺满、窄屏才滚动
  var sbAvail = Math.max(320, (($('sbChart') || {}).clientWidth || 360) - 2);
  var W = Math.max(sbAvail, rows.length * 42 + 90), H = 190;
  // 顶部留白加大：主线数值标签画在点上方，最高点也要留得住
  var pad = { l: 34, r: 10, t: 20, b: 24 };
  var iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
  var SER = [
    { k: 'dayNet', c: '#1f6feb', w: 2.4, dash: '', name: '大网质量得分' },
    { k: 'likt_score', c: '#12855a', w: 1.4, dash: '5 3', name: '妥投得分' },
    { k: 'ontime_score', c: '#b7791f', w: 1.4, dash: '5 3', name: '准时得分' },
    { k: 'dissat_score', c: '#c9362b', w: 1.4, dash: '5 3', name: '不满意得分' },
  ];
  var X = function (i) { return pad.l + (rows.length === 1 ? iw / 2 : iw * i / (rows.length - 1)); };
  var Y = function (v) { return pad.t + ih * (1 - Math.max(0, Math.min(100, v)) / 100); };
  var out = ['<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '">'];
  var sby = [];
  [0, 20, 40, 60, 80, 100].forEach(function (g) {
    out.push('<line x1="' + pad.l + '" y1="' + Y(g) + '" x2="' + (W - pad.r) + '" y2="' + Y(g) +
      '" stroke="#eef1f6" stroke-width="1"/>');
    // 刻度文字进左侧固定 SVG（SVG 内才能保持和原来一致的字号/字重）
    out.push('<text x="' + (pad.l - 4) + '" y="' + Y(g) + '" font-size="9" ' +
      'dominant-baseline="middle" fill="#9aa3af" text-anchor="end">' + g + '</text>');
  });
  rows.forEach(function (r, i) {
    var da = (i === 0) ? 'start' : (i === rows.length - 1) ? 'end' : 'middle';
    out.push('<text x="' + X(i) + '" y="' + (H - 7) + '" font-size="9" fill="#9aa3af" text-anchor="' + da + '">' +
      r.date.slice(5) + '</text>');
  });
  SER.forEach(function (sr) {
    var pts = [];
    rows.forEach(function (r, i) { if (r[sr.k] != null) pts.push(X(i) + ',' + Y(r[sr.k])); });
    if (pts.length > 1) {
      out.push('<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + sr.c +
        '" stroke-width="' + sr.w + '"' + (sr.dash ? ' stroke-dasharray="' + sr.dash + '"' : '') + '/>');
    }
    rows.forEach(function (r, i) {
      if (r[sr.k] == null) return;
      out.push('<circle cx="' + X(i) + '" cy="' + Y(r[sr.k]) + '" r="' + (sr.dash ? 1.8 : 2.6) +
        '" fill="' + sr.c + '"><title>' + r.date + ' ' + sr.name + ' ' + fmt1(r[sr.k]) + '</title></circle>');
      // ★ 2026-10-27（用户要求）：每个日期的顶点都标数值（只标主线，4 条线全标会糊）
      if (!sr.dash) {
        var lab = fmt1(r[sr.k]);
        var lx2 = X(i), anc = 'middle';
        if (i === 0) { anc = 'start'; lx2 = Math.max(lx2, pad.l); }
        else if (i === rows.length - 1) { anc = 'end'; lx2 = Math.min(lx2, W - pad.r); }
        out.push('<text x="' + lx2 + '" y="' + (Y(r[sr.k]) - 6) + '" font-size="9" fill="' + sr.c +
          '" text-anchor="' + anc + '" font-weight="600" stroke="#fff" stroke-width="2.4" ' +
          'paint-order="stroke">' + lab + '</text>');
      }
    });
  });
  out.push('</svg>');
  var sbHost = $('sbChart');
  // 全屏 / 导出 两枚按钮
  sbHost.innerHTML = out.join('');
  $('sbLegend').innerHTML = SER.map(function (sr) {
    return '<span><i style="background:' + sr.c + '"></i>' + sr.name + '</span>';
  }).join('');
}

var LVL_NAME = { agency: '整商', district: '商圈片（UB考核单位）', site: '站点', rider: '骑手' };

/* 考核得分现在挂在列表下方（旧的全月得分板已隐藏）。
   保留这个函数名给 loadAll 调用，内部转给 loadObjScore。 */
function loadScore() {
  $('scorePanel').hidden = true;
  // ★ 得分已由 prefetchScore（/api/trend，~60ms）负责，不再在这里跑
  //   /api/scoreboard —— 它要逐日按场景算，慢一个数量级，
  //   而且会和 prefetchScore 抢同一格，造成闪烁/来回覆盖。
}

/* ── 点开某一行：在列表下方显示该对象的考核得分 ─────────────────────
   ★ 明细与考核得分合成一个模块：列表在上，得分在下。
     得分直接复用 /api/scoreboard（level/key 与当前一致）。 */
/* 拉某对象的考核得分 → 回写进该行的卡片（分数已并入数据卡片，不再单独渲染面板） */
function loadObjScore(el) {
  var key = S.key || (el ? el.getAttribute('data-id') : '');
  var lv = S.level;
  if (!key) return;
  var r = computeRange();
  var day = r[0] || today();
  var dayTo = r[1] || day;
  var aq = ACCT ? 'acct=' + q(ACCT) + '&' : '';
  api('/api/scoreboard?' + aq + 'month=' + q(day.slice(0, 7)) + '&day=' + q(day) +
      '&from=' + q(day) + '&to=' + q(dayTo) +
      '&level=' + q(lv) + '&key=' + q(key))
    .then(function (j) {
      var d = (j.districts || [])[0];
      if (!d) return;
      // ★ 得分有两套值，不能混用：
//     所选日期得分 = d.today.dayNet   （当日四项加权 + 过程项 15）
//     全月得分     = d.month.bigNet  （全月四项加权 + 过程项 15）
//   之前 cur 和 month 都取了 d.month.bigNet → 两格显示同一个数。
var dayS = scoreOfRow(d);
var monS = (d.month || {}).bigNet;
CUR_SCORE.cur = dayS; CUR_SCORE.month = monS;
      // ★ 得分写回行数据并重绘这一行
      var row = LIST_ROWS[key];
      if (row) {
        row.score = { cur: dayS, month: monS };
        var itemEl = $('list').querySelector('.item[data-id="' + key + '"]');
        if (itemEl) {
          var box = itemEl.querySelector('.row3');
          if (box) box.innerHTML = detailGrid(row);
          // ★ 六格里的「得分」也要跟着更新！
          //   只改 row3 的话，.row2 里的得分格永远是渲染时的旧值（多半是 —），
          //   因为得分是异步回来的（objScore），列表早画完了。
          var sc = itemEl.querySelector('.row2 .sc-cell b');
          if (sc) sc.textContent = dayS == null ? '\u2014' : Number(dayS).toFixed(2);
        }
      }
      // ★ 同时【原地更新顶部卡片的「大网质量得分」格】。
      //   得分只来自 /api/scoreboard，/api/metrics 的 total 里没有这个字段，
      //   所以 loadCards 渲染时只能显示「—」，必须等得分回来再补。
      //   用原地改 textContent 而不是 renderCards() 重渲，避免整排卡片闪烁 + 重复请求。
      var hi = $('cards').querySelector('.tcard.hi');
      if (hi) {
        var v = hi.querySelector('.v'), cm = hi.querySelector('.cmp');
        if (v) v.textContent = dayS == null ? '—' : Number(dayS).toFixed(2);
        if (cm) cm.innerHTML = '<span>全月 ' + (monS == null ? '—' : Number(monS).toFixed(2)) + '</span>';
      }
    })
    .catch(function () { /* 得分取不到就只显示数据，不打断 */ });
}

var SB_W = { likt: 0.2, ontime: 0.3, dissat: 0.2, dur: 0.15 };

function objScoreHtml(d, j) {
  var M4 = ['likt', 'ontime', 'dissat', 'dur'];
  function fmt(k, v) {
    if (v == null) return '—';
    return (k === 'dur') ? Number(v).toFixed(2) : (v * 100).toFixed(k === 'dissat' ? 3 : 2) + '%';
  }
  var m = d.month || {}, t = d.today;
  // ★ 分层可信度提示：T0 平台还没出日考核（天气层按 normal 保守兜底），
  //   T-1 及更早若查不到则说明该日数据没拉全。两种都要标出来。
  var est = (j.estimated || []), unl = (j.unlabeled || []);
  var warn = '';
  if (est.length) warn += '<div class="os-warn">⚠ ' + est.map(function(x){return x.slice(5);}).join('、') +
    ' 为当天，平台尚未出场景分层，天气按正常天保守估算</div>';
  if (unl.length) warn += '<div class="os-warn err">⚠ ' + unl.map(function(x){return x.slice(5);}).join('、') +
    ' 缺场景分层（该日数据可能没拉全）</div>';
  function block(title, obj, sub) {
    if (!obj) return '<div class="os-sec">' + title + '</div><div class="os-none">暂无数据</div>';
    var h = '<div class="os-sec">' + title +
      (sub ? ' <span class="hint">' + sub + '</span>' : '') + '</div><div class="os-grid">';
    M4.forEach(function (k) {
      var mm = (obj.metrics || {})[k] || {};
      h += '<div class="os-cell"><div class="k">' + esc(mm.label || k) + '</div>' +
        '<div class="r2"><span class="val">' + fmt(k, mm.value) + '</span>' +
        '<span class="sc ' + scoreCls(mm.score) + '">' +
        // ★ 得分统一【两位小数】——原来子项 toFixed(1)、总分 toFixed(2) 不一致，
        //   子项截断后四项相加对不上总分（用户看着别扭，也无法验算）。
        (mm.score == null ? '—' : Number(mm.score).toFixed(2)) + '</span></div></div>';
    });
    return h + '</div>';
  }
  return '<div class="os-head">' +
      '<div class="os-nm">' + esc(d.name) + ' <span class="badge">' + d.days + '天</span></div>' +
      '<div class="os-tot"><span class="k">全月大网质量得分</span><b class="' + scoreCls(m.bigNet) + '">' +
        (m.bigNet != null ? Number(m.bigNet).toFixed(2) : '—') + '</b></div>' +
    '</div>' +
    block('全月（' + (j.from || '') + ' ~ ' + (j.to || '') + '）', m) +
    // ★ 去掉「今日」那组：它跟顶部指标卡逐字相同，是重复信息，白占一屏。
    //   月度四指标 + 总分才是真正的新信息（考核已判责）。
    //   要看今日就切日期区间到「今天」，顶部指标卡就是它。
    (d.scene ? '<div class="os-warn">场景分层：' + esc(d.scene) + '</div>' : '');
}
/* ── 异常单明细（点标签弹窗看具体运单）── */
var ABN = { counts: null, scope: null };
var ABN_LABEL = {
  undelivered: '未妥投', logi_cancel: '物流责取消', late: '非准时（超时）',
  highpay_miss: '高笔单非准时', bad: '差评', complaint: '投诉', claim: '索赔',
  early: '提前点送达', meal: '卡餐/出餐慢', timeout: '复合超时'
};

function abnScope() {
  if (S.level === 'site' || S.level === 'rider') return { level: S.level, key: S.key };
  if (S.level === 'district') return { level: 'district', key: SB.sel };
  return { level: 'agency', key: '' };
}

function loadAbn() {
  var sc = abnScope();
  var r = computeRange();
  var d1 = r[0] || today(), d2 = r[1] || d1;
  ABN.scope = { level: sc.level, key: sc.key, from: d1, to: d2 };
  var aq = ACCT ? 'acct=' + q(ACCT) + '&' : '';
  $('abnWrap').hidden = false;
  $('abnBar').innerHTML = '<span class="hint">加载中…</span>';
  api('/api/orders?' + aq + 'level=' + q(sc.level) + '&key=' + q(sc.key || '') +
      '&from=' + d1 + '&to=' + d2)
    .then(function (j) { ABN.counts = j.counts || {}; renderAbn(); })
    .catch(function () { $('abnWrap').hidden = true; });
}

function renderAbn() {
  var c = ABN.counts || {};
  $('abnBar').innerHTML = Object.keys(ABN_LABEL).map(function (k) {
    var n = c[k] || 0;
    return '<button class="abnchip' + (n ? '' : ' zero') + '" data-f="' + k + '"' +
      (n ? '' : ' disabled') + '>' + ABN_LABEL[k] + ' <b>' + num(n) + '</b></button>';
  }).join('');
  Array.prototype.forEach.call($('abnBar').querySelectorAll('.abnchip'), function (b) {
    b.onclick = function () { openAbn(b.getAttribute('data-f')); };
  });
}

function openAbn(flag) {
  var s = ABN.scope; if (!s) return;
  var aq = ACCT ? 'acct=' + q(ACCT) + '&' : '';
  $('abnTitle').textContent = (ABN_LABEL[flag] || flag) + ' · 明细';
  $('abnMeta').textContent = '加载中…';
  $('abnTbl').innerHTML = '<tbody><tr><td colspan="9">' + modalSkel(6) + '</td></tr></tbody>';
  $('abnMore').textContent = '';
  $('abnModal').hidden = false;
  api('/api/orders?' + aq + 'level=' + q(s.level) + '&key=' + q(s.key || '') +
      '&from=' + s.from + '&to=' + s.to + '&flag=' + q(flag) + '&limit=500')
    .then(function (j) {
      var rows = j.rows || [], tot = (j.counts || {})[flag] || 0;
      $('abnMeta').textContent = j.from + ' ~ ' + j.to + ' · 命中 ' + num(tot) + ' 单';
      if (!rows.length) { $('abnTbl').innerHTML = '<tbody><tr><td>无数据</td></tr></tbody>'; return; }
      var th = '<thead><tr><th>日期</th><th>运单ID</th><th>站点</th><th>骑手</th>' +
        '<th>超时类型</th><th>超时秒</th><th>复合秒</th><th>状态</th></tr></thead>';
      var tb = rows.map(function (r) {
        return '<tr><td>' + esc(String(r.date).slice(5)) + '</td>' +
          '<td class="mono">' + esc(String(r.waybill_id || '')) + '</td>' +
          '<td>' + esc(r.site_name || '') + '</td>' +
          '<td>' + esc(r.rider_name || '') + '</td>' +
          '<td>' + esc(r.overtime_type || '—') + '</td>' +
          '<td>' + (r.overtime_sec == null ? '—' : Number(r.overtime_sec).toFixed(0)) + '</td>' +
          '<td>' + (r.composite_sec == null ? '—' : Number(r.composite_sec).toFixed(0)) + '</td>' +
          '<td>' + (r.is_delivered ? '已妥投' : '未妥投') + '</td></tr>';
      }).join('');
      $('abnTbl').innerHTML = th + '<tbody>' + tb + '</tbody>';
      if (rows.length < tot) $('abnMore').textContent = '共 ' + num(tot) + ' 单，只展示前 ' + rows.length + ' 单';
    })
    .catch(function (e) { $('abnMeta').textContent = '加载失败：' + e.message; });
}

/* ── 对象列表 ─────────────────────────────────────────────────────── *//* ── 数据卡片：所选日期 / 全月 / 环比昨天 三行合一 ────────────────
 * 撤销上一版的「本月红字段独立分组 + 分数内嵌」做法，改为每个指标一格、
 * 格内三行对照：所选日期、全月平均、环比昨天。
 * 全部数据由【本地运单】自算：站点级能算出商圈片（按订单比例加权），
 * 环比一律用所选日期 vs 前一天，不用平台罗盘的现成字段，维度更灵活。
 */
/* 明细展开区：得分 + 分子分母 + 【该骑手的整月趋势图】。
 * 所选日期 / 全月 / 环比 的三行对比已移到顶部「当前对象」卡片，
 * 这里不再重复 —— 同一个数字在两个地方出现，看着就乱。
 * ★ 2026-11-26（用户要求）：把下面那个大趋势图塞进展开行，
 *   并且跟着「显示维度」切换，不再只画一个看不出走势的迷你图。 */
function detailGrid(r) {
  var p = r.parts || {}, sc = r.score || {};
  function kv(k, v) { return '<div class="kv"><span>' + k + '</span><b>' + v + '</b></div>'; }
  var g = [];
  if (sc.cur != null || sc.month != null) {
    g.push(kv('得分·所选日期', sc.cur == null ? '—' : Number(sc.cur).toFixed(2)));
    g.push(kv('得分·全月', sc.month == null ? '—' : Number(sc.month).toFixed(2)));
  }
  g.push(kv('妥投 分子/分母', num(p.likt_n) + ' / ' + num(p.likt_d)));
  g.push(kv('准时 分子/分母', num(p.ont_n) + ' / ' + num(p.ont_d)));
  g.push(kv('不满意 分子/分母', num(p.dis_n) + ' / ' + num(p.dis_d)));
  g.push(kv('复合 合计/完单', num(p.dur_n) + ' / ' + num(p.dur_d)));
  return '<div class="deepGrid">' + g.join('') + '</div>' +
         '<div class="deepTrend" data-id="' + esc(r.id) + '">' + bigTrendSvg(r.id) + '</div>';
}

/* 秒值格式化（fv('sec') 不处理 null，这里补一个安全版） */
function secVal(v) {
  return v == null ? '—' : Number(Number(v).toFixed(2)) + 's';
}

/* ★ 导出当前列表为 CSV（用户 2026-10-06）。
 * 导出的是【当前筛选 + 排序后的完整结果】，不是屏幕上这 200 行 ——
 * 骑手有 143 人时如果只导 200 行就正好全了，但换个大单量就会静默少数据。
 * 用 BOM + CRLF：Excel 打开中文不乱码。
 */
function exportCsv(rows) {
  var tip = $('progText');
  if (!rows || !rows.length) { if (tip) tip.textContent = '没有可导出的数据'; return; }
  var head = ['排名', '骑手', '站点', '完单', '得分', '出勤', '人效',
              '完全妥投率', 'T8准时率', '单均复合时长(s)', '不满意率',
              '妥投分子', '妥投分母', '准时分子', '准时分母',
              '不满意加权分子', '不满意分母', '复合合计', '得分全月'];
  function q(v) {                       // CSV 转义：含逗号/引号/换行要加引号
    if (v == null) return '';
    var s = String(v);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  var lines = [head.join(',')];
  rows.forEach(function (r, i) {
    var p = r.parts || {}, sc = r.score || {};
    lines.push([
      i + 1, r.name || r.id, r.siteName || '',
      r.orders, sc.cur == null ? '' : Number(sc.cur).toFixed(2),
      r.attendRiders, r.efficiency,
      r.likt == null ? '' : (r.likt * 100).toFixed(2) + '%',
      r.t8 == null ? '' : (r.t8 * 100).toFixed(2) + '%',
      r.duration == null ? '' : Number(r.duration).toFixed(2),
      r.dissat == null ? '' : (r.dissat * 100).toFixed(3) + '%',
      p.likt_n, p.likt_d, p.ont_n, p.ont_d, p.dis_n, p.dis_d, p.dur_n,
      sc.month == null ? '' : Number(sc.month).toFixed(2)
    ].map(q).join(','));
  });
  var blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  var lv = { agency: '整商', district: '商圈片', site: '站点', rider: '骑手' }[S.level] || S.level;
  a.download = '骑手明细_' + S.level + '_' + (S.from || today()) + '_' + (S.to || S.from) + '.csv';
  document.body.appendChild(a); a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  if (tip) tip.textContent = '已导出 ' + rows.length + ' 行 CSV';
}

/* ★ 2026-12-18（用户「商圈片跟站点明细都要做下名称短化，去除区/市左边的文字」）：
   「福州鼓楼区茶亭西湖商圈片」→「茶亭西湖商圈片」；
   「福州福清市福清万达站-UB」→「福清万达站-UB」（与既有 replace(/^.*?区/,'') 一致）。
   只用于显示，id / 筛选键仍用原名。 */
function shortArea(n) {
  n = String(n == null ? '' : n);
  var i = n.indexOf('区');
  if (!(i > 0)) i = n.indexOf('市');
  return (i > 0) ? n.slice(i + 1) : n;
}

function itemHtml(r) {
  // ★ 骑手行：站点与名字【同一行并排】（用户 2026-10-05）。
  //   站点是骑手的归属信息，比名字次要，所以用小字灰色跟在名字后面。
  //   siteCount>1 说明该骑手区间内跨站点，不静默挑一个冒充，显式提示。
  var _short = (S.level === 'district' || S.level === 'site');
  var nm = '<b>' + esc(_short ? shortArea(r.name || r.id) : (r.name || r.id)) + '</b>' +
    (r.siteName ? '<span class="site">' + esc(shortArea(r.siteName)) +
      (r.siteCount > 1 ? '<i class="multi">多</i>' : '') + '</span>' : '');
  // ★ 2026-11-24：维度行 —— 左边「完单 + 当前维度值」，右边逐日迷你趋势图。
  //   单量维度时只显示一个「单量」，不再「完单」「单量」各来一遍。
  var dd = dimOf(DIM.key);
  var dv = null;
  if (dd.k === 'orders') dv = r.orders;
  else if (dd.k === 'score') dv = (r.score && r.score.cur != null) ? r.score.cur : null;
  else if (dd.k === 'duration') dv = r.duration;
  else dv = r[dd.k];
  var dimVals = (dd.k === 'orders')
    ? '<span class="dv act">单量<b>' + dimFmt(r.orders, 'int') + '</b></span>'
    : '<span class="dv">完单<b>' + num(r.orders) + '</b></span>' +
      '<span class="dv act">' + dd.n + '<b>' + dimFmt(dv, dd.fmt) + '</b></span>';
  var dimRow = '<div class="dimrow">' +
    '<div class="dimvals">' + dimVals + '</div>' + miniSvg(r.id) + '</div>';
  return '<div class="item" data-id="' + esc(r.id) + '" data-nm="' + esc(r.name || '') + '">' +
    '<div class="row1">' +
      '<div class="nm">' + nm + '</div>' +
    '</div>' +
    dimRow +
    // ★★ 2026-12-04（用户「红框那只要趋势图，其他数据不要」）：
    //   行内那块六格指标（完单/得分/妥投/准时/单均复合/不满意）整个去掉，
    //   一行只留【名字+站点】和【当前维度值 + 迷你趋势图】。
    //   原来每行两层信息 + 展开第三层，手机上三行就占满一屏。
    //   详细口径（分子/分母）仍在展开区的 deepGrid 里，需要时点开看。
    '<div class="row3">' + detailGrid(r) + '</div>' +
  '</div>';
}
/* ══ 明细列表：排序 + 骑手分位筛选 ════════════════════════════════
 * 排序对四个层级通用（整商/商圈片/站点/骑手）；
 * 10%/15%/20% 分位筛选按用户需求只对【骑手】开放 —— 站点/商圈片数量本来就少，
 * 再切百分比没有意义。
 */
var SORT_KEYS = [
  { k: 'orders', n: '单量',   good: 1 },
  { k: 'efficiency', n: '人效', good: 1 },
  // ★ 得分放在 score.cur 上，不能用 r.score 直接排（那是对象），
  //   也不能用 score.month —— 排序要和明细显示的是同一个数。
  { k: 'score.cur', n: '得分', good: 1 },
  { k: 't8', n: '准时率',  good: 1 },
  { k: 'likt', n: '妥投率',  good: 1 },
  { k: 'dissat', n: '不满意', good: -1 },
  { k: 'duration', n: '复合',  good: -1 }
];
// ★★ 默认按【得分升序】（用户 2026-10-06）：得分低的排最前。
//   配合默认的「只看前 10%」，进去看到的就是【得分最低的那批骑手】——
//   这才是骑手模块的用途：找拖后腿的人。原先默认「单量降序」，
//   前 10% 等于"单量最高的10%"，跟质量无关，方向刚好反了。
var LIST_F = { sortKey: 'score.cur', sortDir: 1, quant: 0.10,   // ★ 默认只看前 10%
              sites: null,     // sites: null = 全选（不过滤），否则为站点名数组
              kw: '',          // ★ 骑手姓名/ID 搜索（本地过滤，2026-10-15 用户要求）
              showAll: false };// 显示明细：true = 全部行都展开详情
var LAST_ROWS = [];

function applySort(rows) {
  var m = null;
  for (var i = 0; i < SORT_KEYS.length; i++) if (SORT_KEYS[i].k === LIST_F.sortKey) m = SORT_KEYS[i];
  if (!m) return rows;
  var dir = LIST_F.sortDir;
  return rows.slice().sort(function (a, b) {
    // 支持 'score.cur' 这种点号路径（SORT_KEYS 里得分用的是 score.cur）
    var x = a, y = b;
    if (m.k.indexOf('.') > 0) {
      var path = m.k.split('.');
      x = a; y = b;
      for (var pi = 0; pi < path.length; pi++) {
        x = x ? x[path[pi]] : null;
        y = y ? y[path[pi]] : null;
      }
    } else { x = a[m.k]; y = b[m.k]; }
    if (x == null && y == null) return 0;
    if (x == null) return 1;                 // 空值沉底
    if (y == null) return -1;
    return (x - y) * dir;
  });
}

/* 骑手分位：按【当前排序指标】取前 N%（N=0 表示不筛）。
 * 「前」跟随当前排序方向 —— 单量降序 → 完单最多的前 10%；
 * 想看最差的，把方向点成升序即可。 */
/* 站点筛选：LIST_F.sites 为 null 表示全选（不过滤）。
 * 放在【排序与分位之前】—— 否则「只看前 10%」会先在全站骑手里取前 10%，
 * 再过滤站点，结果某站点可能只剩 0 人，看起来像坏了。 */
function applySites(rows) {
  if (S.level !== 'rider' || !LIST_F.sites || !LIST_F.sites.length) return rows;
  return rows.filter(function (r) { return r.siteName && LIST_F.sites.indexOf(r.siteName) >= 0; });
}

function applyQuantile(rows) {
  if (S.level !== 'rider' || !LIST_F.quant) return rows;
  var n = Math.max(1, Math.ceil(rows.length * LIST_F.quant));
  return rows.slice(0, n);
}

/* ★ 骑手姓名 / ID 搜索（用户 2026-10-15：「骑手明细增加筛选」）。
   走【本地过滤】，不发请求 —— LAST_ROWS 已经是该维度的全量行。
   位置在【站点筛选之后、排序与分位之前】：这样「只看前 10%」的分母
   是"搜出来的这批人"，而不是全站 142 人。 */
function applyKw(rows) {
  if (S.level !== 'rider') return rows;
  var k = (LIST_F.kw || '').replace(/^\s+|\s+$/g, '').toLowerCase();
  if (!k) return rows;
  var digits = k.replace(/\D/g, '');
  return rows.filter(function (r) {
    if (String(r.name || '').toLowerCase().indexOf(k) >= 0) return true;
    if (digits && String(r.id || '').indexOf(digits) >= 0) return true;
    return false;
  });
}

function renderListBar(rows) {
  var bar = $('listBar');
  if (!bar) return;
  // ★ 排序与分位筛选【只在骑手模块】提供（用户要求）。
  //   整商/商圈片/站点 数量都很少，按指标排序意义不大，保持默认按单量降序。
  if (S.level !== 'rider') { bar.hidden = true; bar.innerHTML = ''; return; }
  // ★「显示明细」+「导出」两枚按钮（用户 2026-10-06）。
  //   显示明细 = 全部行都展开分子/分母详情，且【不受 200 行渲染上限】限制 ——
  //   平时只渲染 200 行，点"全部展开"却只有 200 行展开，会让人以为就这么多。
  var h = '<div class="lb-row">' +
    '<button class="lb' + (LIST_F.showAll ? ' on' : '') + '" data-showall>' +
      (LIST_F.showAll ? '收起明细' : '显示明细') + '</button>' +
    '<button class="lb" data-export>导出 CSV</button>' +
    '<button class="lb" data-exportimg>导出图片</button>' +
    '</div>';
  h += '<div class="lb-row"><span class="lb-lab">排序</span>';
  SORT_KEYS.forEach(function (k) {
    var on = LIST_F.sortKey === k.k;
    h += '<button class="lb' + (on ? ' on' : '') + '" data-sort="' + k.k + '">' + k.n +
      (on ? (LIST_F.sortDir < 0 ? ' ↓' : ' ↑') : '') + '</button>';
  });
  h += '</div>';
  {
    h += '<div class="lb-row"><span class="lb-lab">只看前</span>';
    [0, 0.10, 0.15].forEach(function (p) {
      var on = Math.abs(LIST_F.quant - p) < 1e-9;
      h += '<button class="lb' + (on ? ' on' : '') + '" data-q="' + p + '">' +
        (p ? Math.round(p * 100) + '%' : '全部') + '</button>';
    });
    // ★ 20% 改为【自定义】（用户 2026-10-05）：写任意百分比，1~100。
    //   条件必须同时看 customOpen —— 原来只看 quant 是不是"自定义值"，
    //   而点开输入框时 quant 仍停在 0.10（默认值），于是输入框永远不出现，
    //   点「自定义」毫无反应。
    var isCustomVal = LIST_F.quant !== 0
      && Math.abs(LIST_F.quant - 0.10) > 1e-9
      && Math.abs(LIST_F.quant - 0.15) > 1e-9;
    var custom = (LIST_F.customOpen || isCustomVal)
      ? '<span class="lb-inwrap">' +
        '<input class="lb-in" type="number" inputmode="numeric" min="1" max="100" step="1" ' +
        'value="' + Math.round(LIST_F.quant * 100) + '" data-qin>' +
        '<span class="lb-pct">%</span>' +
        '<button class="lb-ok" data-qok>确定</button>' +
        '<button class="lb-x" data-qclose title="收起">✕</button></span>'
      : '<button class="lb" data-qopen>自定义</button>';
    h += custom;
    // ★ 分位的分母必须是【站点筛选之后】的人数 —— 那才是"当前这批人"。
    //   用全量做分母时，勾了只一个站点仍显示"显示 15 / 149 人"，
    //   实际只渲染了 3 行，看起来像漏了人。
    var poolN = applyKw(applySites((rows || []).slice())).length;
    var shownN = LIST_F.quant ? Math.max(1, Math.ceil(poolN * LIST_F.quant)) : poolN;
    // ★ 未出分的人数要显式说出来 —— 按得分排序时，没分的行会沉到最后，
    //   被分位筛掉。不提示的话，用户只会看到"人数对不上"。
    var noScore = (rows || []).filter(function (r) {
      return !(r.score && r.score.cur != null); }).length;
    h += '<span class="lb-hint">' + (LIST_F.quant
      ? '显示 ' + shownN + ' / ' + poolN + ' 人'
      : '共 ' + poolN + ' 人') +
      (noScore && LIST_F.sortKey === 'score.cur'
        ? '　<em class="lb-noscore" title="这些人在所选日期没有可计分的完单，按得分排序时排在最后">'
          + noScore + ' 人未出分</em>' : '') +
      '</span></div>';
  }
  // ★ 骑手姓名搜索（用户 2026-10-15 要求）：本地过滤，边打边筛，不用点按钮。
  h += '<div class="lb-row"><span class="lb-lab">搜索</span>' +
    '<span class="lb-inwrap lb-kwwrap">' +
    '<input class="lb-in lb-kw" type="search" autocomplete="off" ' +
      'placeholder="骑手姓名 / 骑手ID" value="' + esc(LIST_F.kw || '') + '" data-kw>' +
    (LIST_F.kw ? '<button class="lb-x" data-kwclear title="清除">✕</button>' : '') +
    '</span></div>';
  // ★ 站点筛选：默认全选（sites=null），可单选（点一个）或多选（点多个）。
  var siteNames = [];
  rows.forEach(function (r) { if (r.siteName && siteNames.indexOf(r.siteName) < 0) siteNames.push(r.siteName); });
  if (siteNames.length) {
    var sel = LIST_F.sites;
    var allOn = !sel;
    // ★ 下拉多选（用户 2026-10-05 要求）。
    //   原来是一排按钮，4 个站点还行，10+ 就会把整行撑爆、挤掉排序按钮。
    //   不用原生 <select multiple>：手机上要长按才能多选，实际不可用。
    var selCount = allOn ? siteNames.length : (sel ? sel.length : 0);
    var label = allOn ? '全部 ' + siteNames.length + ' 个站点'
            : (selCount ? '已选 ' + selCount + ' 个' : '未选择');
    h += '<div class="lb-row"><span class="lb-lab">站点</span>' +
      '<div class="msel' + (LIST_F.siteOpen ? ' open' : '') + '">' +
      '<button class="msel-btn" data-sitetoggle>' +
        '<span>' + label + '</span>' +
        '<svg class="msel-ar" viewBox="0 0 12 12" width="10" height="10">' +
          '<path d="M2 4.5 L6 8.5 L10 4.5" fill="none" stroke="currentColor" ' +
          'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
      '</button>' +
      '<div class="msel-pop"' + (LIST_F.siteOpen ? '' : ' hidden') + '>' +
      '<label class="msel-all"><input type="checkbox" data-site="__all__"' +
        (allOn ? ' checked' : '') + '><span>全部（' + siteNames.length + '）</span></label>' +
      siteNames.map(function (nm) {
        return '<label class="msel-it"><input type="checkbox" data-site="' + esc(nm) + '"' +
          ((allOn || (sel && sel.indexOf(nm) >= 0)) ? ' checked' : '') +
          '><span>' + esc(shortArea(nm)) + '</span></label>';
      }).join('') +
      '</div></div></div>';
  }
  bar.innerHTML = h;
  bar.hidden = false;
  // 显示明细 / 导出
  var saBtn = bar.querySelector('[data-showall]');
  if (saBtn) saBtn.onclick = function () {
    LIST_F.showAll = !LIST_F.showAll;
    // ★ 2026-12-04：先立刻把按钮文案/高亮切过去（渲染几百行是同步阻塞的，
    //   不给即时反馈，用户会以为"点了没反应"，于是连点好几下）。
    this.textContent = LIST_F.showAll ? '收起明细' : '显示明细';
    this.classList.toggle('on', LIST_F.showAll);
    // ★★ 收起时先把 DOM 上的 open 直接摘掉：renderList 会记录"哪些行是展开的"
    //   并在重绘后恢复，不摘的话全部行又被恢复成展开 —— 现象就是"收不起来"。
    if (!LIST_F.showAll) {
      Array.prototype.forEach.call(document.querySelectorAll('#list .item.open'),
        function (x) { x.classList.remove('open'); });
    }
    this.disabled = true;
    var rows = LAST_ROWS.slice();
    setTimeout(function () { renderList(rows); }, 0);
  };
  var exImg = bar.querySelector('[data-exportimg]');
  if (exImg) exImg.onclick = function () {
    var rows = applyKw(applySites((LAST_ROWS || []).slice()));
    rows = applyQuantile(applySort(rows));
    if (typeof exportImage === 'function') exportImage(rows);   // export_img.js
    else { var t = $('progText'); if (t) t.textContent = '导出图片功能未加载'; }
  };
  var exBtn = bar.querySelector('[data-export]');
  if (exBtn) exBtn.onclick = function () {
    var rows = applyKw(applySites((LAST_ROWS || []).slice()));
    rows = applySort(rows);
    rows = applyQuantile(rows);
    exportCsv(rows);          // 导出【当前筛选+排序后的完整结果】
  };
  Array.prototype.forEach.call(bar.querySelectorAll('[data-sort]'), function (b) {
    b.onclick = function () {
      var k = b.getAttribute('data-sort');
      if (LIST_F.sortKey === k) {
        LIST_F.sortDir = -LIST_F.sortDir;                 // 再点一次反向
      } else {
        LIST_F.sortKey = k;
        // ★★ 「得分」换过来时【固定升序】—— 得分低的排最前才是这个模块的用途
        //   （找拖后腿的人）。跟随"换指标默认从大到小"会让它变成"得分最高的前 10%"，
        //   跟进来时的默认方向刚好相反，用户会以为排序坏了（用户 2026-10-07）。
        LIST_F.sortDir = (k === 'score.cur') ? 1 : -1;
      }
      refreshList();
    };
  });
  Array.prototype.forEach.call(bar.querySelectorAll('[data-q]'), function (b) {
    b.onclick = function () {
      LIST_F.quant = parseFloat(b.getAttribute('data-q')) || 0;
      LIST_F.customOpen = false;
      refreshList();
    };
  });
  // 自定义百分比：点「自定义」展开输入框，回车/失焦生效
  var qopen = bar.querySelector('[data-qopen]');
  if (qopen) qopen.onclick = function () {
    LIST_F.customOpen = true;
    refreshList();
    var inp = $('listBar').querySelector('[data-qin]');
    if (inp) { inp.focus(); inp.select(); }
  };
  var qclose = bar.querySelector('[data-qclose]');
  if (qclose) qclose.onclick = function () {
    LIST_F.customOpen = false;
    refreshList();
  };
  var qin = bar.querySelector('[data-qin]');
  if (qin) {
    var applyQin = function () {
      var v = Math.max(1, Math.min(100, Math.round(Number(qin.value) || 0)));
      LIST_F.quant = v / 100;
      LIST_F.customOpen = false;      // 确定后收起
      refreshList();
    };
    // ★ 必须有【确定按钮】（用户 2026-10-05 明确要求）。
    //   原来只靠 blur 生效：手机上点完数字想去点别的，input 先失焦、
    //   renderList 重建工具条 → 正在点的按钮被抽走，点不到，非常难用。
    //   取消 blur 自动生效，改为回车或点「确定」。
    qin.onkeydown = function (e) {
      if (e.key === 'Enter') { e.preventDefault(); applyQin(); }
    };
    var qok = bar.querySelector('[data-qok]');
    if (qok) qok.onclick = applyQin;
  }
  // ★ 下拉开关：点外面关闭，点内部不关
  var msel = bar.querySelector('.msel');
  if (msel) {
    var tg = msel.querySelector('[data-sitetoggle]');
    if (tg) tg.onclick = function (e) {
      e.stopPropagation();
      LIST_F.siteOpen = !LIST_F.siteOpen;
      // 只重画工具条，不重算列表 —— 展开/收起不该触发一次取数+渲染
      renderListBar(LAST_ROWS);
    };
  }
  // 站点多选：复选框。下拉保持打开，方便连续勾选。
  Array.prototype.forEach.call(bar.querySelectorAll('input[data-site]'), function (cb) {
    cb.onclick = function (e) { e.stopPropagation(); };
    cb.onchange = function (e) {
      e.stopPropagation();
      var v = cb.getAttribute('data-site');
      if (v === '__all__') {
        // 勾选全部 → 取消勾选 → null(全选)；否则 → 按当前勾选集合
        LIST_F.sites = (LIST_F.sites === null && cb.checked) ? [] : null;
        if (LIST_F.sites === null && !cb.checked) {
          // 点了"全部"想取消全选 → 全不选
          LIST_F.sites = [];
        }
      } else {
        var cur = LIST_F.sites === null
          ? Array.prototype.slice.call(msel.querySelectorAll('input[data-site]'))
              .filter(function (x) { return x.getAttribute('data-site') !== '__all__' && x.checked; })
              .map(function (x) { return x.getAttribute('data-site'); })
          : LIST_F.sites.slice();
        var i = cur.indexOf(v);
        if (cb.checked) { if (i < 0) cur.push(v); }
        else if (i >= 0) cur.splice(i, 1);
        LIST_F.sites = cur;
      }
      refreshListKeepOpen();
    };
  });
  if (msel) {
    msel.onclick = function (e) { e.stopPropagation(); };
    msel.querySelector('.msel-pop').onclick = function (e) { e.stopPropagation(); };
  }
  // ★ 搜索框：边打边筛（300ms 防抖）。
  //   重画工具条会让 input 失焦，所以刷完要把光标还回去 —— 否则打第二个字就断。
  var kwi = bar.querySelector('[data-kw]');
  if (kwi) {
    kwi.onclick = function (e) { e.stopPropagation(); };
    var kwT = null;
    kwi.oninput = function () {
      clearTimeout(kwT);
      kwT = setTimeout(function () {
        LIST_F.kw = kwi.value;
        var pos = kwi.value.length;
        renderList(LAST_ROWS.slice());
        var el2 = $('listBar') && $('listBar').querySelector('[data-kw]');
        if (el2) { el2.focus(); try { el2.setSelectionRange(pos, pos); } catch (e) {} }
      }, 300);
    };
    kwi.onkeydown = function (e) { if (e.key === 'Enter') e.preventDefault(); };
  }
  var kwc = bar.querySelector('[data-kwclear]');
  if (kwc) kwc.onclick = function (e) {
    e.stopPropagation();
    LIST_F.kw = '';
    renderList(LAST_ROWS.slice());
  };
}

/* 排序/筛选只影响列表，不重新请求接口 —— 复用已取到的全量行 */
function refreshList() { renderList(LAST_ROWS.slice()); }

/* ★ 批量拉取【全量】得分。
   原来得分只在【点开某一行】时请求（loadObjScore），于是列表里每行的
   「得分」格永远是「—」—— 用户明确指出「明明有数据，明细却没有」。
   现在进入该维度时一次取回全部对象的分，回来后只改 .row2 的得分格。 */
var SCORE_BUSY = false;
// 最近一次取分拿到的条数（0 条要显式提示，不能静默显示一排「—」）
var _scoreGot = null;
// ★ 四个层级都要取得分（原来只做骑手 → 商圈片/站点永远是「—」，用户 2026-10-06 反馈）。
//   后端 scoreboard 对四个层级行为一致，带 ids 白名单只算这些对象。
//   实测：district 2/2、site 4/4 都正常返回，且耗时 <5ms（day_score 缓存命中）。
var SCORE_LEVELS = ['agency', 'district', 'site', 'rider'];

/* ★★★ 数据版本号：/api/metrics 取到【内容不同】的数据时 +1。
   得分是"当天运单聚合"的函数，而 T0 数据一整天都在变 ——
   数据一变，上一轮的得分就过期了，必须重算并重排
   （用户 2026-10-07：「如果分数又更新了，那么必须刷新骑手排序并显示新的排序」）。
   没有版本号时，一行只要已有 score 就再也不重算 →
   骑手得分永远停在第一次进入时的值，排序也永远不刷新。 */
var DATA_VER = 0;
// 上一次算分对应的签名（数据版本 + 维度 + 对象 + 日期）。不一致 = 需要重算。
var SCORE_SIG = '';
// 上一次 /api/metrics 的行集指纹 —— 用来判断"数据到底变没变"
var _lastRowsFp = '';
// ★ 最近一次取分【失败】的签名。同签名的数据不再自动重试 ——
//   否则后端一直报错时，renderList 会「显示占位 → 请求失败 → 再显示占位」无限循环。
//   新的数据到来会换签名，重试自然恢复。
var SCORE_FAIL_SIG = '';

/* ★★ 得分结果缓存：签名 → { 对象id: {cur, month} }。
   实测全量 149 个骑手的得分要 1.4 秒，而"切到站点再切回骑手"用的是同一批数据 ——
   没有缓存就要白等一次。缓存键就是那个签名（含数据版本），
   所以数据一变缓存立刻失效，不会拿旧分糊弄（用户 2026-10-07 的要求）。
   只保留最近几次，避免长时间浏览时无限增长。 */
var SCORE_CACHE = {};
var SCORE_CACHE_MAX = 6;

function scoreSigNow() {
  var r0 = computeRange();
  return DATA_VER + '|' + S.level + '|' + (S.key || '') + '|' + (r0[0] || today());
}

/* 若有缓存，把分数直接写回行里并落实签名。
   ★ 必须在 renderList 判断"要不要重算"【之前】调用：
     否则会先显示"正在计算…"、再被缓存填上，白闪一下。 */
function applyCachedScores() {
  var sig = scoreSigNow();
  var hit = SCORE_CACHE[sig];
  if (!hit) return false;
  var rows = LAST_ROWS || [];
  for (var i = 0; i < rows.length; i++) {
    var v = hit[rows[i].id];
    if (v === undefined) continue;
    rows[i].score = v;              // v 可能是 {cur:null,month:null}（该人本就无分）
    rows[i].scoreTried = sig;
  }
  SCORE_SIG = sig;
  return true;
}

/* 行集的廉价指纹：用来判断"这轮数据到底变没变"。
   只累加单量，不用整段 JSON 比较 —— 149 行比字符串更快也更省。 */
function rowsFingerprint(rows) {
  var n = rows.length, sum = 0, mix = 0;
  for (var i = 0; i < rows.length; i++) {
    var o = Number(rows[i].orders) || 0;
    sum += o;
    mix = (mix + o * (i + 7) + (Number(rows[i].duration) || 0) * 3) % 1000000007;
  }
  return n + ':' + sum + ':' + mix;
}

/* ★★ 得分的取值口径 = 跟随【所选区间】（2026-10-13 用户反馈后修）。
   原来取 `d.today.dayNet`，而那是按【区间第一天】算的单日分；
   卡片上的完单/准时/妥投/复合却是【整个区间】的汇总 ——
   一张卡上两个口径，看着自相矛盾。
   实测（区间 10-08~10-13）：曾洪 区间准时 95.62%/复合 13.03s，分却只有 55.00，
   因为 55.00 是 10-08 那天（准时 70.59%、复合 101.41s）的分。
   现在优先用后端新给的 `range.bigNet`（与月得分同一套场景加权算法，只是限定在所选区间）。 */
function scoreOfRow(d) {
  if (!d) return null;
  if (d.range && d.range.bigNet != null) return d.range.bigNet;
  return (d.today || {}).dayNet;     // 后端未给区间（旧版）时退回原行为
}

/* 得分标签：单日显示「今日得分」，多日区间显示「区间得分」（别再把区间第一天叫"今日"） */
function scoreLabel() {
  var r = computeRange();
  return (r[0] === r[1]) ? '今日得分' : '区间得分';
}

/* ★ 得分口径随层级不同（2026-10-13 用户定）：
     整商 / 商圈片 → 平台考核门槛（T0/T60/T100 分段线性）
     站点 / 骑手   → 「对大盘的影响率」（占比）
   在得分格上给个 title，避免看的人以为两处是一套算法。 */
function scoreHint() {
  if (S.level === 'site' || S.level === 'rider') {
    return '按「对大盘的影响率」算分：该项问题占全层级的比重 × 权重'
         + '（非妥投20% + T8超时30% + 复合时长15% + 不满意20%），只看占比不看绝对门槛';
  }
  return '按平台考核门槛分段线性算分（T0/T60/T100 三个基准点）';
}

/* 得分是否处于"要重算"状态（供 renderList 决定先显示占位还是直接渲染）。
 * ★ 同一个签名刚失败过就不再算"需要重算" —— 否则会死循环。 */
function scoresStale() {
  var r0 = computeRange();
  var day = r0[0] || today();
  var sig = DATA_VER + '|' + S.level + '|' + (S.key || '') + '|' + day + '~' + (r0[1] || day);
  if (sig === SCORE_FAIL_SIG) return false;
  return SCORE_SIG !== sig;
}

function loadListScores() {
  if (SCORE_LEVELS.indexOf(S.level) < 0 || SCORE_BUSY) return;
  var rows = LAST_ROWS || [];
  if (!rows.length) return;
  var r0 = computeRange();
  var day = r0[0] || today();
  var dayTo = r0[1] || day;
  var aq = ACCT ? 'acct=' + q(ACCT) + '&' : '';
  var sig = DATA_VER + '|' + S.level + '|' + (S.key || '') + '|' + day + '~' + dayTo;
  var stale = (SCORE_SIG !== sig);
  // ★★★ 必须按【全量 LAST_ROWS】判断谁还没分，不能用 LIST_ROWS，也【不做 200 截断】。
  //   ① 不能用 LIST_ROWS：它只装了已经渲染出来的那几行（默认分位 10%
  //      意味着 149 个骑手只渲染 15 行），用它算 missing 会漏掉绝大多数人。
  //   ② 不能截断：按得分排序要求【每个人都有分】才能排出正确顺序 ——
  //      只算前 200 个的"局部有序"拼在全量上仍是乱序。
  //      实测后端全量 149 人 1.38s，代价可接受。
  //   ③ stale 时【全部视为缺分】：数据变了就得重算，否则分数永远是旧的。
  //   ④ ★★ 判据必须是【"这一轮问过没有"（scoreTried）】而不是【"有没有值"】——
  //      有些骑手【本来就出不了分】（当天没有可计分的完单），
  //      用"有没有值"判断会永远认为他缺分 → 每次重绘都再请求一次 →
  //      实测打出了 2000+ 次请求的循环。问过就记账，无论有没有拿到值。
  var want = [];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (stale || r.scoreTried !== sig) want.push(r.id);
  }
  if (!want.length) { SCORE_SIG = sig; return; }
  SCORE_BUSY = true;
  // ★ 记下这次请求属于哪个层级：响应回来时用户可能已经切走，
  //   把上一层级的结果（比如"接口没返回得分"）贴到新层级上是错的。
  var reqLevel = S.level;
  _scoreGot = null;
  // 取分期间允许工具条显示进度（大列表时用户要看得见"在算"）
  var pc = $('listBar');
  if (pc && stale) {
    var tip = pc.querySelector('.lb-hint');
    if (tip) tip.innerHTML = '正在计算 ' + want.length + ' 人得分…';
  }
  api('/api/scoreboard?' + aq + 'month=' + q(day.slice(0, 7)) + '&day=' + q(day) +
      '&from=' + q(day) + '&to=' + q(dayTo) +
      '&level=' + q(S.level) + '&ids=' + q(want.join(',')))
    .then(function (j) {
      // ★ 回填要写进【LAST_ROWS 里的那一行】(排序用的就是它的 score.cur)，
      //   而不是只写 LIST_ROWS —— 分位筛选下 LIST_ROWS 只有少数行，
      //   写它等于没写全量，排序时其余行全是 undefined。
      var idx = {};
      (LAST_ROWS || []).forEach(function (r) { idx[r.id] = r; });
      (j.districts || []).forEach(function (d) {
        var row = idx[d.id];
        if (!row) return;
        row.score = { cur: scoreOfRow(d), month: (d.month || {}).bigNet };
        if (LIST_ROWS[d.id]) LIST_ROWS[d.id].score = row.score;
        var cell = $('list').querySelector('.item[data-id="' + d.id + '"] .row2 .sc-cell b');
        if (cell) cell.textContent = row.score.cur == null ? '—' : Number(row.score.cur).toFixed(2);
        var box = $('list').querySelector('.item[data-id="' + d.id + '"] .row3');
        if (box) box.innerHTML = detailGrid(row);
      });
      // ★ 签名在这里就落实：重绘时 renderList 会再调 loadListScores，
      //   若签名还是旧的就会无限递归下去（实测会把浏览器卡死）。
      SCORE_SIG = sig;
      SCORE_FAIL_SIG = '';        // 这次成功了，清掉失败标记
      _scoreGot = (j.districts || []).length;
      // ★★★ 给【这一轮问过的每一个人】记账，不管他最终有没有拿到分值。
      //   没有这一步，那个"本来就出不了分"的骑手会永远被判定为缺分，
      //   每次重绘都再请求一遍 —— 实测打出了 2092 次请求的死循环。
      var tried = {};
      for (var wi = 0; wi < want.length; wi++) tried[want[wi]] = 1;
      // ★ 顺手把这一轮的结果存进缓存：同签名（同数据版本/维度/日期）内
      //   切走再切回不必重算 —— 实测全量骑手 1.4s。
      var snap = {};
      for (var ci = 0; ci < want.length; ci++) {
        var cr = idx[want[ci]];
        if (cr) snap[want[ci]] = cr.score || { cur: null, month: null };
      }
      SCORE_CACHE[sig] = snap;
      var keys = Object.keys(SCORE_CACHE);
      if (keys.length > SCORE_CACHE_MAX) delete SCORE_CACHE[keys[0]];
      for (var ri = 0; ri < (LAST_ROWS || []).length; ri++) {
        var rw = LAST_ROWS[ri];
        if (tried[rw.id]) rw.scoreTried = sig;
      }
    }).catch(function () {
      // ★ 记下失败的签名：同签名不再自动重试，否则「占位 → 失败 → 占位」会无限循环。
      //   数据一变签名就不同，重试自然恢复。
      SCORE_FAIL_SIG = sig;
    })
    .then(function () {
      // ★★ 必须【先复位 SCORE_BUSY，再重排】。
      //   原来在 .then 里先调 renderList → 里面又调 loadListScores，
      //   而此时 SCORE_BUSY 还是 true → 直接 return，剩余骑手的分再也补不上，
      //   标志位因为异常路径也没复位 → 整个模块的取分从此死锁（实测只请求 1 个 id）。
      SCORE_BUSY = false;
      // ★★★ 分数到了就要【立刻重排并按新的顺序显示】（用户 2026-10-07 明确要求）。
      //   原来这里有个 `every(有分)` 闸门，只要有一个骑手没分就【永远不重排】——
      //   实测 149 人里 148 人有分、1 人没有 → 闸门恒假 → 列表始终是按 null
      //   排出来的原始顺序，"按得分排序"完全不起作用。
      //   现在：不再要求人人有分。缺分的行由 applySort 统一沉底（规则固定），
      //   所以只要有【新分进来】就重排，顺序就是对的。
      if (LIST_F.sortKey === 'score.cur') {
        renderList(LAST_ROWS.slice());
      } else {
        renderListBar(LAST_ROWS);   // 不是按得分排的：只需刷新"未出分"计数
      }
      // ★ 取到 0 条要能看出来（别静默显示一排「—」）。
      //   但只在【响应仍属于当前层级】时才提示 —— 切维度时上一层的响应
      //   后到会把提示贴到新层级上（实测整商的提示漏到了骑手视图）。
      if (_scoreGot === 0 && reqLevel === S.level) {
        var nb = $('listBar');
        var t2 = nb && nb.querySelector('.lb-hint');
        if (t2) t2.innerHTML = t2.innerHTML + '　<em class="lb-noscore">接口没返回得分</em>';
      }
    });
}
/* 站点下拉多选专用：勾选后要重画列表，但下拉必须【保持展开】，
 * 否则用户连点两个站点，第二次勾选时下拉已经合上了 —— 没法连续勾。
 * renderList 会走 renderListBar 重建工具条，所以这里把 open 状态清掉再还回去。 */
function refreshListKeepOpen() {
  LIST_F.siteOpen = true;
  renderList(LAST_ROWS.slice());
}
/* isMaster=true 表示 rows 是 /api/metrics 刚送来的【权威全量】。
 * 其余调用（排序切换、分位切换、补分后重排）都不要传，避免把数据集改小。 */
/* ══ 2026-12-05 按 Apple 产品标准：进来先看结论，而不是一堆控件 ══════
 * 只回答一个问题：「今天哪里不对」。没有异常时整条完全隐形，不占位置。
 * 判据（纯前端算，不新增接口）：
 *   ① 准时率 < 90% 的对象
 *   ② 得分 < 6 的对象（若已算出来）
 * 点一下滚到列表（不自动改筛选，避免把用户的视图悄悄改掉）。 */
function renderInsight(rows) {
  var el = $('insight');
  if (!el) return;
  rows = rows || [];
  if (rows.length < 2 || LIST_F.kw) { el.hidden = true; return; }
  var unit = ({ agency: '个代理商', district: '个商圈片', site: '个站点',
                rider: '名骑手' })[S.level] || '个对象';
  var bad = [], lowScore = 0;
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (r.t8 != null && r.t8 < 0.9) bad.push(r);
    if (r.score && r.score.cur != null && r.score.cur < 6) lowScore++;
  }
  if (!bad.length && !lowScore) { el.hidden = true; return; }
  bad.sort(function (a, b) { return (a.t8 || 0) - (b.t8 || 0); });
  var parts = [];
  bad.slice(0, 3).forEach(function (r) {
    parts.push(shortArea(r.name || r.id) + ' <b style="font-size:12.5px">' + pct(r.t8) + '</b>');
  });
  var h = '';
  if (bad.length) {
    h += '准时率低于 90%：<b>' + bad.length + '</b> ' + unit.slice(1);
    if (parts.length) h += ' · 最差 <span class="who">' + parts.join('、') + '</span>';
  }
  if (lowScore) {
    if (h) h += '　|　';
    h += '得分低于 6：<b>' + lowScore + '</b> ' + unit.slice(1);
  }
  el.innerHTML = h;
  el.hidden = false;
  el.onclick = function () {
    var p = $('listPanel');
    if (p && p.scrollIntoView) p.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
}

function renderList(rows, isMaster) {
  // ★ 记录"列表当前展示的是哪个维度"，供导出图片校验。
  //   切维度时 /api/metrics 是异步的，列表渲染完成前 DOM 里还是上一维度的内容；
  //   导出图片若不校验，就会把【整商的 1 行】当成【骑手明细】导出去（用户 2026-10-06 反馈）。
  window.__listLevel = S.level;
  window.__listCount = rows.length;
  // ★ 四个颗粒度严格分开、行为一致：整商=代理商本身(1行)、商圈片、站点、骑手。
  //   原来 agency 被降级成 district，又额外开了「不出列表」特例，
  //   导致点整商看到的是商圈片数据、或干脆什么都不显示。
  var mlv = S.level;

  $('listPanel').hidden = false;
  $('listTitle').firstChild.nodeValue = ({
    district: '商圈片明细', site: '站点明细', rider: '骑手明细'
  })[S.level] || '明细';
  // ★ 维度按钮组要【独立渲染】：没数据时也要能看到/能点，
  //   否则"该区间暂无数据"底下连按钮都没有（用户会以为功能没做）。
  renderDimBar();
  loadDimSeries();
  // ★ 2026-12-05：先给出「哪里不对」的结论条（渲染完再算，不阻塞首屏）
  setTimeout(function () { try { renderInsight(rows); } catch (e) {} }, 0);
  if (!rows.length) { $('list').innerHTML = '<div class="empty">该区间暂无数据</div>'; return; }

  // ★★ 只有 /api/metrics 送来的【新数据】才能改写"权威全量行集"。
  //   排序 / 分位 / 站点筛选 / 补分后的重绘都会传【子集或副本】，
  //   若它们也覆盖 LAST_ROWS，勾一次站点就会把数据集永久缩小 ——
  //   再也回不到全量，分位分母也跟着错。
  if (isMaster) LAST_ROWS = rows;
  // ★ 先看缓存：同一批数据（同数据版本/维度/日期）里切走再切回，
  //   分数是现成的，直接填上就正常渲染 —— 不必再等一次全量计算。
  //   数据一变 DATA_VER 就变、签名随之变化，缓存不会命中，仍会重算。
  applyCachedScores();
  // ★★★ 按【得分】排序时，必须先拿到全量得分再渲染（用户 2026-10-07 要求）：
  //   没分之前排出来的顺序是错的（score.cur 全是 undefined），
  //   先渲染一版错的、补分后再换成对的，会看到一次"顺序跳变"。
  //   所以这里先显示"正在计算"，等分数回来由 loadListScores 重排后渲染。
  if (LIST_F.sortKey === 'score.cur' && scoresStale() && !SCORE_BUSY) {
    if (!LAST_ROWS || !LAST_ROWS.length) LAST_ROWS = rows;
    renderListBar(LAST_ROWS);
    var nAll = applyKw(applySites((LAST_ROWS || []).slice())).length;
    $('list').innerHTML = '<div class="loading">正在计算全部 ' + nAll +
      ' 人的考核得分…<br><span class="hint">得分是当天四项指标加权的结果，' +
      '必须先算出每个人才能按得分排序并取前 ' +
      Math.round((LIST_F.quant || 0) * 100) + '%</span></div>';
    loadListScores();
    return;
  }

  // ★ 排序 + 骑手分位筛选（在渲染前应用，作用于全量行）
  renderListBar(rows);
  rows = applyKw(applySites(rows));
  rows = applySort(rows);
  rows = applyQuantile(rows);
  // ★ 行数据存全局：objScore 拿到分数后要写回对应行，卡片内的分数才能显示。
  LIST_ROWS = {};
  // ★ 「显示明细」时放开 200 行上限：否则会出现"点了展开却只有 200 行"，
  //   让人误以为这个区间就这么多骑手。收起时仍限 200 行，避免手机卡顿。
  var cap = LIST_F.showAll ? 100000 : 200;
  // ★ 2026-11-26：重绘会整体替换 innerHTML，高度一变滚动位置就会跳。
  //   趋势数据晚几秒回来时正好在用户滚动途中 → 记下 scrollY 再还原。
  var _sy = window.scrollY || 0;
  // ★ 2026-11-26：记住哪些行是展开的。切「显示维度」会重绘整个列表，
  //   不记住的话用户刚展开想看趋势的那一行会被收起，得再点一次。
  var OPENED = {};
  Array.prototype.forEach.call($('list').querySelectorAll('.item.open'), function (x) {
    OPENED[x.getAttribute('data-id')] = 1;
  });
  $('list').innerHTML = rows.slice(0, cap).map(function (r) {
    LIST_ROWS[r.id] = r;
    // ★ 紧凑行：默认只一行摘要；点开的那个才展开完整指标（master-detail）。
    //   原来每行都铺开 4 个指标 + 大字号单量，4 个站点就占满一屏。
    return itemHtml(r);
  }).join('');
  loadListScores();           // ★ 各层级得分异步补齐（只改得分格，不重绘整表）
  var items = $('list').querySelectorAll('.item');
  // ★ 「显示明细」：渲染完直接把全部行标记为展开。
  //   mark() 只在【点某一行】时才跑，首次渲染不会经过它 ——
  //   所以这里必须单独兜一遍，否则点了"显示明细"一行都没展开。
  if (LIST_F.showAll) {
    Array.prototype.forEach.call(items, function (x) { x.classList.add('open'); });
  }
  // 恢复刚才展开着的行（切维度/重绘时不该把它收起来）
  // ★★ 2026-12-04（用户「收起明细点了收不上来，必须点别的按钮才收」）：
  //   showAll 状态下【每一行都是 open】，OPENED 里就记了全部行；
  //   点「收起明细」后 showAll 变 false，但这里无条件恢复 → 249 行又被加回 open，
  //   看起来就是"点了没反应"。收起动作不能恢复，只有正常浏览/切维度才恢复。
  if (!LIST_F.showAll) {
    for (var oid in OPENED) {
      var oe = $('list').querySelector('.item[data-id="' + oid + '"]');
      if (oe) oe.classList.add('open');
    }
  }
  // 还原滚动位置（重绘后高度可能变了，不还原就会"跳一下"）
  if (_sy > 0 && Math.abs((window.scrollY || 0) - _sy) > 4) {
    try { window.scrollTo(0, _sy); } catch (e) {}
  }
  mountBigTrends();           // ★ 趋势图按真实容器宽重画，占满整行
  // 选中态：只高亮，【不自动展开】。
// ★ 之前恢复选中/自动选中首行时都顺手 add('open')，用户没点就被迫看一屏数据，
//   手机端一个站点就占满整屏（用户反馈「我都没点击怎么默认展开了」）。
//   现在：点哪行展开哪行；其余（含自动选中的首行）一律收起。
function mark(el, expand) {
  Array.prototype.forEach.call(items, function (x) {
    x.classList.remove('on');
    x.classList.remove('open');
    // ★ 「显示明细」打开时，每行都带 open —— 否则 mark() 会把它们全收起来，
    //   点一下任意行就把全部展开状态清空。
    if (LIST_F.showAll) x.classList.add('open');
  });
  if (el) {
    el.classList.add('on');
    if (expand) el.classList.add('open');
  }
  mountBigTrends();           // ★ 刚展开的那行，趋势图按真实宽度重画
}
  Array.prototype.forEach.call(items, function (el) {
    if (el.getAttribute('data-id') === S.key) el.classList.add('on');
    el.onclick = function () {
      // ★ 四个颗粒度行为完全一致：选中即切 key、卡片跟着走、得分同步刷新。
      //   之前给 agency 开特例（不设 S.key、卡片不刷新），
      //   是为了掩盖"agency 被降级成 district"造成的口径错位。
      S.key = el.getAttribute('data-id'); S.keyName = el.getAttribute('data-nm');
      mark(el, true);
      // ★ 换了对象就清掉上一个的得分，否则新得分还没回来时会短暂显示别人的分。
      CUR_SCORE.cur = null; CUR_SCORE.month = null; CUR_SCORE.scope = '';
      // ★ 卡片也要跟着切到该站点：只调 loadScore() 的话，
      //   上面那排数据卡片始终是整段日期的总量，看着像"点了没反应"。
      //   不能用 loadAll() —— 本函数就是在它的 then() 里跑的，会递归。
      // ★ 只刷新卡片（切到该对象），列表保持【该维度全量】并把该行标色。
      //   列表是横向对比用的，收窄成一行就没法看了 —— 用户也明确要求取消
      //   「点进去只剩一个 + 再点返回」这种绕路交互。
      loadCards(undefined, undefined, false);
      // ★ 2026-11-14：KPI 三行也要跟着选中对象走 —— 只刷 loadCards 的话，
      //   切到站点后 KPI 还停在整商/上一个商圈片的数，看着就是「不刷新」。
      loadKpi();
      // ★ 得分跟着选中对象走：prefetchScore 会重新拉该对象的当日+月得分。
      //   不调它的话，上一对象的得分会一直留在卡片上（或者干脆是「—」）。
      prefetchScore();
      // ★ 罗盘是【该维度的横向对比清单】，列出这一层全部对象 ——
      //   所以不随选中变化，点某行不用重取它（要变的是卡片和得分）。
      // ★ 点开某一行 → 在列表下方渲染【该对象】的考核得分
      // ★ 得分已由 prefetchScore 填好，这里不再跑 /api/scoreboard（慢）。
      fillRowScore(key);
    };
  });
  // 「考核口径明细」的展开/收起不应触发整行选中（否则每点一下就重新拉数据）
  Array.prototype.forEach.call($('list').querySelectorAll('.deep summary'), function (s) {
    s.addEventListener('click', function (e) { e.stopPropagation(); });
  });
  // ★ 不自动选中首行。
  //   原来会自动选中 → 于是请求带上 key → 后端 rows 按 key 过滤只剩 1 行 →
  //   列表刚渲染出来就只剩一个人，用户既看不到全量、也没法比较。
  //   现在：切维度只看全量列表，卡片显示该层级合计；点某一行才收窄到它。
  //   （之前"切维度看不到卡片"是因为 agency 特例清空了列表，那已单独修好。）

}

/* ══ 卡片趋势图 · 整月逐日变化 ══════════════════════════════════
 * 点任意一张数据卡片 → 展开该指标的整月趋势（SVG 折线，无需外部库）。
 * 四个层级通用（整商/商圈片/站点/骑手），数据来自 /api/trend。
 */
var TREND = { key: null, points: null, metric: null, loading: false };

/* ══ 显示维度（2026-11-24 用户要求）═══════════════════════════════
 * 点哪个维度，明细每行最左边就显示该维度的值（完单固定显示），
 * 右侧画该对象在这个维度上的逐日趋势迷你图。
 *   f  = /api/trend_multi 返回的字段名
 *   fmt= 数值格式化方式
 */
var DIMS = [
  { k: 'orders',     n: '单量',   f: 'orders',     fmt: 'int' },
  { k: 'efficiency', n: '人效',   f: 'efficiency', fmt: 'num2' },
  { k: 'score',      n: '得分',   f: 'dayNet',     fmt: 'num2' },
  { k: 't8',         n: '准时率', f: 'ontime',     fmt: 'pct2' },
  { k: 'likt',       n: '妥投率', f: 'likt',       fmt: 'pct2' },
  { k: 'dissat',     n: '不满意', f: 'dissat',     fmt: 'pct3' },
  { k: 'duration',   n: '复合',   f: 'dur',        fmt: 'sec' }
];
var DIM = { key: 'orders', series: {}, sig: '', loading: false };

function dimOf(k) {
  for (var i = 0; i < DIMS.length; i++) if (DIMS[i].k === k) return DIMS[i];
  return DIMS[0];
}
function dimFmt(v, fmt) {
  if (v == null || v === '' || isNaN(Number(v))) return '—';
  v = Number(v);
  if (fmt === 'int') return num(Math.round(v));
  if (fmt === 'num2') return v.toFixed(2);
  if (fmt === 'pct2') return (v * 100).toFixed(2) + '%';
  if (fmt === 'pct3') return (v * 100).toFixed(3) + '%';
  if (fmt === 'sec') return v.toFixed(1) + 's';
  return String(v);
}

/* ★★ 2026-12-15：运营页筛选折叠 —— 展开/收起，并把当前选择写在两个下拉上 */
function updateFiltTxt() {
  var a = $('fDateTxt'), b = $('fDimTxt');
  if (a) {
    var m = { today: '今天', yesterday: '昨天', before: '前天' };
    if (m[S.quick]) a.textContent = m[S.quick];
    else if (S.from && S.to && S.from !== S.to) a.textContent = S.from.slice(5) + ' ~ ' + S.to.slice(5);
    else if (S.from) a.textContent = S.from.slice(5);
    else a.textContent = '选日期';
  }
  if (b) {
    try { b.textContent = dimOf(DIM.key).n; } catch (e) { b.textContent = '单量'; }
  }
}
function toggleOpsFilt() {
  var v = $('opsView');
  if (!v) return;
  v.classList.toggle('f-open');
  updateFiltTxt();
}

function renderDimBar() {
  var bar = $('dimBar');
  if (!bar) return;
  var h = '<span class="dim-lab">显示维度</span>';
  DIMS.forEach(function (d) {
    h += '<button data-dim="' + d.k + '"' + (DIM.key === d.k ? ' class="on"' : '') + '>' + d.n + '</button>';
  });
  // ★ 2026-11-26：标出迷你图覆盖的区间。
  //   单日模式也画整月趋势（跟下面的趋势弹窗一致），不写清楚会让人
  //   以为右边那条线是「今天一天」的。
  var tr = trendRange();
  var nd = Math.round((new Date(tr[1].replace(/-/g, '/')) - new Date(tr[0].replace(/-/g, '/'))) / 86400000) + 1;
  if (nd > 1) {
    h += '<span class="dim-range">右侧为 ' + esc(tr[0].slice(5)) + '~' + esc(tr[1].slice(5)) +
         ' 趋势 · ' + nd + ' 天</span>';
  }
  bar.innerHTML = h;
  Array.prototype.forEach.call(bar.querySelectorAll('button'), function (b) {
    b.onclick = function () {
      var k = b.getAttribute('data-dim');
      if (DIM.key === k) return;
      DIM.key = k;
      // ★ 必须清空上一维度的曲线：否则新数据还没回来时，
      //   会用【新维度的格式】去渲染【旧维度的数值】——
      //   实测把单量 9727 显示成「972700.00%」（用户会以为数据错了）。
      DIM.series = {};
      DIM.sig = '';
      renderDimBar();
      var _ov3 = $('opsView'); if (_ov3) _ov3.classList.remove('f-open');
      updateFiltTxt();
      // 只重绘列表行（不重新请求 /api/metrics）
      if (LAST_ROWS && LAST_ROWS.length) renderList(LAST_ROWS, false);
    };
  });
}

/* 拉该层级所有对象的逐日序列（一次请求，供所有行画迷你图）
 * ★ 按【维度】分别缓存：后端只传当前维度那一列（约 25KB），
 *   一次传 7 列在跨境抖动链路上实测 3.7~45 秒，单列稳定 1~2 秒。
 *   切维度时如果这一列已经拿过就直接画，不重复请求。 */
function loadDimSeries(force) {
  var tr = trendRange();
  var dfrom = tr[0], dto = tr[1];
  var sig = [S.level, dfrom, dto, ACCT, DIM.key].join('|');
  if (!force && DIM.sig === sig && Object.keys(DIM.series).length) return;
  DIM.sig = sig;
  DIM.loading = true;
  var fld = dimOf(DIM.key).f;
  var aq = ACCT ? 'acct=' + q(ACCT) + '&' : '';
  api('/api/trend_multi?' + aq + 'level=' + q(S.level) +
      '&from=' + q(dfrom) + '&to=' + q(dto) + '&metric=' + q(fld),
      { timeout: 60000 })
    .then(function (j) {
      DIM.loading = false;
      if (DIM.sig !== sig) return;        // 期间又切了维度/日期，丢弃
      var s = (j && j.series) || {};
      // 后端单列模式返回 [{d,v}]，统一成前端用的 [{date, <field>}]
      var out = {};
      for (var k in s) {
        out[k] = s[k].map(function (x) { return { date: x.d, val: x.v }; });
      }
      DIM.series = out;
      // 数据回来后重绘，让迷你图出现
      if (LAST_ROWS && LAST_ROWS.length) renderList(LAST_ROWS, false);
    })
    .catch(function () { DIM.loading = false; });
}

/* ══ 展开行里的大趋势图（2026-11-26）
 * 用户要求：「把下面的趋势图塞进红框」「和下面一样的表格一样的」——
 * 所以这里【直接调 buildTrendSvg】，与大弹窗同一套代码，输出必然一致。
 * 数据取 DIM.series（与行内迷你图同源，不额外请求），字段按当前显示维度。
 */
var DIM_METRIC = {
  orders:     { f: 'orders',     rate: false,             label: '单量',   unit: '' },
  efficiency: { f: 'efficiency', rate: false,             label: '人效',   unit: '' },
  score:      { f: 'dayNet',     rate: false,             label: '得分',   unit: '' },
  t8:         { f: 'ontime',     rate: true,  dp: 2,      label: '准时率', unit: '%' },
  likt:       { f: 'likt',       rate: true,  dp: 2,      label: '妥投率', unit: '%' },
  dissat:     { f: 'dissat',     rate: true,  dp: 3,      label: '不满意', unit: '%' },
  duration:   { f: 'dur',        rate: false,             label: '复合',   unit: 's' }
};

function bigTrendInner(id, w) {
  var dd = dimOf(DIM.key);
  var m = DIM_METRIC[dd.k] || { f: dd.f, rate: dd.fmt.indexOf('pct') === 0, label: dd.n, unit: '' };
  var raw = DIM.series[String(id)] || [];
  if (!raw.length) {
    return '<div class="bt-empty">' +
      (DIM.loading ? '加载趋势…' : '该维度暂无逐日数据') + '</div>';
  }
  // DIM.series 是单列格式 [{date, val}]，转成 buildTrendSvg 要的 [{date, <field>}]
  var pts = raw.map(function (x) {
    var o = { date: x.date };
    o[m.f] = (x.val == null ? null : Number(x.val));
    return o;
  });
  // ★ 2026-12-04：宽屏把展开区的大图也放大一点（原来固定 180，桌面上偏矮）
  var vw = viewW();
  var bh = vw >= 1100 ? 260 : (vw >= 700 ? 220 : 180);
  // ★ buildTrendSvg 内部会再 -2（给滚动条留位），这里补回来，
  //   保证 SVG 宽度 == 容器可用宽度，右侧不留缝。
  var built = buildTrendSvg(pts, m, { width: Math.max(240, w) + 2, height: bh });
  if (!built) return '<div class="bt-empty">该维度暂无数据</div>';
  var tr = trendRange();
  return '<div class="bt-head"><b>' + esc(m.label) + '</b>' +
      '<span>' + pts.length + ' 天 · ' + esc(tr[0]) + ' ~ ' + esc(tr[1]) + '</span></div>' +
    '<div class="bt-scroll">' + built.svg + '</div>';
}

/* ★★ 2026-12-04（用户「明细趋势图应该要占满全部红框」）：
 *   原来按 `#list.clientWidth - 34` 估宽度 —— 34 是拍出来的，
 *   实际扣的是 .item(padding 7px 9px) 18px + .deepTrend(padding 6px 4px 2px) 8px
 *   + border 2px = 28px，于是右侧永远空着几像素，宽带上来更明显。
 *   现在改成【先估算渲染、再按真实容器宽度重绘】：
 *   bigTrendSvg() 只出占位 + 估算版，mountBigTrends() 在真实布局后用
 *   el.clientWidth 重画一次，SVG 宽度恰好等于可用宽度 → 严丝合缝占满。
 *   隐藏行（未展开）offsetParent 为 null 直接跳过，展开/缩放时再补画。
 */
/* ★★ 2026-12-04（用户「收起明细 点击要很久才有效果」）：
 *   原来这个函数在【每一行】都预生成一张完整的大趋势图（坐标轴 + 刻度 + 几十个点
 *   + 数值标签，宽屏高度 260 的坐标系，单张 HTML 两三 KB）。
 *   显示/收起明细要重渲染几百行 → 光拼字符串 + 浏览器解析 DOM 就卡好几秒。
 *   现在只输出一个【空占位】，真正的 SVG 由 mountBigTrends() 在该行展开时才生成：
 *   未展开的行 offsetParent 为 null，直接跳过 —— 等于零成本。
 */
function bigTrendSvg(id) {
  return '<div class="bigtrend" data-btid="' + esc(id) + '"></div>';
}

var _btrRaf = 0;
/* 只画【视口附近】的大趋势图。
 * ★ 2026-12-04：点「显示明细」时几百行会全部展开，如果一次性给每行都生成
 *   一张大图（坐标轴 + 刻度 + 几十个点 + 数值标签），主线程直接卡死。
 *   现在按视口懒绘制：滚动时再补画，滚动事件用 rAF 节流。 */
function mountBigTrends() {
  if (_btrRaf) return;
  // ★ 2026-12-05：没有展开的行就直接返回。下面遍历时每个元素都要
  //   offsetParent / getBoundingClientRect，249 行会触发 249 次强制同步布局，
  //   收起状态（绝大多数时候）根本不需要。
  if (!document.querySelector('.item.open')) return;
  _btrRaf = requestAnimationFrame(function () {
    _btrRaf = 0;
    var vh = window.innerHeight || 800;
    var els = document.querySelectorAll('.bigtrend[data-btid]');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.__w != null) continue;            // 已经画过
      if (!el.offsetParent) continue;          // 未展开的行（display:none）
      var w = el.clientWidth;
      if (!w) continue;
      var r = el.getBoundingClientRect();
      if (r.top > vh + 500 || r.bottom < -500) continue;   // 视口外，等滚动再说
      el.__w = w;
      el.innerHTML = bigTrendInner(el.getAttribute('data-btid'), w);
    }
  });
}
if (typeof window !== 'undefined') {
  var _btrScrollT = 0;
  window.addEventListener('scroll', function () {
    if (_btrScrollT) return;
    _btrScrollT = setTimeout(function () { _btrScrollT = 0; mountBigTrends(); }, 200);
  }, { passive: true });
}
if (typeof window !== 'undefined') {
  var _rzT = 0;
  window.addEventListener('resize', function () {
    clearTimeout(_rzT);
    _rzT = setTimeout(function () {
      _VW = 0;                       // 视口宽度缓存失效
      Array.prototype.forEach.call(document.querySelectorAll('.bigtrend[data-btid]'),
        function (x) { x.__w = null; });
      mountBigTrends();
    }, 180);
  });
}

/* ★★ 2026-12-05（用户「为什么改导出图片之前前端加载很快，现在还是慢」）：
 *   miniSvg() 在【每一行】都读一次 window.innerWidth。iOS Safari 上读这个属性
 *   可能触发强制同步布局（reflow），249 行就是 249 次重排 —— 首屏直接卡住。
 *   现在缓存成模块变量，只在 resize 时失效重算。 */
var _VW = 0;
function viewW() {
  if (!_VW) {
    try { _VW = window.innerWidth || 1024; } catch (e) { _VW = 1024; }
  }
  return _VW;
}

/* 迷你趋势图：每天一个点，可看出逐日走势 */
function miniSvg(id) {
  var dd = dimOf(DIM.key);
  var pts = DIM.series[String(id)] || [];
  if (!pts.length) return '<div class="mini"><span class="mini-empty">' +
    (DIM.loading ? '加载趋势…' : '无逐日数据') + '</span></div>';
  var vals = [], dates = [];
  pts.forEach(function (p) {
    var v = p.val;                       // 后端单列模式：{date, val}
    if (v == null || isNaN(Number(v))) v = null;
    else v = Number(v);
    vals.push(v); dates.push(p.date);
  });
  var has = vals.filter(function (v) { return v != null; });
  if (!has.length) return '<div class="mini"><span class="mini-empty">该维度无数据</span></div>';

  // ★ 2026-12-04（用户「电脑版明细趋势图的高度可以弄高一点可以看清楚」）：
  //   宽屏下这个 svg 会被拉成整行宽（900px+），原来 viewBox 固定 130×30，
  //   等于水平放大 7 倍、垂直不动 —— 曲线被压成一条平线，圆点也被拉扁。
  //   现在按视口放大绘制坐标系（380×54），配合 CSS 的 54/68px 高度，
  //   缩放比接近 1，起伏和点型都正常。
  var _wide = viewW();
  var W = _wide >= 700 ? 380 : 130, H = _wide >= 700 ? 54 : 30, pad = _wide >= 700 ? 5 : 3;
  var lo = Math.min.apply(null, has), hi = Math.max.apply(null, has);
  if (hi - lo < 1e-9) { lo = lo - Math.abs(lo || 1) * 0.05; hi = hi + Math.abs(hi || 1) * 0.05; }
  var n = vals.length;
  var X = function (i) { return n === 1 ? W / 2 : pad + (W - pad * 2) * i / (n - 1); };
  var Y = function (v) { return H - pad - (H - pad * 2) * (v - lo) / (hi - lo); };

  // 折线（跳过空值，空值处断开）
  var segs = [], cur = [];
  vals.forEach(function (v, i) {
    if (v == null) { if (cur.length) { segs.push(cur); cur = []; } }
    else cur.push([X(i), Y(v)]);
  });
  if (cur.length) segs.push(cur);

  var out = ['<svg class="mini" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none">'];
  // 最高点画一条淡淡的参考线，让"哪天最高"一眼可见
  out.push('<line x1="0" y1="' + Y(hi) + '" x2="' + W + '" y2="' + Y(hi) +
    '" stroke="#eef1f6" stroke-width="1"/>');
  segs.forEach(function (seg) {
    if (seg.length === 1) {
      out.push('<circle cx="' + seg[0][0] + '" cy="' + seg[0][1] +
        '" r="1.8" fill="#1f6feb"/>');
      return;
    }
    out.push('<polyline fill="none" stroke="#1f6feb" stroke-width="1.4" ' +
      'vector-effect="non-scaling-stroke" ' +
      'stroke-linejoin="round" stroke-linecap="round" points="' +
      seg.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ') + '"/>');
  });
  // 每个数据点都画小圆点 + <title>，手机长按/电脑悬浮就能看到当天数值
  // ★ 2026-11-26：点数多时自动缩小圆点 —— 单日模式现在也画整月（26 个点），
  //   固定 r=1.5 会挤成一条实心线，看不出"每天一个点"。
  // ★★ 2026-12-05（用户「前端显示很慢」）：
  //   30 天 × 249 行，如果逐点画 <circle> + <title>，就是 1.5 万个 SVG 节点，
  //   Safari 光解析和布局就要好几秒 —— 这是首屏卡的主因。
  //   现在点数 > 10 时【只画折线】（1 个 polyline），中间不再逐点画圆；
  //   点数少（≤10）才保留每点圆点与悬浮数值，那时节点量很小。
  var rr = n > 20 ? 1.0 : (n > 12 ? 1.2 : 1.5);
  if (n <= 10) {
    vals.forEach(function (v, i) {
      if (v == null) return;
      var cx = X(i), cy = Y(v);
      out.push('<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) +
        '" r="' + rr + '" fill="#fff" stroke="#1f6feb" stroke-width="1" ' +
        'vector-effect="non-scaling-stroke">' +
        '<title>' + esc(dates[i]) + '  ' + dimFmt(v, dd.fmt) + '</title></circle>');
    });
  }
  // 末点高亮
  for (var i = vals.length - 1; i >= 0; i--) {
    if (vals[i] != null) {
      out.push('<circle cx="' + X(i).toFixed(1) + '" cy="' + Y(vals[i]).toFixed(1) +
        '" r="2.2" fill="#1f6feb"/>');
      break;
    }
  }
  out.push('</svg>');
  return out.join('');
}


// 每个卡片指标 → 趋势字段。kind 决定 Y 轴量纲与格式化
var T_METRICS = {
  '大网质量得分': { f: 'dayNet',  label: '每日得分', unit: '' },
  '完单量':      { f: 'orders',  label: '完单量',   unit: '单' },
  '出勤骑手数':  { f: 'attendRiders', label: '出勤人数', unit: '人' },
  '人效':        { f: 'efficiency', label: '人效', unit: '单/人' },
  '完全妥投率':  { f: 'likt',     label: '妥投率',   unit: '', rate: true },
  '预测T8准时率':{ f: 't8',       label: 'T8准时率', unit: '', rate: true },
  '单均复合时长':{ f: 'duration', label: '复合时长', unit: 's' },
  '非时效不满意率':{ f: 'dissat', label: '不满意率', unit: '', rate: true, dp: 3 }
};

/* ★ 最适配的整数档位（1-2-2.5-5 × 10^k），用户 2026-10-07。
   例：需要步长 3.7 → 返回 5；需要 0.023 → 返回 0.025。
   这样所有刻度都是"整数"，读数一眼能对上。 */
function niceStep(raw) {
  if (!(raw > 0)) return 1;
  var mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
  var norm = raw / mag;
  var mult = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  return mult * mag;
}
/* 档位需要几位小数：步长 5 → 0 位；0.05 → 2 位 */
function stepDecimals(step) {
  if (step >= 1) return 0;
  return Math.min(6, Math.ceil(-Math.log(step) / Math.LN10));
}

function trendBox() {
  var b = $('trendBox');
  if (!b) return null;
  return b;
}

function openTrend(label) {
  var m = T_METRICS[label];
  if (!m) return;
  var box = trendBox();
  if (!box) return;
  var lv = S.level, key = S.key || '';
  var r = computeRange();
  var ym = r[0].slice(0, 7);
  // ★ 2026-12-04：终点跟 trendRange 走（近七天/本月/近30天），两处口径统一
  var to = trendRange()[1];
  var last = (r[0] > to ? r[0] : to);
  // ★★ 趋势图的取数区间（用户 2026-10-07）：
  //   · 区间模式：跟随【你选的区间】起止 —— 否则选「9/1~10/7」这种跨月区间时，
  //     ym 取的是起始月(9月)、只画到今天，图里只有 7 个点，
  //     既看不到整段数据、也不会触发左右滑动（7 天不滑）。
  //   · 其他模式（今天/昨天/前天/选日期）：仍是【所在月月初 ~ 今天】，"整月趋势"。
  // ★ 2026-11-26：抽到 trendRange()，行内迷你图用同一份，避免两处口径分家。
  var trendFrom = trendRange()[0];
  // ★ 缓存标识要带上取数范围：否则先看「今天」(7点)、再切「区间」(30点)，
  //   lv|key 没变会直接用旧缓存，图里还是那 7 个点、也不会触发滑动。
  var tkey = lv + '|' + key + '|' + trendFrom + '~' + to;
  box.hidden = false;
  TREND.metric = m; TREND.label = label;
  if (!TREND.points || TREND.key !== tkey) {
    box.innerHTML = '<div class="loading">正在加载 ' + esc(label) + ' 的趋势…</div>';
    var aq = ACCT ? 'acct=' + q(ACCT) + '&' : '';
    api('/api/trend?' + aq + 'level=' + q(lv) + '&key=' + q(key) +
        '&from=' + q(trendFrom) + '&to=' + q(to))
      .then(function (j) {
        TREND.points = j.points || [];
        TREND.key = tkey;
        // ★ 顺带把得分回填到卡片：/api/trend 已经算了「当日得分 + 月得分」，
        //   不必再等 /api/scoreboard —— 那是得分出不来 + 首屏慢的根源。
        if (label === '大网质量得分') {
          CUR_SCORE.cur = j.todayBigNet;
          CUR_SCORE.month = j.monthBigNet;
          var hi = $('cards').querySelector('.tcard.hi');
          if (hi) {
            var v = hi.querySelector('.v'), cm = hi.querySelector('.cmp');
            if (v) v.textContent = j.todayBigNet == null ? '—' : Number(j.todayBigNet).toFixed(2);
            if (cm) cm.innerHTML = '<span>全月 ' + (j.monthBigNet == null ? '—' : Number(j.monthBigNet).toFixed(2)) + '</span>';
          }
          drawTrend(label);
          return;
        }
        drawTrend(label);
      })
      .catch(function (e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; });
  } else drawTrend(label);
}

/* ★ 全屏查看趋势图（用户 2026-10-07）。
   用 fixed 铺满视口，而不是 Fullscreen API：后者在 iOS Safari 要用户手势、
   退出后页面布局常出错。滚动时锁住 body，退出还原。 */
function toggleTrendFull(box) {
  if (box.classList.contains('full')) {
    box.classList.remove('full');
    unlockBody();
    return;
  }
  window.__trendScrollY = window.scrollY || 0;
  box.classList.add('full');
  lockBody();
}

/* ★ 导出趋势图为 PNG，表头带【表格结算】（用户 2026-10-07：
     指标名 + 数据区间 + 天数 + 当前对象 + 均值/最新值，单看图不知是什么）。
   做法：SVG 序列化成图片 → 画到 canvas → 拼上表头 → 导出。
   ★ SVG 里样式全是【属性】形式（fill/stroke/font-size…），脱离页面也能正确渲染。 */
function exportTrendImage(box, label, W, H, pad, pts, m) {
  var tip = $('progText');
  var svg = box.querySelector('.tr-scroll svg') || box.querySelector('svg');
  if (!svg) { if (tip) tip.textContent = '图表尚未渲染'; return; }
  try {
    var HEADH = 58;
    var TOTW = W, TOTH = H + HEADH;
    var clone = svg.cloneNode(true);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('viewBox', '0 0 ' + TOTW + ' ' + TOTH);
    clone.setAttribute('width', TOTW);
    clone.setAttribute('height', TOTH);
    var g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    while (clone.firstChild) g.appendChild(clone.firstChild);
    g.setAttribute('transform', 'translate(0,' + HEADH + ')');   // 图表整体下移
    clone.appendChild(g);
    var bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bg.setAttribute('x', 0); bg.setAttribute('y', 0);
    bg.setAttribute('width', TOTW); bg.setAttribute('height', TOTH);
    bg.setAttribute('fill', '#ffffff');
    clone.insertBefore(bg, clone.firstChild);

    var NS = 'http://www.w3.org/2000/svg';
    function T(x, y, t, size, fill, weight) {
      var n = document.createElementNS(NS, 'text');
      n.setAttribute('x', x); n.setAttribute('y', y);
      n.setAttribute('font-size', size); n.setAttribute('fill', fill);
      if (weight) n.setAttribute('font-weight', weight);
      n.textContent = t; clone.appendChild(n);
    }
    // ── 表头：表格结算信息 ──
    var vals = (pts || []).map(function (p) { return p[m.f]; })
      .filter(function (v) { return v != null; });
    var lvName = ({ agency: '整商', district: '商圈片', site: '站点', rider: '骑手' })[S.level] || S.level;
    var scope = S.key ? (S.keyName || S.key) : '（全部）';
    var r0 = pts && pts.length ? pts[0].date : (S.from || '');
    var r1 = pts && pts.length ? pts[pts.length - 1].date : (S.to || '');
    var fmt = function (v) {
      if (v == null) return '—';
      if (m.rate) return (v * 100).toFixed(m.dp || 2) + '%';
      if (m.f === 'score') return Number(v).toFixed(2);
      return Math.abs(v - Math.round(v)) < 0.01 ? String(Math.round(v)) : Number(v.toFixed(2));
    };
    var avg = vals.length ? vals.reduce(function (a, b) { return a + b; }, 0) / vals.length : null;
    var lastV = vals.length ? vals[vals.length - 1] : null;
    T(0, 20, label + '　·　' + lvName, 15, '#111827', 700);
    T(0, 36, '数据区间 ' + r0 + ' ~ ' + r1 + '　·　' + (pts ? pts.length : 0) + ' 天' +
        '　·　当前对象：' + scope, 11, '#6b7280');
    T(0, 51, '均值 ' + fmt(avg) + '　·　最新 ' + fmt(lastV) +
        '　·　单位：' + (m.unit || (m.rate ? '%' : '')), 11, '#b45309');
    var ln = document.createElementNS(NS, 'line');
    ln.setAttribute('x1', 0); ln.setAttribute('y1', HEADH - 0.5);
    ln.setAttribute('x2', TOTW); ln.setAttribute('y2', HEADH - 0.5);
    ln.setAttribute('stroke', '#e5e7eb'); ln.setAttribute('stroke-width', 1);
    clone.appendChild(ln);

    var url = 'data:image/svg+xml;charset=utf-8,' +
      encodeURIComponent(new XMLSerializer().serializeToString(clone));
    var img = new Image();
    img.onload = function () {
      var dpr = 2;
      var cv = document.createElement('canvas');
      cv.width = TOTW * dpr; cv.height = TOTH * dpr;
      var gg = cv.getContext('2d');
      gg.scale(dpr, dpr);
      gg.fillStyle = '#fff'; gg.fillRect(0, 0, TOTW, TOTH);
      gg.drawImage(img, 0, 0);
      if (cv.height < 50) { if (tip) tip.textContent = '内容过高，生成失败'; return; }
      var a = document.createElement('a');
      a.href = cv.toDataURL('image/png');
      a.download = '趋势_' + label + '_' + r0 + '.png';
      document.body.appendChild(a); a.click();
      setTimeout(function () { a.remove(); }, 1000);
      if (tip) tip.textContent = '已导出趋势图（含表格结算表头）';
    };
    img.onerror = function () { if (tip) tip.textContent = '图片生成失败'; };
    img.src = url;
  } catch (e) {
    if (tip) tip.textContent = '图片生成失败：' + ((e && e.message) || e);
  }
}

function closeTrend() {
  var b = trendBox();
  if (!b) return;
  // ★ 2026-10-22：全屏状态下直接点 ✕ 关闭时，原来只做了 b.hidden = true ——
  //   body 上的 .noScroll（overflow:hidden）没清掉、full 类也没摘，
  //   于是【整页再也滑不动】（用户实测：全屏再退出来，页面无法滑动）。
  if (b.classList.contains('full')) {
    b.classList.remove('full');
    window.scrollTo(0, window.__trendScrollY || 0);
  }
  unlockBody();                                   // 幂等，非全屏时也无害
  b.hidden = true;
}

/* ══ 趋势图 SVG 的唯一实现（2026-11-26 重构）════════════════════
 * 大弹窗（drawTrend）和明细展开行（bigTrendSvg）都调这里，
 * 保证两处【一模一样】：同样的整数刻度、同样的标签避让、同样的均值线。
 * 以前是两套画法，展开行那张的刻度是 100%/76.67%/53.33% 这种怪值，
 * 数值标签还互相压字 —— 用户一眼就看出不一样。
 *
 * pts / m 同 drawTrend；opt = { width, height }
 * 返回 { svg, W, H, pad }
 */
function buildTrendSvg(pts, m, opt) {
  opt = opt || {};
  var vals = pts.map(function (p) { return p[m.f]; }).filter(function (v) { return v != null; });
  if (!vals.length) return null;

  // ★ 宽度取【容器宽】与【点数所需宽】的较大者（用户 2026-10-07：电脑端图表好丑）。
  //   原来固定 max(320, 点数*40+96)，在宽屏上图表只占左侧一小块、右侧大片空白；
  //   窄屏上点数多时才需要横向滑动。
  var availW = Math.max(320, (opt.width || 360) - 2);
  var needW = pts.length * 40 + 96;
  var W = Math.max(availW, needW), H = (opt.height || 200);
  // ★ 顶部留白要够：数值标签画在数据点【上方 8px】，最高点恰好落在 pad.t 时
  //   标签会被 SVG 上边界裁掉（用户 2026-10-07："顶部的留白要够"）。
  //   标签字高约 11px + 8px 偏移 ⇒ pad.t 至少 24 才留得住。
  var pad = { l: 44, r: 12, t: 24, b: 26 };
  var iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
  var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
  // ★★ 比率类指标的留白必须【按数据幅度自适应】，不能写死 2 个百分点。
  //   写死 ±0.02 时，不满意率这种【本身就只有 0.1% 量级】的指标会被压平：
  //     数据 0.000%~0.116% → 轴范围 0.000%~2.116%
  //     留白是数据幅度的 17 倍，6 天的起伏看起来是一条直线（用户 2026-10-07 反馈）。
  //   现在按幅度的 30% 留白；幅度为 0（全天都是 0）时给一个小兜底值。
  // ★★ 刻度取【整数档位】，不再按范围任意等分（用户 2026-10-07）。
  //   原来 lo+(hi-lo)*g/4 得到的是 0.529% / 1.058% 这种"随机小数"，
  //   人看着别扭、也不好读数。现在按 1-2-2.5-5-10 × 10^k 选档位，
  //   使所有刻度都落在整数（或比率的整数百分点）上。
  if (m.rate) {
    var rlo = Math.max(0, lo), rhi = Math.min(1, hi);
    if (rhi - rlo < 1e-9) { rhi = rlo + 0.001; }   // 全为0 → 给个兜底跨度
  } else {
    var s0 = (hi - lo) || Math.max(1, Math.abs(hi) * 0.1 || 1);
    lo = lo - s0 * 0.15; hi = hi + s0 * 0.15;
    if (hi - lo < 1e-9) hi = lo + 1;
  }
  var TICKS = 4;
  var step = niceStep((hi - lo) / TICKS);
  // ★★ 刻度必须用【整数格】推算，不能各算各的：
  //   原来 nlo=floor(lo/step)*step、nhi=ceil(hi/step)*step 各自取整，
  //   nhi-nlo 未必是 step 的【整数倍】；再配合 kMax=round((hi-lo)/step)
  //   就可能多画/少画一条，或最后一格间距变短
  //   （用户 2026-10-07：最下面那条网格线与刻度文字对不上）。
  //   现在：先取下界 nlo，再按【向上取整的整数格】算 nhi，保证整除。
  var nlo = Math.floor(lo / step) * step;
  var nGaps = Math.max(1, Math.ceil((hi - nlo) / step - 1e-9));
  var nhi = nlo + nGaps * step;
  if (m.rate) { nlo = Math.max(0, nlo); }
  lo = nlo; hi = nhi;
  var X = function (i) { return pad.l + (pts.length === 1 ? iw / 2 : iw * i / (pts.length - 1)); };
  var Y = function (v) { return pad.t + ih * (1 - (v - lo) / ((hi - lo) || 1)); };
  function fv(v) {
    if (v == null) return '—';
    if (m.rate) return (v * 100).toFixed(m.dp || 2) + '%';
    if (m.f === 'score') return Number(v).toFixed(2);
    return Math.abs(v - Math.round(v)) < 0.01 ? String(Math.round(v)) : Number(v).toFixed(2);
  }

  var out = ['<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" class="trendsvg">'];
  //   用户明确要求"没加滑动/全屏/导出之前对齐就很好"，

  // 网格线：按整数档位等距，不再是任意分数
  var gdec = stepDecimals(step);
  var kMax = nGaps;          // 整数格数（由上面的 nGaps 直接给出，不再用浮点 round）
  for (var g = 0; g <= kMax; g++) {
    var v = lo + step * g, y = Y(v);
    out.push('<line x1="' + pad.l + '" y1="' + y + '" x2="' + (W - pad.r) + '" y2="' + y +
      '" stroke="#eef1f6" stroke-width="1"/>');
    var lab = m.rate
      ? (v * 100).toFixed(Math.max(0, gdec - 2)) + '%'
      : Number(v.toFixed(gdec)).toString();
    // ★ 用 dominant-baseline="middle" 让文字【精确垂直居中】于网格线，
    //   而不是靠 y+3 这个经验值（字号/字体/浏览器不同就会偏几像素）。
    out.push('<text x="' + (pad.l - 5) + '" y="' + y + '" font-size="9" ' +
      'dominant-baseline="middle" fill="#9aa3af" text-anchor="end">' + lab + '</text>');
  }
  // ★ 宽屏下点数少，X 轴别全挤在左边：按可用宽度决定标签间隔，
  //   至少保证每隔 ~46px 有一个日期（否则 7 个点只占图表左侧三分之一）。
  var labelStep = 1;
  if (pts.length > 1) {
    var perPx = (W - pad.l - pad.r) / (pts.length - 1);
    labelStep = Math.max(1, Math.ceil(46 / Math.max(1, perPx)));
  }
  pts.forEach(function (p, i) {
    if (i % labelStep !== 0 && i !== pts.length - 1) return;
    //   X(0) 就在 x=0 处，anchor=middle 会有一半落在画布外被裁掉（用户 2026-10-07）。
    var da = (i === 0) ? 'start' : (i === pts.length - 1) ? 'end' : 'middle';
    out.push('<text x="' + X(i) + '" y="' + (H - 8) + '" font-size="9" fill="#9aa3af" text-anchor="' + da + '">' +
      p.date.slice(5) + '</text>');
  });
  // 折线
  var seg = [], poly = [];
  pts.forEach(function (p, i) {
    var v = p[m.f];
    if (v == null) { if (poly.length > 1) seg.push(poly); poly = []; return; }
    poly.push(X(i) + ',' + Y(v));
  });
  if (poly.length > 1) seg.push(poly);
  seg.forEach(function (s) {
    out.push('<polyline points="' + s.join(' ') + '" fill="none" stroke="#1f6feb" stroke-width="2.2"/>');
  });
  // ★ 把折线拆成线段，供标签避让用（用户 2026-10-07：标签被折线压住看不清）
  var SEG = [];
  seg.forEach(function (s) {
    for (var i = 1; i < s.length; i++) {
      var a = s[i - 1].split(','), b = s[i].split(',');
      SEG.push([+a[0], +a[1], +b[0], +b[1]]);
    }
  });
  // 已占位区域（均值标签先占，数据标签后占并互相避让）
  var PLACED = [];
  function txtW(s) {                       // 估算文字宽度：中文按字号、数字约 0.6
    var w = 0;
    for (var i = 0; i < s.length; i++) w += s.charCodeAt(i) > 255 ? 9.6 : 5.9;
    return w;
  }
  // 线段与矩形是否相交（沿线采样 12 个点，够用且快）
  function hitsLine(x1, y1, x2, y2, r) {
    for (var i = 0; i <= 12; i++) {
      var t = i / 12, px = x1 + (x2 - x1) * t, py = y1 + (y2 - y1) * t;
      if (px >= r.x - 2 && px <= r.x + r.w + 2 && py >= r.y - 2 && py <= r.y + r.h + 2) return true;
    }
    return false;
  }
  function clash(r) {
    for (var i = 0; i < SEG.length; i++) {
      var g = SEG[i];
      if (hitsLine(g[0], g[1], g[2], g[3], r)) return true;
    }
    for (var j = 0; j < PLACED.length; j++) {
      var q = PLACED[j];
      if (r.x < q.x + q.w + 3 && r.x + r.w + 3 > q.x &&
          r.y < q.y + q.h + 2 && r.y + r.h + 2 > q.y) return true;
    }
    return false;
  }
  // ★★ 平均值虚线（用户 2026-10-07）：一条橙红虚线标出算术平均，
  //   右边带一个标签。只画在【有≥2 个有效值】且落在轴范围内时。
  //   放在折线之后、点之前，保证虚线压在折线上方可见但标签不被点盖住。
  var vlist = vals.filter(function (v) { return v != null; });
  if (vlist.length >= 2) {
    var avg = vlist.reduce(function (a, b) { return a + b; }, 0) / vlist.length;
    if (avg >= lo && avg <= hi) {
      var ay = Y(avg);
      out.push('<line x1="' + pad.l + '" y1="' + ay + '" x2="' + (W - pad.r) + '" y2="' + ay +
        '" stroke="#f59e0b" stroke-width="1.4" stroke-dasharray="5 4"/>');
      var alab = m.rate
        ? '均 ' + (avg * 100).toFixed(Math.max(1, stepDecimals(step))) + '%'
        : '均 ' + (Math.abs(avg - Math.round(avg)) < 0.01 ? Math.round(avg) : Number(avg.toFixed(2)));
      // ★ 标签尽量【靠中间】摆（用户 2026-10-07），且不与折线重叠。
      //   原来固定贴最右端，正好压在上升段折线和末点数值上（截图里 95.46% 被糊住）。
      //   做法：沿虚线在中间区域取若干候选位，逐个测冲突，取第一个干净的位置；
      //   全都冲突时退到最右，并【上下位移】让开。
      var aw = txtW(alab), ah = 10;
      var midX = pad.l + iw * 0.5;
      // 候选位：先【正中间本身】，再 0.15/0.30/0.45 左右展开，最后最右兜底。
      //   原来写成 frac 从 0.5 起、push(midX ± iw*frac)，
      //   第一个候选就是 midX+0.5*iw（贴着右边缘），真正的中轴 0.5 反被跳过 ——
      //   于是均值标签总被挤到最右，压在折线上（用户 2026-10-07 反馈）。
      var candX = [midX], frac;
      for (frac = 0.15; frac <= 0.46; frac += 0.15) {
        candX.push(midX + iw * frac);
        candX.push(midX - iw * frac);
      }
      candX.push(W - pad.r - 2);
      var axy = ay - 5, chosen = null;
      for (var ci = 0; ci < candX.length && !chosen; ci++) {
        var cx = Math.max(pad.l + 2, Math.min(W - pad.r - 2, candX[ci]));
        // 上下各试三个位置
        var offs = [-5, -16, 9, -27, 20];
        for (var oi = 0; oi < offs.length && !chosen; oi++) {
          var r = { x: cx - aw / 2, y: ay + offs[oi] - ah, w: aw, h: ah };
          if (!clash(r)) chosen = { x: cx, y: ay + offs[oi], r: r };
        }
      }
      if (!chosen) {
        var r2 = { x: W - pad.r - 2 - aw, y: ay - 5 - ah, w: aw, h: ah };
        chosen = { x: W - pad.r - 2, y: ay - 5, r: r2 };
      }
      PLACED.push(chosen.r);
      out.push('<text x="' + chosen.x + '" y="' + chosen.y + '" font-size="9" fill="#b45309"' +
        ' text-anchor="middle" font-weight="600" stroke="#fff" stroke-width="2.4"' +
        ' paint-order="stroke">' + alab + '</text>');
    }
  }
  // ★ 点 + tooltip + 【每点数值标签】
  //   点少时全标；点多时隔点标，避免挤成一团互相遮挡。
  //   标签画在点的【正上方】，折线不会压住文字；且用白描边保证叠在网格线上也清晰。
  // ★ 2026-10-27（用户要求）：每个日期的点都要有数值标注，不再隔点省略。
  var stepLbl = 1;
  pts.forEach(function (p, i) {
    var v = p[m.f]; if (v == null) return;
    out.push('<circle cx="' + X(i) + '" cy="' + Y(v) + '" r="2.6" fill="#1f6feb">' +
      '<title>' + p.date + '  ' + esc(m.label) + ' ' + fv(v) + m.unit + '</title></circle>');
    if (i % stepLbl !== 0 && i !== pts.length - 1) return;
    // ★ 标签避让：默认在点上方；与折线/均值标签/其他标签冲突就上下挪。
    //   用户 2026-10-07：数值压在折线上、彼此叠在一起都看不清。
    var txt = fv(v), tw = txtW(txt), th = 11, lx = X(i);
    var anchor = 'middle';
    if (i === pts.length - 1) { anchor = 'end'; lx = Math.min(lx, W - pad.r - 1); }
    else if (i === 0) { anchor = 'start'; lx = Math.max(lx, pad.l - 20); }
    var bx = anchor === 'end' ? lx - tw : anchor === 'start' ? lx : lx - tw / 2;
    var offs = [-8, 15, -19, 26, -30, 37];
    // ★ 别压到 X 轴日期行（用户 2026-10-07：数值叠在 10-02/10-06 上）。
    //   绘图区底部 = H - pad.b，标签底边不能越过它。
    var bottomLimit = H - pad.b - 2;
    var topLimit = 3;          // 标签顶边距画布顶至少 3px（不被裁即可）
    var put = null;
    for (var oi = 0; oi < offs.length && !put; oi++) {
      var ty = Y(v) + offs[oi];
      if (ty - th < topLimit || ty + 2 > bottomLimit) continue;   // 越界，换一档
      var r = { x: bx, y: ty - th, w: tw, h: th };
      if (!clash(r)) put = { y: ty, r: r };
    }
    if (!put) { put = { y: Y(v) - 8, r: { x: bx, y: Y(v) - 8 - th, w: tw, h: th } }; }
    PLACED.push(put.r);
    out.push('<text x="' + lx + '" y="' + put.y + '" font-size="10" font-weight="600"' +
      ' fill="#1f6feb" text-anchor="' + anchor + '" stroke="#fff" stroke-width="2.6"' +
      ' paint-order="stroke">' + txt + '</text>');
  });
  out.push('</svg>');
  return { svg: out.join(''), W: W, H: H, pad: pad };
}

function drawTrend(label) {
  var m = T_METRICS[label];
  var pts = TREND.points || [];
  var box = trendBox();
  if (!pts.length) { box.innerHTML = '<div class="empty">该区间暂无数据</div>'; return; }
  var built = buildTrendSvg(pts, m, {
    width: (box.clientWidth || (box.parentElement && box.parentElement.clientWidth) || 360),
    height: 200
  });
  if (!built) { box.innerHTML = '<div class="empty">该指标暂无数据</div>'; return; }
  var W = built.W, H = built.H, pad = built.pad;
  var out = [built.svg];


  // ★★★ 滑动【仅在数据太挤时启用】（用户 2026-10-07 明确要求）
  //   判定：按点数算出的"不挤"宽度 > 容器宽度 ⇒ 点太多、横向放不下 ⇒ 才开滚动。
  //   实现只用 overflow-x:auto，【不动 SVG 坐标系、不拆 SVG、不改任何样式】——
  //   所以没触发滑动的场景，显示与现在【完全一致】。
  //   判定要【两个条件同时满足】（用户 2026-10-07："超过7天没触左右滑动"）：
  //     ① 天数 > 7      —— 7 天及以内怎么都放得下，不该出现滚动条
  //     ② 需要的宽度 > 容器宽 —— 宽屏上 30 天也可能装得下，那就不必滑
  //   只用 needW > availW 的话，手机上 7 天（376 vs 360px）就会误触发。
  var needW = pts.length * 40 + 96;
  // ★ 可用宽度取【父容器】而不是 trendBox 自己：trendBox 在未展开/未布局时
  //   clientWidth 会是 0（本地实测整条祖先链都是 0），回退到硬编码 360
  //   在真实手机上必然不准 —— 平板 800px 时就会误判成"很挤"。
  var host = box.parentElement || box;
  var availW = host.clientWidth || box.clientWidth || 0;
  // ★★★ 布局未就绪（clientWidth=0）时，必须回退到【一个"不挤"的默认宽】，
  //   而不能回退到 needW —— 那会让 crowded = needW > needW = false，
  //   37 天的长图永远不加 .on、不滑动（用户 2026-10-07 实测：37天无滚动条）。
  //   回退 360：此时判定为"可能挤"，再交给下方 rAF 复核用真实宽度收尾。
  if (!availW) availW = 360;
  var crowded = pts.length > 7 && needW > availW;
  var head = '<div class="tr-head"><b>' + esc(label) + '</b>' +
    '<span class="hint">' + pts.length + ' 天 · ' + pts[0].date + ' ~ ' + pts[pts.length - 1].date +
    (crowded ? '　·　可左右滑动' : '') + '</span>' +
    '<button class="mini tr-act" data-trfull title="全屏">⛶</button>' +
    '<button class="mini tr-act" data-trimg title="导出图片">⬇</button>' +
    '<button class="mini tr-close">✕</button></div>';
  box.innerHTML = head +
    '<div class="tr-scroll' + (crowded ? ' on' : '') + '">' + out.join('') + '</div>';
  // ★ 布局完成后【复核】滑动：drawTrend 可能在布局未就绪时跑（clientWidth=0），
  //   首屏判断可能漏开滑动。这里用 requestAnimationFrame 等真实布局算完再复查一次，
  //   —— 否则 37 点的长图也会因为初始 clientWidth=0 而不触发滚动（用户 2026-10-07）。
  (function () {
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        var wrap = box.querySelector('.tr-scroll');
        var svgEl = box.querySelector('.tr-scroll svg');
        if (!wrap || !svgEl) return;
        var need = +svgEl.getAttribute('width') || needW;
        // ★ real 必须取【盒子可见宽度】，不能取 wrap.clientWidth：
        //   .tr-scroll 里只有那个 SVG，子元素比它宽时 clientWidth 会跟着
        //   撑到 1576（inline 子元素撑开父级），need>real 就永远为假，
        //   滑动条永远加不上。真正决定"要不要滑"的是【可见区域宽】。
        var real = box.clientWidth || host.clientWidth || 0;
        var on = pts.length > 7 && need > real;
        wrap.classList.toggle('on', on);
        var hintEl = box.querySelector('.tr-head .hint');
        if (hintEl) hintEl.textContent = pts.length + ' 天 · ' +
          (pts.length ? pts[0].date + ' ~ ' + pts[pts.length - 1].date : '') +
          (on ? '　·　可左右滑动' : '');
      });
    });
  })();
  box.querySelector('.tr-close').onclick = function (e) { e.stopPropagation(); closeTrend(); };
  var fb = box.querySelector('[data-trfull]');
  if (fb) fb.onclick = function (e) { e.stopPropagation(); toggleTrendFull(box); };
  var ib = box.querySelector('[data-trimg]');
  if (ib) ib.onclick = function (e) {
    e.stopPropagation();
    exportTrendImage(box, label, W, H, pad, pts, m);
  };
}
/* ── 取数：卡片 + 明细列表 ────────────────────────────────────────
 * ★ 这两个函数（loadAll / loadCards）曾被我用 Python 切片替换时误删过，
 *   页面不报错、列表也不动，只是卡片永远停在「加载中…」——极难察觉。
 *   改这个文件请优先用 file_edit，别用脚本做区间替换。 */
function loadAll() {
  var r = computeRange();
  S.from = r[0]; S.to = r[1];
  $('rangeText').textContent = r[0] === r[1] ? r[0] : (r[0] + ' ~ ' + r[1]);
  $('heroSub').textContent = '数据区间 ' + (r[0] === r[1] ? r[0] : (r[0] + ' ~ ' + r[1])) +
    ' · ' + ({ agency: '整商', district: '商圈片（UB考核单位）', site: '站点', rider: '骑手' })[S.level];
  loadCards(r[0], r[1], true);
  loadScore();
  loadRt();
  loadTodo();          // ★ 2026-11-05：切账号/换日期都要重拉待办
  // ★ 2026-11-13：骑手管理页开着的时候换账号，必须立刻按新账号重拉，
  //   否则界面还停在上一个代理商的骑手名册。
  try {
    var hv = $('hrView');
    if (hv && !hv.hidden) { hrLoad(); }
  } catch (e) {}
  // ★ 预取得分：/api/trend 顺带返回「当日 + 月度」得分（约 60ms），
  //   比等 /api/scoreboard 快一个数量级，卡片上的大网得分不用再空着。
  prefetchScore(r[0], r[1]);
  loadKpi(r[0], r[1]);
}

/* ★ 骨架屏：等 /api/metrics（~0.3s，弱网更久）时先把卡片位占住，
   避免"加载中…"一行字 → 6 张卡片 的跳版。 */
function skCards(n) {
  var one = '<div class="sk-card"><div class="sk sk-k"></div>' +
            '<div class="sk sk-v"></div><div class="sk sk-d"></div></div>';
  var h = '';
  for (var i = 0; i < (n || 6); i++) h += one;
  return h;
}

/* withList=false 时不重渲列表 —— 点对象时列表内容没变，重复渲会把选中态闪掉。 */
/* ══ 2026-12-05 · 首页（用户：一打开就知道今天各种数据怎么样）═════════
 * 一个请求 /api/home 拿全：质量 / 财务 / 人事 / 待办 / 同步。
 * 全部本地 SQL 聚合，目标 <300ms；平台接口（排班/罗盘）首页不碰。
 * 每个模块右上角有「进」按钮，点了切到对应视图 —— 首页只负责「看一眼」。 */
var HOME = { view: 'home', data: null, loading: false };
/* ★ 2026-12-07：点击「催单/取消/急单/异常」徽章 → 下方列表只显示该类单。
   再点一次取消筛选。数据来自后端 warnList（带标记但不在超时窗口内的单）。 */
var WARN_F = '';
/* ★ 2026-12-07（用户「其余几单点击后也要能看到呀」）：预警列表默认只铺前 4 张，
   点「其余 N 单」展开全部，再点「收起」回去。 */
var ALERT_ALL = false;
function alertsShowAll() {
  ALERT_ALL = !ALERT_ALL;
  if (HOME.alerts) renderAlerts(HOME.alerts);
  loadDeliver();
}
function setView(v) {
  // ★★ 2026-12-15 改版 v2：一级导航 = 底部 3 tab（首页 / 运营 / 管理）
  HOME.view = (v === 'ops' || v === 'mng') ? v : 'home';
  document.body.classList.toggle('view-ops', HOME.view === 'ops');
  document.body.classList.toggle('view-home', HOME.view === 'home');
  document.body.classList.toggle('view-mng', HOME.view === 'mng');
  var btns = document.querySelectorAll('#viewTabs button');
  for (var i = 0; i < btns.length; i++) {
    btns[i].classList.toggle('on', btns[i].getAttribute('data-view') === HOME.view);
  }
  try { localStorage.setItem('fs_view', HOME.view); } catch (e) {}
  var hs = $('heroSheet'); if (hs) hs.hidden = true;
  var mv = $('mngView'); if (mv) mv.hidden = (HOME.view !== 'mng');
  if (HOME.view === 'home') loadHome();
  else if (HOME.view === 'ops') {
    if (!$('opsSummary') || !$('opsSummary').innerHTML) renderOpsSummary();
  } else renderMng();
  updateChip();
  if (HOME.view === 'ops') updateFiltTxt();
  try { window.scrollTo({top: 0, behavior: 'instant'}); } catch (e) { window.scrollTo(0, 0); }
}

/* ★★ 2026-12-15：顶栏状态胶囊（账号 · 时间）+ 点开原 hero 面板 */
function updateChip() {
  var t = $('chipTxt'), d = $('chipDot');
  if (!t) return;
  var act = null;
  try {
    var L = ACC.list || [];
    // ★ 2026-12-15：原来只按 ACC.active 找，账号列表还没回来 / active 对不上就会
    //   显示「未配置账号」。改成：active → ACCT → 第一个 → 才判空。
    act = L.filter(function (a) { return a.id === (ACC.active || ACCT); })[0] ||
          L.filter(function (a) { return a.id === ACCT; })[0] || L[0] || null;
  } catch (e) {}
  var nm = (act && (act.user || act.agencyName || act.accountMask));
  if (!nm) {
    try { nm = localStorage.getItem('fs_acct_name') || ''; } catch (e) {}
  }
  if (!nm) nm = (ACC.list && ACC.list.length) ? '未配置账号' : (ACCT ? '已登录' : '加载中…');
  var now = new Date();
  t.textContent = nm + ' · ' + ('0' + now.getHours()).slice(-2) + ':' + ('0' + now.getMinutes()).slice(-2);
  if (d) {
    d.className = 'dot' + (act ? (act.status === 'ok' ? '' : ' bad') : ' mut');
  }
}
function toggleHeroSheet() {
  var hs = $('heroSheet');
  if (!hs) return;
  hs.hidden = !hs.hidden;
  if (!hs.hidden) updateChip();
}

/* ★★ 2026-12-15：管理页 —— 把原来散在运营页底部 / 顶部 emoji 图标的入口
   全部收进一屏列表（每行 56px，点击直接调原来的功能函数，逻辑一点不改）。 */
function renderMng() {
  var box = $('mngView');
  if (!box) return;
  function row(ic, label, fn, sub) {
    return '<div class="mrow" onclick="' + fn + '">' +
      '<span class="ic">' + ic + '</span><span>' + label + '</span>' +
      (sub ? '<span class="sub">' + sub + '</span>' : '') +
      '<span class="arr">›</span></div>';
  }
  box.innerHTML =
    '<div class="mcard">' +
      row('📅', '排班', 'schedOpen()') +
      row('💰', '财务账单', "bizGo('fin')") +
      row('👥', '骑手 / 三方人资', "bizGo('hr')") +
      row('⚠', '违规明细', 'openVio()') +
      row('📍', '送达定位偏差', "openDeliver('')") +
    '</div>' +
    '<div class="mtitle" style="margin:2px 4px 6px">运营工具</div>' +
    '<div class="mcard">' +
      row('<i class="oico blue">履</i>', '今日履约质量（T0）', 'openT0()', '实时') +
      row('<i class="oico amber">租</i>', '物资租用记录', 'openRent()') +
      row('<i class="oico green">证</i>', '健康证待处理', 'openHealth()') +
      row('<i class="oico red">车</i>', '合规车电审核', 'openVehicle()') +
      row('<i class="oico violet">运</i>', '运力规模汇总', 'openCap()') +
    '</div>' +
    '<div class="mcard">' +
      row('🩺', '模块体检', 'hmAll()') +
      row('↻', '刷新今日数据', "document.getElementById('btnPull').click()") +
      row('⚙', '账号与设置', "document.getElementById('btnCfg').click()") +
    '</div>' +
    '<div class="mtitle">数据同步 / 存储占用在「运营」页最下面；账号切换点右上角胶囊。</div>';
}

/* ★★ 2026-12-18（用户「每次刷新网页这些模块都要慢慢出来么」）：
   首页各模块都做一层 localStorage 缓存（stale-while-revalidate）——
   刷新网页先用上次数据秒开，后台网络返回后再静默替换。
   按 账号 分 key，避免切换账号看到别的账号的旧数。 */
var SWR_P = 'fs_swr_';
function swrKey(k) { return SWR_P + (ACCT || '_') + '_' + k; }
function swrGet(k) {
  try {
    var s = localStorage.getItem(swrKey(k));
    if (!s) return null;
    var o = JSON.parse(s);
    return (o && o.at && o.d) ? o : null;
  } catch (e) { return null; }
}
function swrSet(k, d) {
  try { localStorage.setItem(swrKey(k), JSON.stringify({ at: Date.now(), d: d })); } catch (e) {}
}

function loadHome(force) {
  if (HOME.loading && !force) return;
  HOME.loading = true;
  var box = $('homeView');
  if (!box) return;
  /* 先用上次的缓存把整页画出来（秒开），网络请求照常发，回来再覆盖 */
  if (!HOME.data) {
    var _ch = swrGet('home');
    if (_ch) {
      HOME.data = _ch.d;
      if (!HOME.alerts) {
        var _ca = swrGet('alerts');
        if (_ca) HOME.alerts = _ca.d;
      }
      renderHome(_ch.d);
    }
  }
  if (!HOME.data) box.innerHTML = '<div class="hm-sec"><div class="hm-head"><h3>正在汇总…</h3></div></div>';
  // ★ 2026-12-16：CF 网关偶发 10~20 秒才回（实测 4 次里 1 次 20s 超时）；
  //   默认 15 秒超时会让首页直接「汇总失败 AbortError」。首页这条放宽到 25 秒。
  api('/api/home' + (ACCT ? '?acct=' + q(ACCT) : ''),
      { timeout: String(API || '').indexOf('158.178.244.142') >= 0 ? 9000 : 25000 })
    .then(function (j) {
      HOME.loading = false;
      if (!j || j.ok === false) {
        box.innerHTML = '<div class="hm-sec"><div class="hm-head"><h3>汇总失败</h3></div>' +
          '<div class="hm-row"><span class="lbl">' + esc((j && j.error) || '接口无响应') + '</span></div></div>';
        return;
      }
      HOME.data = j;
      swrSet('home', j);
      renderHome(j);
      // 超时预警：只读服务端缓存（绝不在首页请求里跑长轮询）
      loadDeliver();          // 配送中 / 送达偏差（实时区，和预警一起刷）
      api('/api/alerts' + (ACCT ? '?acct=' + q(ACCT) : ''))
        .then(function (a) { HOME.alerts = a; swrSet('alerts', a); renderAlerts(a); loadDeliver(); })
        .catch(function () {});
    })
    .catch(function (e) {
      HOME.loading = false;
      var msg = String(e && e.message || e);
      var isTo = /abort|timeout/i.test(msg);
      box.innerHTML = '<div class="hm-sec"><div class="hm-head"><h3>' +
        (isTo ? '接口超时（25 秒没响应）' : '汇总失败') + '</h3></div>' +
        '<div class="hm-row"><span class="lbl">' +
        (isTo ? '服务器线路抖动或接口繁忙 —— 稍等一下点下面重试'
              : esc(msg.slice(0, 80))) + '</span></div>' +
        '<div class="hm-row"><span class="lbl">接口：' + esc((API || location.origin).replace(/^https?:\/\//, '')) +
        '</span><span class="go" onclick="loadHome(true)">重试</span></div></div>';
    });
}

/* ═══════════ 运营页汇总（2026-12-10 从首页搬来的）═══════════
   用户原话：「首页主看板，运营主功能」。
   这几块的共同点：都不是"今天"的事 —— 违规是近 3 天滚动、账单和名册是月度、
   数据同步是运维视角。放首页会把「今天几单」淹没，放运营页正合适。 */
/* ── 业务摘要三小卡（首页）：质量 / 财务 / 人事 ───────────────────────
   只保留「能一眼判断好坏」的两三个数；明细按钮跳到对应整屏视图。
   数据全部来自 /api/home 同一次响应，不额外发请求。 */
function renderBizCards(j) {
  var box = $('bizSec');
  if (!box) return;
  if (!j) { box.innerHTML = ''; return; }
  var card = function (title, rows, goTxt, goAct) {
    return '<div class="biz-card"><div class="bh"><span>' + title + '</span>' +
      (goTxt ? '<span class="go" onclick="' + goAct + '">' + goTxt + '</span>' : '') +
      '</div>' + rows.map(function (r) {
        return '<div class="brow"><span>' + r[0] + '</span><b class="' +
          (r[2] || '') + '">' + r[1] + '</b></div>';
      }).join('') + '</div>';
  };
  var h = '';

  // 质量：违规单（近 3 天）+ 待申诉
  var v3 = (j.vio && j.vio.d3) || null;
  var qc = j.qc || null;
  var qRows = [];
  if (v3 && v3.n) {
    qRows.push(['违规单·近3天', num(v3.n) + ' 单']);
    qRows.push(['涉及金额', _money(v3.amount) + ' 元']);
    qRows.push(['待申诉', num(v3.appealable) + ' 单', v3.appealable > 0 ? 'warn' : '']);
  }
  if (qc && qc.n) {
    qRows.push(['抽检不合格', num(qc.bad) + ' / ' + num(qc.n), qc.bad > 0 ? 'warn' : '']);
  }
  if (qc && qc.waitPunish) {
    qRows.push(['待处罚', num(qc.waitPunish) + ' 次' + (qc.amount ? ' · ' + _money(qc.amount) : ''), 'warn']);
  }
  h += card('质量', qRows.length ? qRows : [['状态', '暂无数据']], '违规明细 ›', 'openVio()');

  // 财务
  var f = j.fin;
  h += card('财务',
    f ? [['账单月份', esc(f.ym || '—')],
         ['骑手', num(f.riders) + ' 人'],
         ['完单', num(f.orders)],
         ['账单总额', _money(f.amount) + ' 元']]
      : [['状态', '暂无数据']],
    '账单 ›', "bizGo('fin')");

  // 人事
  var hr = j.hr;
  h += card('人事',
    hr ? [['名册', num(hr.all) + ' 人'],
          ['在职', num(hr.onJob) + ' 人', 'ok'],
          ['30天离职', num(hr.left30) + ' 人' + (hr.selfQuit30 ? ' · 自离 ' + num(hr.selfQuit30) : ''),
           hr.left30 > 20 ? 'warn' : '']]
       : [['状态', '暂无数据']],
    '名册 ›', "bizGo('hr')");

  box.innerHTML = h;
}

function bizGo(k) {
  var b = k === 'fin' ? $('btnFin') : $('btnHr');
  if (b) b.click();
}

/* ── 系统状态一行：数据截止 / 缺口 / 存储 / 同步 ───────────────────── */
function renderSysLine(j) {
  var box = $('sysSec');
  if (!box) return;
  if (!j) { box.innerHTML = ''; return; }
  var sy = j.sync || {};
  var st = j.storage || {};
  var hm = (j.modules && j.modules.mods) || {};
  var bad = [], warn = [];
  Object.keys(hm).forEach(function (k) {
    var m = hm[k];
    if (!m) return;
    if (m.state === 'bad') bad.push(m.label || k);
    else if (m.state === 'warn') warn.push(m.label || k);
  });
  var dot = bad.length ? '#dc2626' : (warn.length ? '#f59e0b' : '#16a34a');
  var dotTxt = bad.length ? (bad.length + ' 项异常') :
    (warn.length ? (warn.length + ' 项告警') : '全部正常');
  var gap = sy.gaps ? (sy.gaps + ' 天没更新') : (sy.todayEmpty ? '今天还没单' : '无缺口');
  var h = '<div class="sys-line">' +
    '<span><i style="background:' + dot + '"></i>服务 <b>' + esc(dotTxt) + '</b>' +
      (bad.length ? '（' + esc(bad.slice(0, 2).join('、')) + '）' : '') + '</span>' +
    '<span>数据截至 <b>' + esc(sy.through || sy.latest || '—') + '</b></span>' +
    '<span>缺口 <b style="color:' + (sy.gaps || sy.todayEmpty ? '#c2410c' : 'inherit') + '">' +
      esc(gap) + '</b></span>' +
    '<span>库内运单 <b>' + fmtNumShort(sy.rows || 0) + '</b></span>' +
    (st.mb ? '<span>占用 <b>' + st.mb + ' MB</b> · ' + num(st.days) + ' 天</span>' : '') +
    '<span style="margin-left:auto;cursor:pointer;color:var(--blue)" ' +
      'onclick="hmAll()">体检 ›</span>' +
    '</div>';
  box.innerHTML = h;
}

function renderOpsSummary(j) {
  var box = $('opsSummary');
  if (!box) return;
  j = j || HOME.data;
  if (!j) { box.innerHTML = ''; return; }

  /* ★ 2026-12-15 改版 v2：功能入口全部搬到「管理」tab（renderMng），
     运营页只留考核数据 + 数据同步。 */
  var h = '';

  /* ② 数据同步 + 存储：运维视角，留在运营页 */
  if (j.sync) {
    var sy = j.sync, ok = (!sy.gaps && !sy.todayEmpty);
    h += '<section class="panel"><div class="todo-head"><h2>数据同步 ' +
      '<span class="hint">给自己看的：数据到哪天、有没有断档</span></h2></div>' +
      '<div class="hm-rows">' +
      (sy.through ? '<div class="hm-row"><span class="lbl">今日数据</span><span class="val">截至 ' +
        esc(sy.through) + '</span></div>' : '') +
      '<div class="hm-row"><span class="lbl">最新日期</span><span class="val">' + esc(sy.latest || '—') + '</span></div>' +
      '<div class="hm-row' + (ok ? '' : ' warn') + '"><span class="lbl">缺口</span><span class="val">' +
      (sy.gaps ? sy.gaps + ' 天未更新' : (sy.todayEmpty ? '今天还没单' : '无')) + '</span></div>' +
      '<div class="hm-row"><span class="lbl">库内运单</span><span class="val">' + fmtNumShort(sy.rows) + '</span></div>' +
      (j.storage && j.storage.mb ? '<div class="hm-row"><span class="lbl">数据占用</span><span class="val">' +
        j.storage.mb + ' MB<em>' + num(j.storage.days) + ' 天 · ' + num(j.storage.waybill) + ' 单</em></span></div>' : '') +
      '</div></section>';
  }
  box.innerHTML = h;
}

/* 环比：两个数都有效才给箭头 */
function _delta(cur, prev, dp) {
  if (cur == null || prev == null) return '';
  var dv = (cur - prev) * 100;                 // 比例差 → 百分点(pp)
  var up = dv >= 0;
  var t = Math.abs(dv).toFixed(dp == null ? 2 : dp);
  return '<span class="d ' + (up ? 'up' : 'down') + '">' + (up ? '↑' : '↓') + t + 'pp</span>';
}

function _money(v) {
  if (v == null) return '—';
  if (v >= 10000) return (v / 10000).toFixed(1) + '万';
  return Number(v).toLocaleString('zh-CN');
}

/* ★ 2026-12-05：实时超时预警（T0）。数据来自调度台长轮询，
   服务端每 55 秒刷一次，前端只读缓存 —— 所以这里是"秒回"，
   点「刷新」才会同步跑一次（约 8 秒）。 */
function alertHhmm(ms) {
  if (!ms) return '';
  var d = new Date(ms);
  return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
}
/* ★ 2026-12-06（用户要求）：预测标 —— 平台实时预测送达 vs 平台期望送达的差。
   >8 分钟红（大概率要超）/ 0~8 分钟黄（紧）/ <0 绿（能提前到）。 */
function alertPdelta(r) {
  if (!r.predict || !r.promise) return '';
  var d = (r.predict - r.promise) / 60000;
  var cls = d > 8 ? 'p-red' : (d >= 0 ? 'p-yel' : 'p-grn');
  var txt = (d >= 0 ? '+' : '') + d.toFixed(1);
  return '<em class="pdelta ' + cls + '" title="平台预测比期望送达晚 ' + txt +
    ' 分钟">预测 ' + txt + ' 分</em>';
}
/* ★ 2026-12-18（用户「距离商家多少米，距离顾客多少米」）：1km 以内按米显示 */
function alertDist(km) {
  if (km == null || !isFinite(km)) return '';
  if (km < 1) return Math.round(km * 1000) + ' 米';
  return Number(km).toFixed(1) + 'km';
}

function alertOneCard(r) {
  // ★ 2026-12-07：用户反馈单（异常盒子）多数是已完成单，
  //   显示"超时 1238 分"只会误导 —— 它要的是「待处理」，不是超时。
  var isFb = !!(r.fb && r.fb.length);
  var isLate = !isFb && r.lateMin != null;
  var seq = r.seq ? '#' + r.seq : (r.trackingId || '').slice(-6);
  // ★ 2026-12-07：反馈单的完单时间要带日期 ——
  //   很多反馈单是昨天/前天的单，只显示 19:53 会让人以为是今天。
  function alertHhmm2(ms) {
    if (!ms) return '';
    var d = new Date(ms), n = new Date();
    var hm = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
    var sameDay = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth()
      && d.getDate() === n.getDate();
    if (sameDay) return hm;
    var y = new Date(n.getTime() - 86400000);
    if (d.getFullYear() === y.getFullYear() && d.getMonth() === y.getMonth()
        && d.getDate() === y.getDate()) return '昨天 ' + hm;
    return ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2) + ' ' + hm;
  }
  var leftTxt = isFb
    ? (r.done ? '已完单 ' + alertHhmm2(r.done) : '待处理')
    : (isLate
      ? '超时 ' + (r.lateMin < 1 ? '不到1' : Math.round(r.lateMin)) + ' 分'
      : '剩 ' + (r.leftMin < 1 ? '不到1' : Math.round(r.leftMin)) + ' 分');
  var DUP = { '即将超时': 1, '已超时': 1, '高价值': 1, 'gjz': 1 };
  var tags = [];
  // ★ 2026-12-06：卡点 —— 靠骑手实时位置判断，比任何标签都直接
  //   shop = 人在店门口却没取到货（催商家）；rider = 还没到店（催骑手）
  if (r.stuck === 'shop') tags.push('<em class="t-shop">卡在商家</em>');
  else if (r.stuck === 'rider') tags.push('<em class="t-rider">骑手未到店</em>');
  else if (r.stuck === 'near') tags.push('<em class="t-near">已到楼下</em>');
  if (isLate) tags.push('<em class="t-late">已超时</em>');
  else if (!isFb && r.leftMin != null && r.leftMin <= 15) tags.push('<em class="t-risk">即将超时</em>');
  // ★ 2026-12-06：报备原因（重写卡片时弄丢了，用户反馈「看不到异常报备的标签」）
  if (r.report && r.report.length) {
    r.report.slice(0, 2).forEach(function (x) {
      var nm = x && x.reason;
      if (nm && !DUP[nm]) {
        DUP[nm] = 1;
        tags.push('<em class="' + (r.blame === 'shop' ? 't-shop' : 't-rkn') + '">' +
          esc(nm) + '</em>');
      }
    });
  }
  // ★ 2026-12-07：卡片自带类别标签（急单/催单/取消/异常），
  //   不筛选时也能一眼看出这单为什么被盯上
  (r.kinds || []).forEach(function (k) {
    var KM = { rush: '急单', urge: '催单', cxl: '取消', exc: '异常' };
    if (KM[k] && !DUP[KM[k]]) {
      DUP[KM[k]] = 1;
      tags.push('<em class="t-kind t-kind-' + k + '">' + KM[k] + '</em>');
    }
  });
  // ★ 2026-12-07：异常的中文描述（商户未按时出餐 / 长时间未取餐）优先显示
  (r.abnWords || []).slice(0, 2).forEach(function (n) {
    if (!n || DUP[n]) return;
    DUP[n] = 1;
    tags.push('<em class="t-abn">' + esc(n) + '</em>');
  });
  // ★ 2026-12-07：用户反馈任务的类型（未收到餐 / 餐品洒漏 …）
  (r.fb || []).slice(0, 2).forEach(function (x) {
    var nm = x && x.name;
    if (nm && !DUP[nm]) { DUP[nm] = 1; tags.push('<em class="t-kind t-kind-exc">' + esc(nm) + '</em>'); }
  });
  (r.tagNames || []).slice(0, 3).forEach(function (n) {
    // 过滤内部枚举码（carrier_report_abnormal / meal_out 这种），只显示中文标签
    if (!n || DUP[n] || /^[a-z_]+$/i.test(n)) return;
    DUP[n] = 1;
    tags.push('<em>' + esc(n) + '</em>');
  });
  return '<div class="alert-card' + (isLate ? ' late' : '') + '" onclick="openOrder(\'' +
    esc(r.trackingId) + '\')">' +
    '<div class="ac-r1">' +
      (r.teamName ? '<span class="ac-team">' + esc(r.teamName) + '</span>' : '') +
      '<span class="ac-rider">' + esc(r.knight || '—') + '</span>' +
      (r.stateTxt ? '<span class="ac-st">' + esc(r.stateTxt) + '</span>' : '') +
      '<span class="ac-time ' + (isLate ? 'down' : '') + '">' + leftTxt +
        ((r.promise && !isFb) ? ' <b>' + alertHhmm(r.promise) + '</b>' : '') + '</span>' +
    '</div>' +
    '<div class="ac-r2"><span class="ac-seq">' + esc(seq) + '</span> ' +
      esc(r.shop || '—') + '</div>' +
    ((r.addr || r.customer) ? '<div class="ac-r3">送 ' +
      esc(r.addr || r.customer) + '</div>' : '') +
    '<div class="ac-r4">' +
      (isFb ? '' : alertPdelta(r)) +
      (r.distUser != null ? '<span>距顾客 ' + alertDist(r.distUser) + '</span>' :
        (r.distShop != null ? '<span>距商家 ' + alertDist(r.distShop) + '</span>' : '')) +
      (r.usedMin != null ? '<span>用时 ' + r.usedMin + ' 分</span>' : '') +
      (r.back !== '' && r.back != null ? '<span>背单 ' + esc(String(r.back)) +
        (Number(r.maxLoad) > 0 ? '/' + esc(String(r.maxLoad)) : '') + '</span>' : '') +
      (tags.length ? '<span class="ac-tags">' + tags.join('') + '</span>' : '') +
    '</div></div>';
}

/* 预警单：按分类筛选 + 排序（首页汇总和明细弹窗共用同一份口径）
   ★ 2026-12-11（用户「点击对应的分类再弹窗显示骑手明细」）：
     原来筛选和渲染都埋在 renderAlerts 里，弹窗没法复用。抽出来。 */
function alertPick(a, key) {
  if (!a || a.ok === false) return [];
  /* ★ 2026-12-07（用户「只要这其中预警单」）：
     预警列表【只列这四类单】—— 催单 / 取消 / 急单 / 异常，
     不再把"单纯快超时"的单也铺出来。纯超时信息仍体现在卡片上的「超时 N 分」。
     点徽章 = 再按某一类过滤；不点 = 四类全列。 */
  var all = (a.risk || []).concat(a.warnList || []).filter(function (r) {
    return (r.kinds || []).length;
  });
  var shown = key ? all.filter(function (r) {
    return (r.kinds || []).indexOf(key) >= 0;
  }) : all.slice();
  /* ★ 2026-12-10（用户「异常单明细的排序要时间最晚的显示最上面」）：
     已完成的单（异常/反馈单，r.fb 非空）按完成时间【倒序】，最新的在最上面；
     在途单的排序完全不变（先超时、再按剩余时间）。两组之间仍是「在途在前」。 */
  function _tsOf(r) {
    if (r.done) return r.done;
    if (r.promise) return r.promise;
    if (r.leftMin != null) return Date.now() + r.leftMin * 60000;
    return 0;
  }
  shown.sort(function (x, y) {
    var xf = !!(x.fb && x.fb.length), yf = !!(y.fb && y.fb.length);
    if (xf !== yf) return xf ? 1 : -1;
    if (xf) return _tsOf(y) - _tsOf(x);
    var lx = x.lateMin != null ? 0 : 1, ly = y.lateMin != null ? 0 : 1;
    if (lx !== ly) return lx - ly;
    return (x.leftMin == null ? 9999 : x.leftMin) - (y.leftMin == null ? 9999 : y.leftMin);
  });  return shown;
}

/* ═══════════════ 配送中（全部配送单）+ 送达定位偏差（2026-12-14）
   数据来自 /api/deliver：
     delivering  = 当前配送中的全部单（含实时距顾客，米）
     gaps        = 今天已送达单里记录到的偏差（无人点送达时也有记录）
     cfg         = 阈值 / 推送群 / 开关
   ⚠ 纪律：只在这一区渲染，取数在 loadDeliver()。 */
var GAP = { data: null, tab: 'del', at: 0 };

function loadDeliver() {
  if (!GAP.data) {
    var _cg = swrGet('deliver');
    if (_cg) { GAP.data = _cg.d; GAP.at = _cg.at; deliverLine(); }
  }
  api('/api/deliver?acct=' + q(ACCT)).then(function (j) {
    if (j && j.ok) { GAP.data = j; GAP.at = Date.now(); swrSet('deliver', j); deliverLine(); }
  }).catch(function () {});
}

/* 毫秒 → HH:MM:SS（本地时区，看板都是北京时间） */
function gapTs(ms) {
  if (!ms) return '—';
  var d = new Date(Number(ms));
  return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2) +
    ':' + ('0' + d.getSeconds()).slice(-2);
}

function gapM(v) {
  if (v == null || !isFinite(v)) return '—';
  return v >= 1000 ? (v / 1000).toFixed(1) + 'km' : Math.round(v) + 'm';
}

function deliverLine() {
  var host = document.getElementById('hmDeliver');
  if (!host) return;
  var d = GAP.data;
  if (!d || !d.ok) {
    host.innerHTML = '<div class="dvr-line" onclick="openDeliver(\'del\')">' +
      '<span class="lbl">配送中</span>' +
      '<span class="val">' + (d && d.error ? esc(String(d.error).slice(0, 16)) : '加载中…') +
      ' ›</span></div>';
    return;
  }
  var thr = (d.cfg && d.cfg.thresholdM) || 50;
  var over = d.overN || 0;
  var gs = (d.stat && d.stat.over) || 0;
  var tp = d.transit || {};
  host.innerHTML = '<div class="dvr-line" onclick="openDeliver(\'del\')">' +
    '<span class="lbl">配送中 <b>' + (d.deliveringN || 0) + '</b> 单' +
    (tp.total ? '<i class="dvr-sub">/ 在途 ' + tp.total + '</i>' : '') +
    (over ? '<em class="dvr-warn">' + over + ' 单已超 ' + thr + 'm</em>' : '') +
    '</span><span class="val">今日偏差 ' + gs + ' 单 ›</span></div>';
}

function deliverRow(r) {
  var seq = r.seq ? '#' + r.seq : (r.trackingId || '').slice(-6);
  var used = (r.usedMin != null) ? ('已用 ' + r.usedMin + ' 分') : '';
  var left = '';
  if (r.promise) {
    var m = Math.round((r.promise - Date.now()) / 60000);
    left = m >= 0 ? ('剩 ' + m + ' 分') : ('超时 ' + (-m) + ' 分');
  }
  var dist = (r.distCust == null)
    ? '<em class="dvr-no">位置/地址待采</em>'
    : '<b class="' + (r.distCust > ((GAP.data && GAP.data.cfg && GAP.data.cfg.thresholdM) || 50) ? 'dvr-over' : '') +
      '">距顾客 ' + gapM(r.distCust) + '</b>';
  /* ★ 2026-12-15（用户「把最后定位时间标注在详情里」）：
     能看到距离是多少秒前的定位算出来的，才知道这个距离可不可信。 */
  var posTxt = r.posMs
    ? '<em class="dvr-pos">定位 ' + gapTs(r.posMs) + '（' +
      (r.posAge == null ? '—' : r.posAge + ' 秒前') + '）</em>'
    : '<em class="dvr-pos dvr-no">尚无定位采样</em>';
  return '<div class="dvr-item dvr-click" onclick="openOrder(\'' +
      esc(r.trackingId || '') + '\')">' +
    '<div class="dvr-1"><span class="dvr-seq">' + esc(seq) + '</span>' +
    '<span class="dvr-site">' + esc(shortArea(r.site || '') + ' · ' + (r.knight || '')) + '</span>' +
    '<span class="dvr-t">' + used + (left ? ' · ' + left : '') + '</span>' +
    '<span class="dvr-go">明细 ›</span></div>' +
    '<div class="dvr-2">' + esc(r.addr || '') + '</div>' +
    '<div class="dvr-3">' + dist + posTxt + '</div>' +
    '<div class="dvr-2 dvr-no">运单 ' + esc(r.trackingId || '') + '</div></div>';
}

function gapRow(r) {
  var t = '';
  if (r.doneMs) {
    var d0 = new Date(r.doneMs);
    t = ('0' + d0.getHours()).slice(-2) + ':' + ('0' + d0.getMinutes()).slice(-2);
  }
  var thr = (GAP.data && GAP.data.cfg && GAP.data.cfg.thresholdM) || 50;
  var act = ' onclick="openGapTrace(\'' + esc(r.trackingId || '') + '\',\'' +
    esc(r.team || '') + '\')"';
  return '<div class="dvr-item dvr-click"' + act + '>' +
    '<div class="dvr-1"><span class="dvr-seq">' + (r.seq ? '#' + esc(r.seq) : '') + '</span>' +
    '<span class="dvr-site">' + esc(shortArea(r.site || '') + ' · ' + (r.knight || '')) + '</span>' +
    '<span class="dvr-t">' + t + ' 送达</span></div>' +
    '<div class="dvr-2">' + esc(r.addr || '') + '</div>' +
    '<div class="dvr-3"><b class="' + (r.gapM > thr ? 'dvr-over' : '') + '">偏差 ' +
    gapM(r.gapM) + '</b><em class="dvr-pos">' +
    (r.posSrc === 'trace'
      ? '送达 ' + gapTs(r.doneMs) + ' · 送达时定位'
      : ((r.posMs ? '定位 ' + gapTs(r.posMs) + ' → ' : '') +
         '送达 ' + gapTs(r.doneMs) +
         (r.lagSec != null ? '（差 ' + r.lagSec + ' 秒）' : ''))) + '</em>' +
    (r.pushed ? '<em class="dvr-pushed">已推送</em>' : '') +
    '<em class="dvr-go">看轨迹 ›</em></div>' +
    '<div class="dvr-2 dvr-no">运单 ' + esc(r.trackingId || '') + '</div></div>';
}

/* ── 送达轨迹弹窗（2026-12-15）────────────────────────────────────────
   用户：「点击查看偏差记录单的时候，弹窗这个骑手的配送轨迹 + 收货地址，
   像图片那种，只不过能看清楚一点。」

   地图用**高德瓦片**（GCJ-02，和平台同一套坐标系）自己用 canvas 画，
   不引任何地图 SDK：不需要 key、不受域名白名单限制、离线也能缓存。
   轨迹点来自 queryHistoryLocations，关键点来自运单事件的 ocurredLocation。 */
var GT = { d: null, z: 16, cx: 0, cy: 0, tiles: {}, cv: null, w: 0, h: 0, dpr: 1 };

/* 经纬度 → 世界像素（Web Mercator） */
function gtWorld(lat, lng, z) {
  var n = Math.pow(2, z) * 256;
  var s = Math.sin(lat * Math.PI / 180);
  return [(lng + 180) / 360 * n,
    (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n];
}

function gtTileUrl(z, x, y) {
  var s = 1 + ((x + y) % 4);
  return 'https://wprd0' + s + '.is.autonavi.com/appmaptile?x=' + x + '&y=' + y +
    '&z=' + z + '&lang=zh_cn&size=1&scl=1&style=7';
}

function gtNum(v) { return (v == null || v === '' || isNaN(Number(v))) ? null : Number(v); }

/* 收集所有要显示的点（轨迹 + 事件 + 取餐/收货/送达） */
function gtPoints(d) {
  var pts = [];
  (d.track || []).forEach(function (p) {
    var lat = gtNum(p[1]), lng = gtNum(p[2]);
    if (lat && lng) pts.push([lat, lng]);
  });
  (d.events || []).forEach(function (e) {
    if (e.lat && e.lng) pts.push([e.lat, e.lng]);
  });
  [d.take, d.give].forEach(function (p) {
    if (p && gtNum(p.lat) && gtNum(p.lng)) pts.push([gtNum(p.lat), gtNum(p.lng)]);
  });
  return pts;
}

function openGapTrace(tid, team) {
  applyModal({
    head: '<b>配送轨迹</b><em id="gtInfo">加载中…</em>',
    body: '<div id="gtBody">' + modalSkel(5) + '</div>'
  }, function () { openDeliver(GAP.tab); });
  var url = '/api/deliver/trace?acct=' + q(ACCT) + '&tid=' + q(tid) +
    (team ? '&team=' + q(team) : '');
  api(url).then(function (j) {
    var host = document.getElementById('gtBody');
    if (!host) return;
    if (!j || !j.ok) {
      host.innerHTML = '<div class="am-empty">' + esc((j && j.error) || '查询失败') +
        '</div>';
      return;
    }
    GT.d = j;
    var o = j.order || {};
    var hd = document.getElementById('gtInfo');
    if (hd) {
      hd.textContent = (o.site || '').replace(/^福州(市)?/, '') + ' · ' +
        (o.knight || '') + (o.seq ? ' #' + o.seq : '');
    }
    host.innerHTML = gapTraceHtml(j);
    var ts = gapTraceList(j);
    var box = document.getElementById('gtTimes');
    if (box) box.innerHTML = ts;
    drawGapMap('gtMap', j);
  }).catch(function (e) {
    var host = document.getElementById('gtBody');
    if (host) host.innerHTML = '<div class="am-empty">' + esc(String(e && e.message || e)) +
      '</div>';
  });
}

/* 事件状态 → 中文名 */
function gtStateName(s) {
  return ({ '10': '派单', '20': '接单', '80': '到店', '30': '取餐',
    '40': '送达', '90': '取消' })[String(s)] || ('状态' + s);
}

function gapTraceHtml(j) {
  var o = j.order || {};
  var thr = (GAP.data && GAP.data.cfg && GAP.data.cfg.thresholdM) || 50;
  var over = (o.gapM != null && o.gapM > thr);
  var n = (j.track || []).length;
  var head = '<div class="gt-meta">' +
    '<div class="gt-addr">' + esc(o.addr || '（无收货地址）') + '</div>' +
    '<div class="gt-kv">' +
      '<span>偏差 <b class="' + (over ? 'dvr-over' : '') + '">' + gapM(o.gapM) + '</b></span>' +
      '<span>轨迹点 <b>' + n + '</b></span>' +
      (o.doneMs ? '<span>送达 <b>' + gapTs(o.doneMs) + '</b></span>' : '') +
      (j.retailer ? '<span>商家 <b>' + esc(j.retailer) + '</b></span>' : '') +
    '</div>' +
    (o.trackingId ? '<div class="gt-ord" onclick="openOrder(\'' + esc(o.trackingId) +
      '\')">运单 ' + esc(o.trackingId) + ' <span class="dvr-go">查看运单明细 ›</span></div>' : '') +
    '</div>';
  var map = (n || (j.events || []).length)
    ? '<div class="gt-wrap"><canvas id="gtMap" class="gt-map"></canvas>' +
      '<div class="gt-tools">' +
        '<button id="gtFit" class="gt-tb on" onclick="gtMode(\'fit\')">全局</button>' +
        '<button id="gtClose" class="gt-tb" onclick="gtMode(\'close\')">特写</button>' +
        '<button class="gt-tb gt-z" onclick="gtZoom(1)">＋</button>' +
        '<button class="gt-tb gt-z" onclick="gtZoom(-1)">－</button>' +
      '</div></div>' +
      '<div class="gt-legend">' +
        '<i class="gt-dot" style="background:#22c55e"></i>取餐点' +
        '<i class="gt-dot" style="background:#ef4444"></i>送达时定位' +
        '<i class="gt-dot" style="background:#7c3aed"></i>收货地址' +
        '<i class="gt-line" style="background:#2563eb"></i>送达前' +
        '<i class="gt-line" style="background:#22c55e"></i>送达±60秒' +
        '<i class="gt-line" style="background:#f59e0b"></i>送达后' +
        '<i class="gt-dash"></i>偏差 ' + gapM(o.gapM) +
      '</div>'
    : '<div class="am-empty">平台没有返回轨迹点（可能超出历史保留期）</div>';
  return head + map +
    '<div class="gt-times" id="gtTimes"></div>' +
    '<div class="gt-foot">轨迹来自平台骑手历史位置（' +
      '事件关键点为骑手上报时刻的实际定位）</div>';
}

/* 关键时间线：接单 / 到店 / 取餐 / 送达，以及每段的坐标 */
function gapTraceList(j) {
  var evs = j.events || [];
  if (!evs.length) return '';
  var rows = evs.map(function (e) {
    var extra = '';
    if (e.state === '30' || e.state === '80') extra = '（到店/取餐点）';
    if (e.state === '40') extra = '（点送达时定位）';
    return '<div class="gt-time"><span>' + gtStateName(e.state) +
      (extra ? '<em>' + extra + '</em>' : '') + '</span><b>' + gapTs(e.t) + '</b></div>';
  });
  return '<div class="gt-tl">' + rows.join('') + '</div>';
}

/* hex → [r,g,b]；两色线性插值，r∈[0,1] */
function gtHex(c) {
  return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
}
function gtMix(a, b, r) {
  var A = gtHex(a), B = gtHex(b);
  r = r < 0 ? 0 : (r > 1 ? 1 : r);
  return 'rgb(' + Math.round(A[0] + (B[0] - A[0]) * r) + ',' +
    Math.round(A[1] + (B[1] - A[1]) * r) + ',' +
    Math.round(A[2] + (B[2] - A[2]) * r) + ')';
}
/* 轨迹配色（纯三色，不渐变）：
   送达前后 60 秒内 = 绿（方便一眼看出点送达那一段）
   更早 = 蓝    更晚 = 黄 */
function gtTrackColor(t, tFirst, t40, tLast) {
  if (!t40) return '#2563eb';
  if (t < t40 - 60000) return '#2563eb';
  if (t > t40 + 60000) return '#f59e0b';
  return '#22c55e';
}

/* 经纬度 → 画布坐标（用 gtRedraw 设好的中心/缩放） */
function gtPix(lat, lng) {
  var p = gtWorld(lat, lng, GT.z);
  return [p[0] - GT.left, p[1] - GT.top];
}

/* 画一个点 + 可选的黑底白字标签 */
/* 候选标签框的「冲突分」：压到轨迹段 +2/段，压到已放标签 +50 */
function gtLabelScore(x, y, w, h) {
  var sc = 0, px = GT.trpx || [];
  var rr = 5;
  for (var i = 0; i < px.length - 1; i++) {
    var a = px[i], b = px[i + 1];
    if (Math.max(a[0], b[0]) < x - rr || Math.min(a[0], b[0]) > x + w + rr) continue;
    if (Math.max(a[1], b[1]) < y - rr || Math.min(a[1], b[1]) > y + h + rr) continue;
    sc += 2;
  }
  var lb = GT.lblBoxes || [];
  for (var k = 0; k < lb.length; k++) {
    var q = lb[k];
    if (!(x + w < q[0] || x > q[0] + q[2] || y + h < q[1] || y > q[1] + q[3])) sc += 50;
  }
  return sc;
}

function gtDot(ctx, lat, lng, color, label, above, side, radius) {
  if (!gtNum(lat) || !gtNum(lng)) return;
  var c = gtPix(gtNum(lat), gtNum(lng));
  ctx.beginPath();
  ctx.arc(c[0], c[1], radius || 8, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  if (!label) return;
  ctx.font = '700 13px -apple-system,system-ui,sans-serif';
  var tw = ctx.measureText(label).width;
  var bw = tw + 12, bh = 20;
  /* ★ 2026-12-15（用户「文字标注要自适应位置不能挡住轨迹」）：
     围绕点试 8 个方位，选第一个既不压轨迹、也不压别的标签的；
     都没有就取压得最少（按命中段落数）那个。 */
  var gap = 14;
  var cands = [];
  if (side === 'l') {
    cands.push([c[0] - bw - gap, above ? c[1] - bh - 6 : c[1] + 6]);
    cands.push([c[0] - bw - gap, above ? c[1] + 6 : c[1] - bh - 6]);
    cands.push([c[0] + gap, above ? c[1] - bh - 6 : c[1] + 6]);
    cands.push([c[0] + gap, above ? c[1] + 6 : c[1] - bh - 6]);
  } else {
    cands.push([c[0] + gap, above ? c[1] - bh - 6 : c[1] + 6]);
    cands.push([c[0] + gap, above ? c[1] + 6 : c[1] - bh - 6]);
    cands.push([c[0] - bw - gap, above ? c[1] - bh - 6 : c[1] + 6]);
    cands.push([c[0] - bw - gap, above ? c[1] + 6 : c[1] - bh - 6]);
  }
  cands.push([c[0] - bw / 2, c[1] - bh - gap]);
  cands.push([c[0] - bw / 2, c[1] + gap]);
  cands.push([c[0] + gap, c[1] - bh / 2]);
  cands.push([c[0] - bw - gap, c[1] - bh / 2]);
  var maxX = (GT.w || 360) - bw - 6, maxY = (GT.h || 300) - bh - 4;
  var bx = null, by = null, bestScore = 1e9;
  for (var _k = 0; _k < cands.length; _k++) {
    var _x = cands[_k][0], _y = cands[_k][1];
    var _clamped = (_x < 6 || _x > maxX || _y < 4 || _y > maxY);
    if (_x > maxX) _x = maxX;
    if (_x < 6) _x = 6;
    if (_y < 4) _y = 4;
    if (_y > maxY) _y = maxY;
    var _sc = gtLabelScore(_x, _y, bw, bh) + (_clamped ? 100 : 0) + _k * 0.01;
    if (_sc < bestScore) { bestScore = _sc; bx = _x; by = _y; }
    if (_sc < 0.5) break;
  }
  if (!GT.lblBoxes) GT.lblBoxes = [];
  GT.lblBoxes.push([bx, by, bw, bh]);
  ctx.fillStyle = 'rgba(17,24,39,.82)';
  ctx.beginPath();
  var r = 5;
  ctx.moveTo(bx + r, by);
  ctx.arcTo(bx + tw + 12, by, bx + tw + 12, by + 20, r);
  ctx.arcTo(bx + tw + 12, by + 20, bx, by + 20, r);
  ctx.arcTo(bx, by + 20, bx, by, r);
  ctx.arcTo(bx, by, bx + tw + 12, by, r);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.fillText(label, bx + 6, by + 14);
}

function gtRedraw() {
  var cv = GT.cv, d = GT.d;
  if (!cv || !d) return;
  var ctx = cv.getContext('2d');
  var w = GT.w, h = GT.h, dpr = GT.dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  /* 底图：按当前中心/缩放铺瓦片（异步加载，加载完自动重画） */
  var T = 256, z = GT.z;
  var left = GT.cx - w / 2, top = GT.cy - h / 2;
  var x0 = Math.floor(left / T), x1 = Math.floor((left + w) / T);
  var y0 = Math.floor(top / T), y1 = Math.floor((top + h) / T);
  var max = Math.pow(2, z) - 1;
  for (var tx = x0; tx <= x1; tx++) {
    for (var ty = y0; ty <= y1; ty++) {
      if (tx < 0 || ty < 0 || tx > max || ty > max) continue;
      var key = z + '/' + tx + '/' + ty;
      var img = GT.tiles[key];
      var dx = Math.round(tx * T - left), dy = Math.round(ty * T - top);
      if (img && img.complete && img.naturalWidth) {
        ctx.drawImage(img, dx, dy, T, T);
      } else {
        if (!img) {
          img = new Image();
          img.onload = function () { gtRedraw(); };
          img.src = gtTileUrl(z, tx, ty);
          GT.tiles[key] = img;
        }
        ctx.fillStyle = '#eef2f7';
        ctx.fillRect(dx, dy, T, T);
      }
    }
  }
  /* 经纬度 → 画布坐标（GT.left/GT.top 在 gtRedraw 开头设好） */
  GT.left = left; GT.top = top;
  /* 偏差/送达点（轨迹配色也要用，先算出来） */
  var e40 = null;
  (d.events || []).forEach(function (e) { if (e.state === '40') e40 = e; });
  /* 轨迹线：白描边打底，再按「送达时刻」分段上色（送达前蓝 / ±60秒绿 / 送达后黄） */
  var tr = (d.track || []).filter(function (p) { return gtNum(p[1]) && gtNum(p[2]); });
  if (tr.length > 1) {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    tr.forEach(function (p, i) {
      var c = gtPix(gtNum(p[1]), gtNum(p[2]));
      if (i === 0) ctx.moveTo(c[0], c[1]); else ctx.lineTo(c[0], c[1]);
    });
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 7;
    ctx.stroke();

    var t40 = (e40 && e40.t) ? Number(e40.t) : 0;
    var tFirst = Number(tr[0][0]) || 0;
    var tLast = Number(tr[tr.length - 1][0]) || 0;
    var px = tr.map(function (p) { return gtPix(gtNum(p[1]), gtNum(p[2])); });
    GT.trpx = px;                       // 标签避让用（gtDot 里查是否压到轨迹）
    ctx.lineWidth = 3.5;
    for (var _i = 0; _i < px.length - 1; _i++) {
      var _tm = ((Number(tr[_i][0]) || 0) + (Number(tr[_i + 1][0]) || 0)) / 2;
      ctx.beginPath();
      ctx.moveTo(px[_i][0], px[_i][1]);
      ctx.lineTo(px[_i + 1][0], px[_i + 1][1]);
      ctx.strokeStyle = gtTrackColor(_tm, tFirst, t40, tLast);
      ctx.stroke();
    }
  }
  if (e40 && e40.lat && d.give) {
    var a = gtPix(e40.lat, e40.lng), b = gtPix(gtNum(d.give.lat), gtNum(d.give.lng));
    ctx.save();
    ctx.setLineDash([6, 5]);
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
    ctx.restore();
  }
  /* 事件点：接单/到店 灰；取餐 绿；送达 红 */
  /* ★ 顺序：收货地址先画、送达点后画 —— 12 米在屏幕上只差 1 像素，
     送达点必须压在最上面并且是红环，否则被紫点完全盖住看不出差别。 */
  GT.lblBoxes = [];
  if (d.give) gtDot(ctx, gtNum(d.give.lat), gtNum(d.give.lng), '#7c3aed', '收货地址', false, 'r');
  (d.events || []).forEach(function (e) {
    if (e.state === '30') gtDot(ctx, e.lat, e.lng, '#22c55e', '取餐', true, 'r');
    else if (e.lat && e.state !== '40' && e.state !== '80') {
      gtDot(ctx, e.lat, e.lng, '#94a3b8', null, false, 'r', 6);
    }
  });
  var _e40 = null;
  (d.events || []).forEach(function (e) { if (e.state === '40') _e40 = e; });
  if (_e40 && gtNum(_e40.lat)) {
    var _p = gtPix(gtNum(_e40.lat), gtNum(_e40.lng));
    ctx.save();
    ctx.beginPath();
    ctx.arc(_p[0], _p[1], 11, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(239,68,68,.28)';
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = '#ef4444';
    ctx.stroke();
    ctx.restore();
    gtDot(ctx, _e40.lat, _e40.lng, '#ef4444', '送达时定位 ' + (d.gapM != null ? d.gapM + '米' : ''),
          false, 'l', 5);
  }
  /* 比例尺 */
  var metersPerPx = 156543.03392 * Math.cos(26 * Math.PI / 180) / Math.pow(2, z);
  var barM = 200, barPx = barM / metersPerPx;
  if (barPx > w * 0.5) { barM = 100; barPx = barM / metersPerPx; }
  if (barPx < 40) { barM = 500; barPx = barM / metersPerPx; }
  ctx.strokeStyle = 'rgba(17,24,39,.65)';
  ctx.lineWidth = 2;
  var by2 = h - 14, bx2 = 14;
  ctx.beginPath();
  ctx.moveTo(bx2, by2); ctx.lineTo(bx2 + barPx, by2);
  ctx.moveTo(bx2, by2 - 4); ctx.lineTo(bx2, by2 + 4);
  ctx.moveTo(bx2 + barPx, by2 - 4); ctx.lineTo(bx2 + barPx, by2 + 4);
  ctx.stroke();
  ctx.font = '600 11px -apple-system,system-ui,sans-serif';
  ctx.fillStyle = 'rgba(17,24,39,.75)';
  ctx.fillText(barM + ' 米', bx2 + 2, by2 - 7);
}

/* 把 GT.mode 对应的缩放/中心落到 GT.z / GT.cx / GT.cy 并重画 */
function gtApplyView() {
  var d = GT.d;
  if (!d) return;
  if (GT.mode === 'close') {
    var e40 = null, give = null;
    (d.events || []).forEach(function (e) { if (e.state === '40') e40 = e; });
    if (d.give) give = [gtNum(d.give.lat), gtNum(d.give.lng)];
    var pts = [];
    if (e40 && gtNum(e40.lat)) pts.push([gtNum(e40.lat), gtNum(e40.lng)]);
    if (give && give[0]) pts.push(give);
    if (pts.length) {
      var la = pts.reduce(function (a, p) { return a + p[0]; }, 0) / pts.length;
      var lo = pts.reduce(function (a, p) { return a + p[1]; }, 0) / pts.length;
      /* ★ 2026-12-15（用户「特写要根据偏差距离来决定多大，保证能显示收货地址与
         送达时定位」）：按两点实际跨度选层级 —— 从最细 18 级往下试，直到两个点
         连同标签都落在画布 62% 以内；两点很近时停在 18，偏差几百米时自动缩小。 */
      var wz = 18;
      if (pts.length > 1) {
        var _la = pts.map(function (p) { return p[0]; });
        var _lo = pts.map(function (p) { return p[1]; });
        var _laMx = Math.max.apply(null, _la), _laMn = Math.min.apply(null, _la);
        var _loMx = Math.max.apply(null, _lo), _loMn = Math.min.apply(null, _lo);
        var _cw = GT.w || 360, _ch = GT.h || 300;
        for (wz = 18; wz > 12; wz--) {
          var _a = gtWorld(_laMn, _loMn, wz), _b = gtWorld(_laMx, _loMx, wz);
          if (Math.abs(_b[0] - _a[0]) <= _cw * 0.62 &&
              Math.abs(_b[1] - _a[1]) <= _ch * 0.62) break;
        }
        if (wz < 13) wz = 13;
      }
      GT.z = wz;
      var m = gtWorld(la, lo, wz);
      GT.cx = m[0]; GT.cy = m[1];
    } else {
      GT.z = GT.fitZ; GT.cx = GT.fitCx; GT.cy = GT.fitCy;
    }
  } else {
    GT.z = GT.fitZ; GT.cx = GT.fitCx; GT.cy = GT.fitCy;
  }
  gtSyncTools();
  gtRedraw();
}

function gtSyncTools() {
  var bf = document.getElementById('gtFit'), bc = document.getElementById('gtClose');
  if (bf) bf.className = 'gt-tb' + (GT.mode === 'fit' ? ' on' : '');
  if (bc) bc.className = 'gt-tb' + (GT.mode === 'close' ? ' on' : '');
}

function gtMode(m) {
  GT.mode = (m === 'close') ? 'close' : 'fit';
  gtApplyView();
}

/* 手动缩放：保持当前中心，改变层级（11~18） */
function gtZoom(delta) {
  if (!GT.d) return;
  /* 先把当前中心（世界像素）反算成经纬度，再按新层级换回像素 —— 缩放不跑偏 */
  var w = 256 * Math.pow(2, GT.z);
  var lng = GT.cx / w * 360 - 180;
  var lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * GT.cy / w))) * 180 / Math.PI;
  var nz = Math.max(11, Math.min(18, GT.z + delta));
  var m = gtWorld(lat, lng, nz);
  GT.z = nz; GT.cx = m[0]; GT.cy = m[1];
  gtRedraw();
}

function drawGapMap(id, d) {
  GT.d = d;                       // gtRedraw 靠它取数据
  var cv = document.getElementById(id);
  if (!cv) return;
  var pts = gtPoints(d);
  if (!pts.length) return;
  /* 选缩放：让所有点都落在画布 88% × 76% 内，优先看得清（最多 17 级） */
  var cvw = cv.clientWidth || (cv.parentNode && cv.parentNode.clientWidth) || 320;
  var cvh = Math.max(240, Math.min(420, Math.round(window.innerHeight * 0.42)));
  var dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(cvw * dpr);
  cv.height = Math.round(cvh * dpr);
  cv.style.width = cvw + 'px';
  cv.style.height = cvh + 'px';
  GT.cv = cv; GT.w = cvw; GT.h = cvh; GT.dpr = dpr;
  var lats = pts.map(function (p) { return p[0]; }),
      lngs = pts.map(function (p) { return p[1]; });
  var laMin = Math.min.apply(null, lats), laMax = Math.max.apply(null, lats);
  var loMin = Math.min.apply(null, lngs), loMax = Math.max.apply(null, lngs);
  var z = 17;
  for (; z > 12; z--) {
    var a = gtWorld(laMax, loMin, z), b = gtWorld(laMin, loMax, z);
    if (Math.abs(b[0] - a[0]) <= cvw * 0.86 && Math.abs(b[1] - a[1]) <= cvh * 0.74) break;
  }
  /* ★ 2026-12-15：手动缩放 + 全局/特写开关。
     全局 = 让整条轨迹落进画布；特写 = 以「送达点/收货地址」为中心放大到 18 级。
     手点 ＋/－ 后进入手动模式（不再被重排覆盖）。 */
  var m = gtWorld((laMin + laMax) / 2, (loMin + loMax) / 2, z);
  GT.fitZ = z; GT.fitCx = m[0]; GT.fitCy = m[1];
  if (!GT.mode) GT.mode = 'fit';
  gtApplyView();
  /* 手机横放/竖放变化时重排 */
  if (!GT._bound) {
    GT._bound = true;
    window.addEventListener('orientationchange', function () {
      if (GT.d) drawGapMap('gtMap', GT.d);
    });
  }
}

function openDeliver(tab) {
  GAP.tab = tab || GAP.tab || 'del';
  MODAL_BACK = null;
  applyModal({
    head: '配送中 · 送达定位偏差',
    body: '<div id="dvrBody">' + modalSkel(4) + '</div>'
  });
  api('/api/deliver?acct=' + q(ACCT)).then(function (j) {
    var host = document.getElementById('dvrBody');
    if (!host) return;
    if (!j || !j.ok) {
      host.innerHTML = '<div class="am-empty">' + esc((j && j.error) || '取数失败') + '</div>';
      return;
    }
    GAP.data = j;
    deliverLine();
    var thr = (j.cfg && j.cfg.thresholdM) || 50;
    var dl = j.delivering || [], gp = j.gaps || [];
    var tr = j.transit || {};
    var tabs = '<div class="am-tabs">' +
      '<button class="am-tab' + (GAP.tab === 'del' ? ' on' : '') +
      '" onclick="dvrTab(\'del\')">配送中<b>' + dl.length + '</b></button>' +
      '<button class="am-tab' + (GAP.tab === 'gap' ? ' on' : '') +
      '" onclick="dvrTab(\'gap\')">偏差记录<b>' + ((j.stat && j.stat.n) || 0) +
      '</b></button></div>';
    var list, empty;
    if (GAP.tab === 'del') {
      list = dl.map(deliverRow).join('');
      empty = '当前没有配送中的单';
    } else {
      list = gp.map(gapRow).join('');
      empty = '今天还没记录到偏差（送达单会在这里出现）';
    }
    host.innerHTML = tabs +
      '<div class="dvr-search">' +
        '<input id="dvrTid" inputmode="numeric" placeholder="输入运单号查轨迹"' +
        ' onkeydown="if(event.key===\'Enter\')dvrSearch()">' +
        '<button class="ap-btn" onclick="dvrSearch()">查轨迹</button></div>' +
      '<div class="dvr-cfg">配送中 = 平台「已取货、正在送」的单（state 30）。' +
        '在途共 <b>' + (tr.total || 0) + '</b> 单：待分配 ' + (tr['10'] || 0) +
        ' · 待到店 ' + (tr['20'] || 0) + ' · 待取货 ' + (tr['80'] || 0) +
        ' · <b>配送中 ' + (tr['30'] || 0) + '</b></div>' +
      '<div class="dvr-cfg">阈值 ' + thr + ' 米 · 今日超阈值 <b>' +
        ((j.stat && j.stat.over) || 0) + '</b> 单 · 平均 ' +
        ((j.stat && j.stat.avg != null) ? j.stat.avg + ' 米' : '—') +
        (j.cfg && j.cfg.group ? ' · 推送到「' + esc(j.cfg.groupName || '已配置群') + '」' : ' · 未配置推送群') +
      '</div>' +
      '<div class="am-list">' + (list || '<div class="am-empty">' + empty + '</div>') + '</div>' +
      '<div class="am-foot"><span>' + ((j.cfg && j.cfg.enabled) ? '监听中（送达即记录）' : '已关闭') +
      '</span><button class="ap-btn ghost" onclick="openGapCfg()">设置</button></div>';
  }).catch(function () {
    var host = document.getElementById('dvrBody');
    if (host) host.innerHTML = '<div class="am-empty">取数失败</div>';
  });
}

function dvrTab(t) {
  GAP.tab = t;
  openDeliver(t);
}

/* ★ 2026-12-15（用户「这里添加一个运单查询，输入运单可以查询轨迹」）：
   任意运单号（不限今天、不限是否记过偏差）直接打开轨迹弹窗；
   站点由后端自动解析（本地记录 → 运单库 → 逐站探测）。 */
function dvrSearch() {
  var el = document.getElementById('dvrTid');
  var tid = (el && el.value || '').replace(/\s+/g, '');
  if (!tid) { toast('请先输入运单号'); return; }
  if (!/^\d{8,}$/.test(tid)) { toast('运单号应为 8 位以上数字'); return; }
  if (el) el.blur();
  openGapTrace(tid, '');
}

/* ★ 2026-12-19（用户「这里的群怎么不全，也不支持搜索」）：
   推送群从原生 select 改成「搜索框 + 可滚动单选列表」；
   后端 /api/deliver/groups 改为翻完全部页的群列表（原来只取第一页被截断）。 */
var GAP_PICK = { id: '', name: '', list: [] };

function openGapCfg() {
  var c = (GAP.data && GAP.data.cfg) || {};
  GAP_PICK = { id: c.group || '', name: (c.groupName || c.group || ''), list: [] };
  applyModal({
    head: '送达偏差设置',
    body: '<div id="gcBody"><div class="dt-tip">阈值：骑手点「送达」时的定位与收货地址' +
      '直线距离超过这个值就算偏差（默认 50 米）。\n数据来源：每单送达后查一次平台轨迹' +
      '接口（骑手点送达那一刻上报的坐标），不再定时采样。</div>' +
      '<div class="dt-row"><span>开启采样</span>' +
      '<input type="checkbox" id="gcEn"' + (c.enabled === false ? '' : ' checked') + '></div>' +
      '<div class="dt-row"><span>自动推送</span>' +
      '<input type="checkbox" id="gcPush"' + (c.autoPush === false ? '' : ' checked') + '></div>' +
      '<div class="dt-row"><span>阈值（米）</span>' +
      '<input class="dt-in" id="gcThr" type="number" value="' + (c.thresholdM || 50) + '"></div>' +

      '<div class="dt-row"><span>推送群</span>' +
      '<b class="dt-val gc-cur" id="gcGrpCur">' + esc(GAP_PICK.name || '（不推送）') + '</b></div>' +
      '<div class="gc-box">' +
      '<input class="dt-in gc-q" id="gcGrpQ" type="search" placeholder="搜索群名（如：福州、操作群）…" autocomplete="off">' +
      '<div class="gc-list" id="gcGrpList"><div class="gc-hint">正在加载群列表…</div></div>' +
      '</div>' +
      '<div class="am-foot"><button class="ap-btn" onclick="saveGapCfg()">保存</button></div>' +
      '</div>'
  });
  var qEl = document.getElementById('gcGrpQ');
  if (qEl) qEl.oninput = function () { gapGrpPaint(); };
  var listEl = document.getElementById('gcGrpList');
  if (listEl) listEl.onclick = function (e) {
    var el = e.target && e.target.closest ? e.target.closest('.gc-opt') : null;
    if (el) gapGrpPick(el.getAttribute('data-id') || '');
  };
  api('/api/deliver/groups').then(function (j) {
    if (!j || !j.ok) {
      var l0 = document.getElementById('gcGrpList');
      if (l0) l0.innerHTML = '<div class="gc-hint">群列表取不到，稍后再试</div>';
      return;
    }
    var lst = j.groups || [];
    var has = false;
    for (var i = 0; i < lst.length; i++) if (lst[i].id === GAP_PICK.id) has = true;
    if (GAP_PICK.id && !has) lst.unshift({ id: GAP_PICK.id, name: GAP_PICK.name || GAP_PICK.id, n: 0 });
    GAP_PICK.list = lst;
    gapGrpPaint();
  }).catch(function () {
    var l1 = document.getElementById('gcGrpList');
    if (l1) l1.innerHTML = '<div class="gc-hint">群列表加载失败</div>';
  });
}

function gapGrpPick(id) {
  if (!id) {
    GAP_PICK.id = ''; GAP_PICK.name = '';
  } else {
    for (var i = 0; i < GAP_PICK.list.length; i++) {
      if (GAP_PICK.list[i].id === id) {
        GAP_PICK.id = id; GAP_PICK.name = GAP_PICK.list[i].name || id;
        break;
      }
    }
  }
  var cur = document.getElementById('gcGrpCur');
  if (cur) cur.textContent = GAP_PICK.name || '（不推送）';
  gapGrpPaint();
}

function gapGrpPaint() {
  var box = document.getElementById('gcGrpList');
  if (!box) return;
  var qEl = document.getElementById('gcGrpQ');
  var qq = String((qEl && qEl.value) || '').trim().toLowerCase();
  var all = GAP_PICK.list || [];
  var h = '<div class="gc-opt' + (!GAP_PICK.id ? ' on' : '') + '" data-id="">' +
    '<span>（不推送）</span></div>';
  var n = 0;
  for (var i = 0; i < all.length; i++) {
    var g = all[i];
    if (qq && String(g.name || '').toLowerCase().indexOf(qq) < 0) continue;
    n++;
    h += '<div class="gc-opt' + (g.id === GAP_PICK.id ? ' on' : '') + '" data-id="' +
      esc(g.id) + '"><span>' + esc(g.name || g.id) + '</span>' +
      (g.n ? '<em>' + g.n + '人</em>' : '') + '</div>';
  }
  var tip = '';
  if (!all.length) tip = '正在加载群列表…';
  else if (qq) tip = n ? ('匹配 ' + n + ' / ' + all.length + ' 个群') : '没有匹配的群';
  else tip = '共 ' + all.length + ' 个群 · 输入关键字筛选';
  if (qq && !n) h += '<div class="gc-hint gc-none">没有匹配「' + esc(qq) + '」的群</div>';
  box.innerHTML = '<div class="gc-hint">' + esc(tip) + '</div>' + h;
}

function saveGapCfg() {
  var body = {
    enabled: document.getElementById('gcEn').checked,
    autoPush: document.getElementById('gcPush').checked,
    thresholdM: Number(document.getElementById('gcThr').value || 50),

    group: GAP_PICK.id || '',
    groupName: GAP_PICK.name || ''
  };
  body._acct = ACCT;
  api('/api/deliver/cfg?acct=' + q(ACCT), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }).then(function (j) {
    if (j && j.ok) { GAP.data = null; toast('已保存'); loadDeliver(); openDeliver(GAP.tab); }
    else toast((j && j.error) || '保存失败');
  }).catch(function () { toast('保存失败'); });
}

function renderAlerts(a) {
  var host = document.getElementById('hmAlerts');
  if (!host) return;
  if (!a || a.ok === false) {
    host.innerHTML = '<div class="mtr-card ops idle">' +
      '<div class="mtr-top"><span class="mtr-name">实时超时预警</span>' +
      '<span class="mtr-pill">未就绪</span></div>' +
      '<div class="mtr-val">—</div>' +
      '<div class="mtr-sub">' + esc((a && (a.msg || a.err)) || '加载中…') + '</div>' +
      '<div class="mtr-ft"><span></span>' +
      '<span class="lnk" onclick="alertsForce()">立即更新</span></div></div>';
    return;
  }
  var failTxt = ((a.failed || []).length)
    ? (a.failed.map(function (f) { return esc(f.name || f.team); }).join('/') + ' 取数失败')
    : '';
  /* 首页汇总 = 四类预警单全部（口径同弹窗「全部」） */
  var shown = alertPick(a, '');
  var cnt = shown.length, lateN = 0;
  for (var i = 0; i < shown.length; i++) {
    var r = shown[i];
    if (!(r.fb && r.fb.length) && r.lateMin != null) lateN++;
  }
  var w4 = a.warn || {};
  var cls = cnt ? (lateN ? 'bad' : 'warn') : 'ok';
  var pill = cnt ? (lateN ? ('超时 ' + lateN) : ('待处理 ' + cnt)) : '正常';
  var sub = cnt
    ? ((lateN ? '已超时 ' + lateN + ' · ' : '') +
       '催单 ' + (w4.urge || 0) + ' · 急单 ' + (w4.rush || 0) +
       ' · 异常 ' + (w4.exc || 0) + ((w4.cancel || 0) ? ' · 取消 ' + w4.cancel : ''))
    : (a.total ? '全部准时，无超时风险' : (a.msg || '暂无在途订单'));
  host.innerHTML = '<div class="mtr-card ops ' + cls + '">' +
    '<div class="mtr-top"><span class="mtr-name">实时超时预警</span>' +
      '<span class="mtr-pill">' + pill + '</span></div>' +
    '<div class="mtr-val">' + cnt + '<span class="mtr-unit">单待处理</span></div>' +
    '<div class="mtr-sub">' + esc(sub) + '</div>' +
    (failTxt ? '<div class="mtr-sub mtr-warnrow">' + failTxt + '</div>' : '') +
    '<div id="hmDeliver"></div>' +
    '<div class="mtr-ft"><span>' + (a.lateN ? ('已超时 ' + a.lateN + ' 单') : '') + '</span>' +
      '<span class="lnk" onclick="alertsForce()">立即更新</span>' +
      '<span class="lnk" onclick="warnPick(\'\')">明细 ›</span></div></div>';
  deliverLine();
}

/* ★ 2026-12-11（用户「点击对应的分类再弹窗显示骑手明细」）：
   四分类徽章 → 弹窗列出该类的单；点「看明细」= 全部。
   弹窗里还能继续切分类，不用关掉再点。 */
function warnPick(k) {
  WARN_F = (WARN_F === k) ? '' : (k || '');
  openAlertModal(WARN_F);
}

function openAlertModal(key) {
  var a = HOME.alerts;
  if (!a || a.ok === false) {
    toast('预警数据还没准备好，点「立即更新」重试');
    return;
  }
  var KN = { urge: '催单', cxl: '取消', rush: '急单', exc: '异常' };
  var list = alertPick(a, key);
  /* ★ 2026-12-11：tab 上的数字改成【实际能列出来的单数】，不用平台的
     warn 计数 —— 两者口径不同（平台是把「异常」按报备类型数，
     一条单可能既在异常又在急单里），数字对不上会让人以为丢单。 */
  var tabs = [['', '全部', alertPick(a, '').length]]
    .concat(['urge', 'cxl', 'rush', 'exc'].map(function (k) {
      return [k, KN[k], alertPick(a, k).length];
    }));
  var tabHtml = '<div class="am-tabs">' + tabs.map(function (t) {
    return '<button class="am-tab' + ((key || '') === t[0] ? ' on' : '') +
      '" onclick="alertModalTab(\'' + t[0] + '\')">' + t[1] +
      '<b>' + t[2] + '</b></button>';
  }).join('') + '</div>';
  var body;
  if (!list.length) {
    body = '<div class="am-empty">' + (key ? (KN[key] + '：当前在途暂无') : '当前没有催单 / 取消 / 急单 / 异常单') + '</div>';
  } else {
    body = '<div class="am-list">' + list.map(alertOneCard).join('') + '</div>';
  }
  applyModal({
    head: '实时超时预警 · ' + (list.length) + ' 单',
    body: tabHtml + '<div id="amAlertBody">' + body + '</div>' +
      '<div class="am-foot"><span>' + ((a.total || 0) + ' 单在途 · ' +
        ((a.failed || []).length ? a.failed.length + ' 站取数失败' : '全部站点正常')) +
      '</span><button class="ap-btn ghost" onclick="alertsForce();setTimeout(function(){openAlertModal(\'' +
        (key || '') + '\')},1200)">刷新</button></div>'
  });
}

function alertModalTab(k) {
  WARN_F = k || '';
  openAlertModal(WARN_F);
}


function alertsForce() {
  loadDeliver();
  var host = document.getElementById('hmAlerts');
  // ★ 2026-12-06（用户「点击刷新怎么要很久才出现新数据」）：
  //   原来是整块变「正在取数…」，盯着空白等 5~10 秒，像卡死。
  //   现在先把已有列表原样留在屏幕上，只在右上角挂个跳动的计时，
  //   新数据回来再整体替换 —— 用户随时有内容看。
  if (HOME.alerts && HOME.alerts.ok) {
    renderAlerts(HOME.alerts);
  } else {
    host.innerHTML = '<section class="hm-sec"><div class="hm-head">' +
      '<h3>实时超时预警</h3><span class="go" id="alertsTimer">更新中 0.0s</span></div>' +
      '<div class="hm-row"><span class="lbl">正在取最新数据…</span></div></section>';
  }
  var g = host.querySelector('.go');
  if (g) { g.textContent = '更新中 0.0s'; g.removeAttribute('onclick'); }
  ALERT_POLL.busy = true;
  var _t0 = Date.now();
  if (window._alertsTick) clearInterval(window._alertsTick);
  window._alertsTick = setInterval(function () {
    var el = host.querySelector('.go');
    if (el && el.textContent.indexOf('更新中') === 0) {
      el.textContent = '更新中 ' + ((Date.now() - _t0) / 1000).toFixed(1) + 's';
    }
  }, 100);

  function done() {
    ALERT_POLL.busy = false;
    if (window._alertsTick) { clearInterval(window._alertsTick); window._alertsTick = null; }
  }
  // ★ 2026-12-07：第一次点用缓存（秒回），拿到 cached 后再点一次才强制重查
  var _hard = !!window._alertHard;
  window._alertHard = false;
  api('/api/alerts' + (ACCT ? '?acct=' + q(ACCT) + '&force=1' : '?force=1') +
      (_hard ? '&hard=1' : ''))
    .then(function (a) {
      // ★ 2026-12-07（用户「刷新一次要十多秒」）：后端改成异步触发，
      //   这里立刻返回 {pending:true}，然后每 1.5 秒读一次缓存，
      //   数据一到（at 比原来新）就替换，最多等 21 秒。
      if (a && a.cached) {
        // 数据还很新（25 秒内），直接给 —— 秒回，不折腾
        window._alertHard = true;      // 再点一次就强制重查
        done();
        HOME.alerts = a;
        renderAlerts(a);
        updateAlertBadge(a);
        var _f = document.getElementById('alertsFresh');
        if (_f) _f.textContent = (a.age || 0) + ' 秒前';
        return;
      }
      if (a && a.pending) {
        var base = a.at || (HOME.alerts && HOME.alerts.at) || 0;
        var n = 0;
        if (window._alertsWait) clearInterval(window._alertsWait);
        window._alertsWait = setInterval(function () {
          n++;
          api('/api/alerts' + (ACCT ? '?acct=' + q(ACCT) : ''))
            .then(function (r) {
              if (r && r.ok && (r.at || 0) > base) {
                clearInterval(window._alertsWait);
                window._alertsWait = null;
                done();
                HOME.alerts = r;
                renderAlerts(r);
                updateAlertBadge(r);
              } else if (n >= 14) {
                clearInterval(window._alertsWait);
                window._alertsWait = null;
                done();
                if (host && HOME.alerts) renderAlerts(HOME.alerts);
              }
            })
            .catch(function () {
              if (n >= 14) {
                clearInterval(window._alertsWait);
                window._alertsWait = null;
                done();
              }
            });
        }, 1500);
        return;
      }
      done();
      HOME.alerts = a;
      renderAlerts(a);
      updateAlertBadge(a);
    })
    .catch(function (e) {
      done();
      if (host) host.innerHTML = '<section class="hm-sec"><div class="hm-head"><h3>实时超时预警' + hmDot('alerts') + '</h3>' +
        '<span class="go" onclick="alertsForce()">刷新</span></div>' +
        '<div class="hm-row"><span class="lbl">' + esc(String(e).slice(0, 60)) + '</span></div></section>';
    });
}

/* ★ 2026-12-06：运单详情弹窗 —— 照调度台详情页的分区结构 */
/* 超时文案：优先用平台给的超时秒数（正=超时 / 负=提前），否则用分钟数 */
function ordOvertxt(overSec, remainSec, label) {
  if (overSec != null) {
    var m = Math.round(Math.abs(overSec) / 60);
    if (overSec > 0) return label + ' 已超 <b class="down">' + m + ' 分钟</b>';
    return label + ' <b>' + (m > 0 ? '提前 ' + m + ' 分钟' : '准时') + '</b>';
  }
  if (remainSec == null) return '';
  if (remainSec >= 0) return label + ' <b>' + remainSec + ' 分钟</b>';
  return label + ' 已超 <b class="down">' + (-remainSec) + ' 分钟</b>';
}

function openOrder(tid) {
  var m = $('ordModal');
  if (!m || !tid) return;
  m.hidden = false;
  $('ordTitle').textContent = '运单 ' + tid;
  $('ordBody').innerHTML = modalSkel(6);
  api('/api/order?trackingId=' + encodeURIComponent(tid) +
      (ACCT ? '&acct=' + q(ACCT) : ''))
    .then(function (j) {
      if (!j || !j.ok) {
        $('ordBody').innerHTML = '<div class="hint">' +
          esc((j && (j.err || j.error)) || '取不到详情') + '</div>';
        return;
      }
      function dt(ts) {
        if (!ts) return '';
        var d = new Date(ts * 1000);
        var p = function (n) { return ('0' + n).slice(-2); };
        return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' +
          p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
      }
      function hm(ts) {
        if (!ts) return '';
        var d = new Date(ts * 1000);
        var p = function (n) { return ('0' + n).slice(-2); };
        return p(d.getHours()) + ':' + p(d.getMinutes());
      }
      function line(k, v, cls) {
        if (v === undefined || v === null || v === '') return '';
        return '<div class="ord-line"><span class="k">' + k + '</span>' +
          '<span class="v' + (cls ? ' ' + cls : '') + '">' + esc(String(v)) + '</span></div>';
      }
      var h = '';
      var now = Math.floor(Date.now() / 1000);
      /* ★ 2026-12-15（用户「超平台时间、超骑手时间都错得离谱」）：
         已完成单不能拿「现在」去减期望时间 —— 那样每过一分钟就多超一分钟
         （截图里显示"已超 537 分钟"，实际只超了 5 分钟）。
         平台在详情里直接给了两个超时毫秒字段，优先用；
         没有就用「实际送达时刻」当基准；只有还没送达的单才用 now。 */
      var ST = {10:'待分配',20:'待到店',80:'待取货',30:'配送中',40:'已送达',90:'配送失败'};
      var finished = (j.state === 40 || j.state === 90);
      var doneTs = j.deliverAt || 0;
      if (!doneTs && finished) {
        var evs0 = j.events || [];
        for (var _i0 = evs0.length - 1; _i0 >= 0; _i0--) {
          var _n0 = evs0[_i0].name || '';
          if (_n0.indexOf('送达') >= 0 || _n0.indexOf('完成') >= 0) {
            doneTs = evs0[_i0].ts; break;
          }
        }
      }
      var refTs = (finished && doneTs) ? doneTs : now;
      var _oE = finished ? j.overExpectSec : null;
      var _oD = finished ? j.overDriverSec : null;
      var left = j.expectAt ? Math.round((j.expectAt - refTs) / 60) : null;
      var dleft = j.driverAt ? Math.round((j.driverAt - refTs) / 60) : null;
      var meta = [];
      var _t1 = ordOvertxt(_oE, left, '距平台期望');
      var _t2 = ordOvertxt(_oD, dleft, '距骑手时间');
      if (_t1) meta.push(_t1);
      if (_t2) meta.push(_t2);
      meta.push('配送骑手：' + esc(j.knight || '—') + (j.knightPhone ? ' ' + esc(j.knightPhone) : ''));
      h += '<div class="ord-head2">' +
        '<div class="oh-st">' + esc(ST[j.state] || ('状态' + (j.state || ''))) + '</div>' +
        '<div class="oh-meta">' + meta.join(' ｜ ') + '</div></div>';

      // ② 进度图：骑手接单 → 到店 → 取餐 → 送达
      var evs = j.events || [];
      function pickEv() {
        var want = [['接单'], ['到店'], ['取货', '取餐'], ['送达', '完成']];
        return want.map(function (kws) {
          for (var i = 0; i < evs.length; i++) {
            var n = evs[i].name || '';
            for (var k = 0; k < kws.length; k++) if (n.indexOf(kws[k]) >= 0) return evs[i];
          }
          return null;
        });
      }
      var NODES = ['骑手接单', '到店', '取餐', '送达'];
      var got = pickEv();
      var lastDone = -1;
      got.forEach(function (e, i) { if (e) lastDone = i; });
      function dur(a, b) {
        var sec = Math.round((b.ts - a.ts));
        if (sec < 60) return sec + '秒';
        if (sec < 3600) return Math.round(sec / 60) + '分';
        return (sec / 3600).toFixed(1) + '时';
      }
      function dstr(ts) {
        if (!ts) return '';
        var d = new Date(ts * 1000);
        var p = function (n) { return ('0' + n).slice(-2); };
        return (d.getMonth() + 1) + '-' + p(d.getDate()) + '<br>' +
          p(d.getHours()) + ':' + p(d.getMinutes());
      }
      h += '<div class="pg">';
      for (var i = 0; i < 4; i++) {
        var e = got[i];
        var cls = e ? 'done' : '';
        if (i === lastDone && lastDone < 3) cls += ' now';
        h += '<div class="pg-node ' + cls + '"><i></i><b>' + NODES[i] + '</b>' +
          '<em>' + (e ? dstr(e.ts) : '—') + '</em></div>';
        if (i < 3) {
          var cdone = got[i] && got[i + 1];
          h += '<div class="pg-conn' + (cdone ? ' done' : '') + '">' +
            (cdone ? '<span>' + dur(got[i], got[i + 1]) + '</span>' : '') + '</div>';
        }
      }
      h += '</div>';

      // ② 取餐信息
      h += '<div class="ord-sec"><h4>取餐信息</h4>';
      h += line('商家', (j.merchant || '') + (j.seq ? '  #' + j.seq : ''));
      h += line('取餐地址', j.merchantAddr);
      h += line('联系电话', j.merchantPhone);
      h += line('预计出餐', dt(j.cookAt));
      h += '</div>';

      // ③ 送餐信息
      h += '<div class="ord-sec"><h4>送餐信息</h4>';
      h += line('顾客姓名', j.customer);
      h += line('顾客地址', j.customerAddr);
      h += line('联系电话', j.customerPhone);
      h += line('平台期望送达', dt(j.expectAt), left !== null && left < 0 ? 'down' : '');
      h += line('骑手时间', dt(j.driverAt));
      // ★ 2026-12-06：三个时间的区别
      //   平台期望 = 承诺给顾客的（超了就算超时，固定不变）
      //   骑手时间 = 骑手端看到的考核时间（通常晚 1~3 分钟）
      //   系统预测 = 平台实时算的（单子晚了它跟着往后推，不能用来判超时）
      var pcls = '';
      if (j.predictAt && j.expectAt) {
        var _d = (j.predictAt - j.expectAt) / 60000;
        pcls = _d > 8 ? 'p-red' : (_d >= 0 ? 'p-yel' : 'p-grn');
      }
      h += line('系统预测', dt(j.predictAt), pcls);
      h += line('导航距离', j.distance ? j.distance + ' km' : '');
      h += '</div>';

      // ④ 商品
      if (j.items && j.items.length) {
        h += '<div class="ord-sec"><h4>商品明细</h4><div class="ord-items">';
        j.items.forEach(function (x) {
          h += '<div class="ord-item' + (x.canceled ? ' canceled' : '') + '">' +
            '<span class="n">' + esc(x.name) + '</span>' +
            '<span class="q">×' + x.qty + '</span>' +
            (x.price ? '<span class="p">¥' + x.price + '</span>' : '') + '</div>';
        });
        h += '</div>';
        if (j.payAmount !== '') {
          h += '<div class="ord-sum">共 ' + j.shopCount + ' 件 · 实付 <b>¥' +
            j.payAmount + '</b></div>';
        }
        h += '</div>';
      }

      // ⑤ 订单信息
      h += '<div class="ord-sec"><h4>订单信息</h4>';
      h += line('订单来源', j.source);
      h += line('订单号', j.orderNo);
      h += line('备注', j.remark);
      h += '</div>';

      // ⑥ 异常报备
      h += '<div class="ord-sec"><h4>异常报备</h4>';
      if (j.abnormal && j.abnormal.length) {
        j.abnormal.forEach(function (a) {
          h += '<div class="ord-abn"><b>' + esc(a.name || '') + '</b>' +
            (a.status ? ' · ' + esc(a.status) : '') +
            (a.judge && a.judge !== '/' ? ' · ' + esc(String(a.judge)) : '') +
            (a.by ? ' · 报备人 ' + esc(a.by) : (a.src ? ' · 报备方 ' + esc(a.src) : '')) +
            '</div>';
        });
      } else {
        h += '<div class="ord-empty">暂无</div>';
      }
      h += '</div>';

      $('ordBody').innerHTML = h;
    })
    .catch(function (e) {
      $('ordBody').innerHTML = '<div class="hint">' + esc(String(e).slice(0, 80)) + '</div>';
    });
}

/* ★ 2026-12-06：违规单明细弹窗（坏单 / 申诉） */
function openVio() {
  var m = $('vioModal');
  if (!m) return;
  m.hidden = false;
  $('vioMeta').textContent = '加载中…';
  $('vioTbl').innerHTML = '<tbody><tr><td colspan="8">' + modalSkel(6) + '</td></tr></tbody>';
  api('/api/violation?range=3&limit=300' + (ACCT ? '&acct=' + q(ACCT) : ''))
    .then(function (j) {
      if (!j.ok) { $('vioMeta').textContent = j.error || '加载失败'; return; }
      var d = j.d3 || {}, rows = j.list || [];
      var top = (HOME.data && HOME.data.vioTop) || [];
      var topTxt = top.length ? ' ｜ 被罚最多：' +
        top.slice(0, 3).map(function (t) { return t.rider + '(' + t.n + ')'; }).join('、') : '';
      $('vioMeta').textContent = '近 3 天 ' + (d.n || 0) + ' 单 · 涉及 ' +
        (d.amount || 0) + ' 元 · 待申诉 ' + (d.appealable || 0) +
        ' · 申诉中 ' + (d.appealing || 0) + ' · 成功 ' + (d.success || 0) +
        ' · 失败 ' + (d.failed || 0) + topTxt;
      var h = '<tr><th>时间</th><th>骑手</th><th>站点</th><th>原因</th>' +
        '<th>申诉</th><th>剩余</th><th>金额</th></tr>';
      rows.forEach(function (r) {
        var t = (r.time || '').replace('T', ' ').slice(5, 16);
        var cls = r.appeal === 10 ? 'style="color:#c2410c;font-weight:600"' : '';
        h += '<tr><td>' + esc(t) + '</td><td>' + esc(r.rider || '') + '</td>' +
          '<td>' + esc((r.team || '').replace('-UB', '')) + '</td>' +
          '<td title="' + esc(r.reason || '') + '">' + esc((r.reason || '').slice(0, 22)) + '</td>' +
          '<td ' + cls + '>' + esc(r.appealName || '') + '</td>' +
          '<td ' + cls + '>' + esc(r.appeal === 10 ? (r.expire || '') : '') + '</td>' +
          '<td>' + (r.amount ? r.amount + ' 元' : '') + '</td></tr>';
      });
      $('vioTbl').innerHTML = h;
    })
    .catch(function (e) { $('vioMeta').textContent = String(e).slice(0, 80); });
}

/* ★ 2026-12-07（用户「前端要能接收到后端的更新呀，不然每次都要点刷新」）：
   后端每 55 秒刷一次缓存，前端每 25 秒读一次缓存接口（只读内存，几十毫秒），
   两者错开，最坏 80 秒能看到新数据，正常情况下 30~60 秒。
   用轮询而不是 SSE/WebSocket：手机端保持长连接耗电，而预警 1 分钟的延迟无所谓。 */
var ALERT_POLL = { timer: null, badge: null, busy: false, lastAt: 0, failN: 0 };

function alertPollStart() {
  if (ALERT_POLL.timer) return;
  ALERT_POLL.timer = setInterval(alertPollTick, 25000);
  setTimeout(alertPollTick, 3000);          // 进页面 3 秒后先补一次
  // 「X 秒前」每 10 秒走一次，别让文案停在原地
  if (!ALERT_POLL.badge) {
    ALERT_POLL.badge = setInterval(function () {
      if (HOME.alerts) updateAlertBadge(HOME.alerts);
    }, 10000);
  }
}

function alertPollStop() {
  if (ALERT_POLL.timer) { clearInterval(ALERT_POLL.timer); ALERT_POLL.timer = null; }
}

function alertPollTick() {
  // 后台标签页不轮询；手动 force 期间也让路；运营页不用刷预警
  if (document.hidden) return;
  if (ALERT_POLL.busy) return;
  if (document.body.className.indexOf('view-home') < 0) return;
  if (!HOME.alerts) return;                  // 首屏还没拿到，等正常加载流程
  ALERT_POLL.busy = true;
  api('/api/alerts' + (ACCT ? '?acct=' + q(ACCT) : ''))
    .then(function (a) {
      ALERT_POLL.busy = false;
      ALERT_POLL.failN = 0;
      if (!a || !a.ok) return;
      // 后端快照的 at 没变说明没刷新过，不重绘（避免闪）
      if (HOME.alerts && HOME.alerts.at === a.at) return;
      HOME.alerts = a;
      swrSet('alerts', a);
      renderAlerts(a);
      updateAlertBadge(a);
    })
    .catch(function () {
      ALERT_POLL.busy = false;
      // 连续失败（网络断了）就退避：25s → 50s → 100s，最多 100s
      ALERT_POLL.failN++;
      if (ALERT_POLL.failN >= 2 && ALERT_POLL.timer) {
        clearInterval(ALERT_POLL.timer);
        ALERT_POLL.timer = null;
        var wait = Math.min(100000, 25000 * Math.pow(2, ALERT_POLL.failN - 1));
        setTimeout(function () { if (!ALERT_POLL.timer) alertPollStart(); }, wait);
      }
    });
}

/* 标签页切回来时立刻补一次，别等下一个周期 */
document.addEventListener('visibilitychange', function () {
  if (!document.hidden) setTimeout(alertPollTick, 1200);
});

/* 预警数据的「刚刚更新」提示 */
function updateAlertBadge(a) {
  var el = document.getElementById('alertsFresh');
  if (!el || !a || !a.at) return;
  var sec = Math.max(0, Math.floor(Date.now() / 1000 - a.at));
  el.textContent = sec < 60 ? (sec + ' 秒前') : (Math.floor(sec / 60) + ' 分钟前');
  el.title = '数据时间：' + new Date(a.at * 1000).toLocaleString('zh-CN');
}

/* ==================== 小休 / 下线自动审批（2026-12-09 整合自插件） ==================== */
var APPLY = { data: null, loading: false, timer: null };

function applyApi(path, body) {
  // ★★ 2026-12-09 修复（用户「点保存不生效、开关关不掉」）：
  //   原来 POST 走裸 fetch，没带 X-Api-Key / Authorization / API 前缀，
  //   后端 _check_key 直接 403，前端只看到「保存失败」，实际什么都没发生。
  //   现在统一走 api()，鉴权头由它负责。
  var acct = ACCT ? ((path.indexOf('?') >= 0 ? '&' : '?') + 'acct=' + q(ACCT)) : '';
  var url = '/api/apply' + path + acct;
  if (!body) return api(url);
  var b = Object.assign({}, body);
  if (ACCT) b._acct = ACCT;
  return api(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(b)
  });
}

function applyWindowsText(cfg) {
  // ★ 2026-12-09：时段已合并，只认 customPeriods（windows 只是旧配置兼容）
  var t = applyTempCtrlActive(cfg);
  if (t) {
    // ★ 2027-01-01：临时管控期间，其他时段已冻结，直接显示临时时段
    return '⏳临时管控 ' + t.start + '-' + t.end + '（其他时段冻结）';
  }
  var ws = ((cfg && cfg.customPeriods) || []).length
    ? cfg.customPeriods : ((cfg && cfg.windows) || []);
  if (!ws.length) return '未设时段 · 全天';
  ws = ws.slice().sort(function (a, b) { return String(a.start || '').localeCompare(String(b.start || '')); });
  return ws.map(function (w) { return w.start + '-' + w.end; }).join(' / ');
}

/* ★ 2026-12-25：Android 原生壳（TWA/WebView 壳）小组件同步。
   PWA 在原生壳里运行时，把当前出勤 + 审批快照通过 JS 桥推给原生层，
   原生 AppWidgetProvider 立即刷新桌面小组件（同时把接口地址/密钥留给
   原生 WorkManager 后台定时拉 /api/widget）。浏览器里 window.AndroidWidget 不存在，直接跳过。 */
function pwaSyncWidget() {
  try {
    var w = window.AndroidWidget;
    if (!w || typeof w.sync !== 'function') return;
    var s = (ATT.data && ATT.data.sum) || {};
    var p = (ATT.data && ATT.data.period) || {};
    var a = (APPLY.data && APPLY.data.today) || {};
    var pend = APPLY.data ? APPLY.data.pending : 0;
    w.sync(JSON.stringify({
      at: Math.floor(Date.now() / 1000),
      period: p.name || '',
      scheduled: s.scheduled || 0,
      online: s.online || 0,
      attend: s.attend || 0,
      notOnline: s.notOnline || 0,
      onRate: s.scheduled ? Math.round(s.online * 1000 / s.scheduled) / 10 : null,
      reject: a.reject || 0,
      leave: a.leave || 0,
      other: a.other || 0,
      pending: (typeof pend === 'number' ? pend : 0),
      sites: (((ATT.data && ATT.data.sites) || []).filter(function (x) { return x && x.scheduled; })
        .sort(function (x, y) { return (y.notOnline || 0) - (x.notOnline || 0); })
        .slice(0, 12).map(function (x) {
          return { name: shortArea ? shortArea(x.name) : (x.name || ''),
                   scheduled: x.scheduled || 0, online: x.online || 0,
                   attend: x.attend || 0, notOnline: x.notOnline || 0 };
        })),
      tgt: (typeof dashTgt === 'function' ? dashTgt() : null),
      api: API || location.origin,
      apiKey: APIKEY || '',
      acct: ACCT || ''
    }));
  } catch (e) {}
}

function loadApply(force) {
  if (APPLY.loading) return;
  APPLY.loading = true;
  if (!APPLY.data) {
    var _cj = swrGet('apply');
    if (_cj) { APPLY.data = _cj.d; renderApplyCard(); }
  }
  applyApi('').then(function (j) {
    APPLY.loading = false;
    APPLY.data = j;
    swrSet('apply', j);
    renderApplyCard();
    pwaSyncWidget();
  }).catch(function () {
    APPLY.loading = false;
  });
}

/* ═══════════ 实时出勤（2026-12-10，从 APK 骑手列表搬过来）═══════════
   一件事分两屏：
     首页卡片 —— 应排 / 出勤率 / 在线 / 排班未在线（颜色说话）
     明细弹窗 —— 站点排行 + 骑手名单（默认只看「排班了没在线」和「异常」）
   数据 60 秒缓存在服务端，前端 30 秒自动刷一次。 */
var ATT = { data: null, timer: null, loading: false, filter: 'sched' };

function loadAtt(force) {
  if (ATT.loading) return;
  ATT.loading = true;
  if (!ATT.data) {
    var _ca = swrGet('att');
    if (_ca) {
      ATT.data = _ca.d;
      renderAttCard();
      var _b0 = $('attBody');
      if (_b0) paintAtt(_b0);
    }
  }
  api('/api/attendance/live?acct=' + q(ACCT) + (force ? '&force=1' : '')).then(function (j) {
    ATT.loading = false;
    if (!j || !j.ok) return;
    ATT.data = j;
    swrSet('att', j);
    renderAttCard();
    pwaSyncWidget();
    var body = $('attBody');
    if (body) paintAtt(body);
  }).catch(function () { ATT.loading = false; });
}

/* ★ 2026-12-10：别叫 fmtDur —— 4615 行已经有一个，
   同名会被它覆盖，出勤里显示成「60 分 0 秒」。 */
function attDur(sec) {
  var n = Number(sec) || 0;
  if (!n) return '0';
  var h = Math.floor(n / 3600), m = Math.floor((n % 3600) / 60);
  if (h) return h + 'h' + (m < 10 ? '0' : '') + m;
  return m + '分';
}

function renderAttCard() {
  var box = $('attSec');
  if (!box) return;
  var j = ATT.data;
  if (!j) {
    box.innerHTML = '<div class="mtr-card ops idle">' +
      '<div class="mtr-top"><span class="mtr-name">出勤</span><span class="mtr-pill">加载中</span></div>' +
      '<div class="mtr-val">—</div><div class="mtr-sub">加载中…</div></div>';
    return;
  }
  var s = j.sum || {}, p = j.period || {};
  // ★ 2026-12-25（用户「出勤:改成显示在线率」）：首页出勤卡主数值改看在线率
  //   （在线 ÷ 实排），出勤率退到副标题里，两率口径与明细页一致。
  var onRate = s.scheduled ? (s.online * 100 / s.scheduled) : null;
  var rate = onRate == null ? '—' : onRate.toFixed(1) + '%';
  var exc = s.exception || 0, noOn = s.notOnline || 0;
  var rn = Number(onRate) || 0;
  var cls = rn >= 85 ? 'ok' : (rn >= 50 ? 'warn' : 'bad');
  var pill = rn >= 85 ? '正常' : (rn >= 50 ? '关注' : '偏低');
  box.innerHTML = '<div class="mtr-card ops ' + cls + '">' +
    '<div class="mtr-top"><span class="mtr-name">出勤</span>' +
      '<span class="mtr-pill">' + pill + '</span></div>' +
    '<div class="mtr-val">' + rate + '<span class="mtr-unit">在线率</span></div>' +
    '<div class="mtr-sub">在线 ' + (s.online || 0) + ' / 实排 ' + (s.scheduled || 0) +
      ' · 未在线 ' + noOn + ' · 出勤率 ' + (s.rate == null ? '—' : s.rate + '%') + '</div>' +
    '<div class="mtr-ft"><span>' + esc(p.name || '') + ' · 实时</span>' +
      '<span class="lnk" onclick="openAtt()">明细 ›</span></div></div>';
}

function openAtt() {
  // ★ 2026-12-13：没数据也先弹壳（原来直接 toast 不弹，用户以为点坏了）
  var sub0 = ATT.data
    ? (esc((ATT.data.period || {}).name || '') + ' · ' +
       esc(new Date(ATT.data.at * 1000).toTimeString().slice(0, 5)))
    : '加载中…';
  applyModal({
    head: '<b>出勤明细</b><em id="attSub">' + sub0 + '</em>',
    body: '<div id="attBody">' + (ATT.data ? '' : modalSkel(8)) + '</div>'
  });
  if (ATT.data) paintAtt($('attBody'));
  // ★ 2026-12-19：不再传 force=1 —— 后台常驻预热，请求直接读内存快照
  else loadAtt();
  if (!ATT.timer) {
    ATT.timer = setInterval(function () {
      if (!$('attBody')) { clearInterval(ATT.timer); ATT.timer = null; return; }
      loadAtt();
    }, 30000);
  }
}

function attPick(f) {
  ATT.filter = f;
  var b = $('attBody');
  if (b) paintAtt(b);
}

/* 当前时段是否有排班：scheduledTimeCode 是否包含当前 timeCode（无 timeCode 时退回全天排班） */
function attIsSched(x, tc) {
  if (!tc) return !!x.scheduled;
  var cs = x.schedCodes || [];
  for (var i = 0; i < cs.length; i++) { if (parseInt(cs[i], 10) === tc) return true; }
  return false;
}

/* 在线状态：1 在线 / 4 申请下线中 / 5 申请小休中 都算在线（2026-12-19） */
function attIsOnline(x) { return x.status === 1 || x.status === 4 || x.status === 5; }

function paintAtt(box) {
  var j = ATT.data;
  if (!j || !box) return;
  var sc = box.scrollTop;
  var s = j.sum || {};
  var riders = j.riders || [];
  var _tc = parseInt((j.schedCode != null ? j.schedCode : j.timeCode) || '0', 10);
  var nSched = riders.filter(function (x) { return attIsSched(x, _tc); }).length;
  var nOn = riders.filter(function (x) { return attIsSched(x, _tc) && attIsOnline(x); }).length;
  var nOffBo = riders.filter(function (x) { return attIsSched(x, _tc) && !attIsOnline(x) && (x.bo || 0) > 0; }).length;
  var nOffZ = riders.filter(function (x) { return attIsSched(x, _tc) && !attIsOnline(x) && !(x.bo || 0); }).length;
  var chips = [
    ['sched', '排班', nSched],
    ['online', '在线（在线率）', nOn],
    ['offbo', '下线背单', nOffBo],
    ['offzero', '下线0背单', nOffZ]
  ];
  var onRate = s.scheduled ? (s.online * 100 / s.scheduled) : null;
  var h = '<div class="ap-err" style="background:#f8fafc;color:#334155">实排 <b>' +
    (s.scheduled || 0) + '</b> · 在线 <b>' + (s.online || 0) + '</b>' +
    (onRate == null ? '' : '（在线率 ' + onRate.toFixed(1) + '%）') +
    ' · 出勤 <b>' + (s.attend || 0) + '</b>' +
    (s.rate == null ? '' : '（' + Math.round(Number(s.rate)) + '%）') +
    ' · 下线背单 <b style="color:#c2410c">' + nOffBo + '</b>' +
    ' · 下线0背单 <b style="color:#c2410c">' + nOffZ + '</b>' +
    (j.err ? '<br>取数告警：' + esc(j.err) : '') +
    '<div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap">' +
    '<button class="ap-btn ghost" style="font-size:12px;padding:5px 10px" onclick="openAttCfg()">自动推送设置</button>' +
    '<button class="ap-btn ghost" style="font-size:12px;padding:5px 10px" onclick="attPushNow(this)">立即推送一次</button>' +
    '</div></div>';

  h += '<div class="ap-sec">站点<span style="font-weight:400;color:#94a3b8">（按排班未在线排序）</span></div>';
  h += (j.sites || []).filter(function (x) { return x.scheduled > 0 || x.online > 0; })
    .map(function (x) {
      var cls = x.notOnline >= 5 ? 'ap-no' : (x.notOnline > 0 ? 'ap-skip' : 'ap-ok');
      var _sr = x.scheduled ? (x.online * 100 / x.scheduled) : null;
      return '<div class="ap-item"><div class="ap-i1"><b>' + dutyName(x) + '</b>' +
        '<span class="' + cls + '">未在线 ' + x.notOnline + '</span></div>' +
        '<div class="ap-i2"><b class="ap-facts">实排 ' + x.scheduled +
        ' · 在线 ' + x.online + (_sr == null ? '' : '（在线率 ' + _sr.toFixed(1) + '%）') +
        ' · 出勤 ' + x.attend + (x.rate == null ? '' : '（' + Math.round(Number(x.rate)) + '%）') +
        ' · 下线背单 ' + (x.offBo || 0) + ' · 下线0背单 ' + (x.offZero || 0) +
        '</b></div></div>';
    }).join('') || '<div class="ap-empty">暂无站点数据</div>';

  h += '<div class="ap-sec">骑手</div><div class="ap-btnrow" style="margin-bottom:8px">' +
    chips.map(function (c) {
      return '<button class="ap-btn' + (ATT.filter === c[0] ? ' on' : ' ghost') +
        '" style="font-size:12px;padding:5px 10px" onclick="attPick(\'' + c[0] + '\')">' +
        c[1] + ' ' + c[2] + '</button>';
    }).join('') + '</div>';

  var list = riders.filter(function (x) {
    if (!attIsSched(x, _tc)) return false;
    if (ATT.filter === 'online') return attIsOnline(x);
    if (ATT.filter === 'offbo') return !attIsOnline(x) && (x.bo || 0) > 0;
    if (ATT.filter === 'offzero') return !attIsOnline(x) && !(x.bo || 0);
    return true;
  });
  if (ATT.filter === 'offbo') {
    list.sort(function (a, b) { return (b.bo || 0) - (a.bo || 0); });
  }
  h += list.slice(0, 200).map(function (x) {
    var st = x.status === 1;
    var cls = st ? 'ap-ok' : (x.scheduled ? 'ap-no' : 'ap-skip');
    var tags = [];
    if (x.scheduled) tags.push(st ? '排班在线' : '排班未在线');
    if (x.exception) tags.push('异常');
    if (x.outCircle && st) tags.push('圈外');
    if (st && x.orders === 0) tags.push('零单');
    var vios = x.vio || [];
    return '<div class="ap-item"><div class="ap-i1"><b>' + dutyName(x) + '</b>' +
      '<em>' + esc(x.site.replace(/-UB$/, '')) + '</em>' +
      '<span class="' + cls + '">' + esc(x.statusText) + '</span></div>' +
      '<div class="ap-i2"><b class="ap-facts">在线 ' + attDur(x.onlineSec) +
      ' · 有效 ' + attDur(x.validSec) + ' · 完单 ' + x.orders +
      ' · 背单 ' + x.bo + '</b>' +
      (tags.length ? ' ｜ ' + esc(tags.join(' · ')) : '') + '</div>' +
      (vios.length ? '<div class="att-vio">违规：' +
        esc(vios.slice(0, 3).join('；')) + '</div>' : '') +
      '</div>';
  }).join('') || '<div class="ap-empty">没有符合条件的骑手</div>';
  if (list.length > 200) h += '<div class="ap-empty">还有 ' + (list.length - 200) + ' 人未显示</div>';

  box.innerHTML = h;
  box.scrollTop = sc;
}

/* ═══════════ 出勤预警自动推送（2026-12-19）═══════════
   推送方法同值班预警：dws 互动卡片原地刷新；可设置站点、选择推送群。 */
var ATT_GRP = { id: '', name: '', list: [] };
var ATT_SITES = [];      // [{teamId,name}]
var ATT_PICK = {};       // teamId -> true

function openAttCfg() {
  applyModal({
    head: '<b>出勤预警推送设置</b><em>改完点保存</em>',
    body: '<div id="attCfgBody">' + modalSkel(4) + '</div>'
  });
  api('/api/att/cfg?acct=' + q(ACCT)).then(function (j) {
    var box = $('attCfgBody');
    if (!box) return;
    if (!j || !j.ok) { box.innerHTML = '<div class="ap-empty">配置加载失败</div>'; return; }
    var c = j.cfg || {};
    ATT_SITES = j.sites || [];
    ATT_PICK = {};
    (c.sites || []).forEach(function (t) { ATT_PICK[String(t)] = true; });
    ATT_GRP = { id: c.group || '', name: c.groupName || c.group || '', list: [] };
    box.innerHTML =
      '<div class="ap-sec">自动推送（钉钉 CLI 卡片，同值班预警）</div>' +
      '<div class="ap-pr"><span>启用</span><select id="acEn">' +
      '<option value=""' + (c.enabled ? '' : ' selected') + '>关闭</option>' +
      '<option value="1"' + (c.enabled ? ' selected' : '') + '>开启</option></select></div>' +
      '<div class="ap-pr"><span>刷新间隔</span><input id="acRef" type="number" min="30" max="600" value="' +
      (c.refreshSec || 60) + '" style="width:70px"><em style="color:#94a3b8;font-size:11.5px">秒（30~600）</em></div>' +
      '<div class="ap-sec">站点（不选＝全部站点）' +
      '<a href="javascript:;" onclick="attSiteAll()" style="float:right;font-weight:400;font-size:12px;color:#2563eb">全选/清空</a></div>' +
      '<div class="ap-btnrow" id="acSites" style="flex-wrap:wrap;margin-bottom:8px">' +
      (ATT_SITES.map(function (x) {
        var k = String(x.teamId);
        return '<button class="ap-btn' + (ATT_PICK[k] ? ' on' : ' ghost') +
          '" data-tid="' + esc(k) + '" style="font-size:12px;padding:5px 10px" ' +
          'onclick="attSitePick(\'' + esc(k) + '\')">' + esc(shortArea(x.name || k)) + '</button>';
      }).join('') || '<span class="ap-empty">暂无站点</span>') + '</div>' +
      '<div class="dt-row"><span>推送群</span>' +
      '<b class="dt-val gc-cur" id="acGrpCur">' + esc(ATT_GRP.name || '（未选择）') + '</b></div>' +
      '<div class="gc-box">' +
      '<input class="dt-in gc-q" id="acGrpQ" type="search" placeholder="搜索群名（如：福州、预警群）…" autocomplete="off">' +
      '<div class="gc-list" id="acGrpList"><div class="gc-hint">正在加载群列表…</div></div></div>' +
      '<div class="ap-actions"><button class="ap-btn" onclick="attSaveCfg()">保存</button>' +
      '<button class="ap-btn ghost" onclick="openAtt()">返回明细</button></div>';
    var qEl = $('acGrpQ');
    if (qEl) qEl.oninput = function () { attGrpPaint(); };
    var listEl = $('acGrpList');
    if (listEl) listEl.onclick = function (e) {
      var el = e.target && e.target.closest ? e.target.closest('.gc-opt') : null;
      if (el) attGrpPick(el.getAttribute('data-id') || '');
    };
    api('/api/deliver/groups').then(function (g) {
      var box2 = $('acGrpList');
      if (!box2) return;
      if (!g || !g.ok) { box2.innerHTML = '<div class="gc-hint">群列表取不到，稍后再试</div>'; return; }
      var lst = g.groups || [];
      var has = false;
      for (var i = 0; i < lst.length; i++) if (lst[i].id === ATT_GRP.id) has = true;
      if (ATT_GRP.id && !has) lst.unshift({ id: ATT_GRP.id, name: ATT_GRP.name || ATT_GRP.id, n: 0 });
      ATT_GRP.list = lst;
      attGrpPaint();
    }).catch(function () {
      var b2 = $('acGrpList');
      if (b2) b2.innerHTML = '<div class="gc-hint">群列表加载失败</div>';
    });
  }).catch(function () {
    var b = $('attCfgBody');
    if (b) b.innerHTML = '<div class="ap-empty">配置加载失败</div>';
  });
}

function attSitePick(tid) {
  tid = String(tid);
  if (ATT_PICK[tid]) delete ATT_PICK[tid]; else ATT_PICK[tid] = true;
  var box = $('acSites');
  if (box) {
    for (var i = 0; i < box.children.length; i++) {
      var b = box.children[i];
      if (b.getAttribute('data-tid') === tid) {
        b.className = 'ap-btn' + (ATT_PICK[tid] ? ' on' : ' ghost');
      }
    }
  }
}

function attSiteAll() {
  var any = false;
  ATT_SITES.forEach(function (x) { if (ATT_PICK[String(x.teamId)]) any = true; });
  ATT_PICK = {};
  if (!any) ATT_SITES.forEach(function (x) { ATT_PICK[String(x.teamId)] = true; });
  var box = $('acSites');
  if (box) {
    for (var i = 0; i < box.children.length; i++) {
      var b = box.children[i];
      var k = b.getAttribute('data-tid');
      b.className = 'ap-btn' + (ATT_PICK[k] ? ' on' : ' ghost');
    }
  }
}

function attGrpPick(id) {
  if (!id) { ATT_GRP.id = ''; ATT_GRP.name = ''; }
  else {
    for (var i = 0; i < ATT_GRP.list.length; i++) {
      if (ATT_GRP.list[i].id === id) {
        ATT_GRP.id = id; ATT_GRP.name = ATT_GRP.list[i].name || id; break;
      }
    }
  }
  var cur = $('acGrpCur');
  if (cur) cur.textContent = ATT_GRP.name || '（未选择）';
  attGrpPaint();
}

function attGrpPaint() {
  var box = $('acGrpList');
  if (!box) return;
  var qEl = $('acGrpQ');
  var qq = String((qEl && qEl.value) || '').trim().toLowerCase();
  var all = ATT_GRP.list || [];
  var h = '';
  var n = 0;
  for (var i = 0; i < all.length; i++) {
    var g = all[i];
    if (qq && String(g.name || '').toLowerCase().indexOf(qq) < 0) continue;
    n++;
    h += '<div class="gc-opt' + (g.id === ATT_GRP.id ? ' on' : '') + '" data-id="' +
      esc(g.id) + '"><span>' + esc(g.name || g.id) + '</span>' +
      (g.n ? '<em>' + g.n + '人</em>' : '') + '</div>';
  }
  var tip = '';
  if (!all.length) tip = '正在加载群列表…';
  else if (qq) tip = n ? ('匹配 ' + n + ' / ' + all.length + ' 个群') : '没有匹配的群';
  else tip = '共 ' + all.length + ' 个群 · 输入关键字筛选';
  if (qq && !n) h += '<div class="gc-hint gc-none">没有匹配「' + esc(qq) + '」的群</div>';
  box.innerHTML = '<div class="gc-hint">' + esc(tip) + '</div>' + h;
}

function attSaveCfg() {
  var ref = Number(($('acRef') || {}).value || 60);
  var sites = [];
  ATT_SITES.forEach(function (x) {
    if (ATT_PICK[String(x.teamId)]) sites.push(Number(x.teamId));
  });
  var cfg = {
    enabled: !!($('acEn') || {}).value,
    refreshSec: Math.min(600, Math.max(30, ref || 60)),
    sites: sites,
    group: ATT_GRP.id || '',
    groupName: ATT_GRP.name || ''
  };
  api('/api/att/cfg?acct=' + q(ACCT), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ _acct: ACCT, cfg: cfg })
  }).then(function (r) {
    if (r && r.ok) { toast('已保存'); openAtt(); }
    else toast('保存失败：' + ((r && r.error) || '未知'));
  }).catch(function () { toast('保存失败'); });
}

function attPushNow(btn) {
  if (btn) { btn.disabled = true; btn.textContent = '推送中…'; }
  api('/api/att/push?acct=' + q(ACCT), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ _acct: ACCT })
  }).then(function (r) {
    if (btn) { btn.disabled = false; btn.textContent = '立即推送一次'; }
    toast(r && r.ok ? '已推送' : ('推送失败：' + ((r && r.error) || '未知')));
  }).catch(function () {
    if (btn) { btn.disabled = false; btn.textContent = '立即推送一次'; }
    toast('推送失败');
  });
}

/* ═══════════ 值班预警（2026-12-10，从 APK 搬来）═══════════
   APK 里的"预警"是两套规则：
     ① 时长预警 —— 人还在线，但按现在的有效时长这班干不满（冗余 < 阈值）
     ② 单量预警 —— 快下班了，剩余时间 <= 提前量，单量还差一大截
   两个口径分开算：本时段看班次目标，全天看当天总数。
   服务端 7 秒左右出结果（要拉两份出勤数据），前端打开时异步取。 */
var DUTY = { data: null, loading: false, timer: null, tab: 'current' };

function loadDuty() {
  if (DUTY.loading) return;
  DUTY.loading = true;
  if (!DUTY.data) {
    var _cd = swrGet('duty');
    if (_cd) {
      DUTY.data = _cd.d;
      renderDutyCard();
      var _db0 = $('dutyBody');
      if (_db0) paintDuty(_db0);
    }
  }
  api('/api/duty?acct=' + q(ACCT)).then(function (j) {
    DUTY.loading = false;
    if (!j || !j.ok) return;
    DUTY.data = j;
    swrSet('duty', j);
    renderDutyCard();
    var b = $('dutyBody');
    if (b) paintDuty(b);
  }).catch(function () { DUTY.loading = false; });
}

function dutyDur(sec) {
  // ★ 格式统一成「1h05」/「25分」，不要一会儿 1h5m 一会儿 1h
  var n = Math.abs(Number(sec) || 0), m = Math.floor(n / 60);
  var t = m >= 60 ? (Math.floor(m / 60) + 'h' + ('0' + (m % 60)).slice(-2)) : (m + '分');
  return (Number(sec) < 0 ? '-' : '') + t;
}


/* ★ 2026-12-10（用户「要做一个进程健康度检测，比如值班预警那入口那里，健康是绿色」）
   值班预警有没有在真干活，光看"0 人"看不出来 —— 采样线程停了、平台挂了、
   钉钉推不出去，界面长得一模一样。这里给一个圆点，点一下看详情。 */
var DUTY_HB = {
  ok:   { c: '#16a34a', t: '健康', d: '采样正常，数据新鲜' },
  warn: { c: '#f59e0b', t: '降级', d: '数据偏旧或推送失败' },
  bad:  { c: '#dc2626', t: '异常', d: '采样失败或数据过期' },
  idle: { c: '#94a3b8', t: '待机', d: '未开启自动推送，也无人查看' }
};

/* ★★ 2026-12-10（用户「所有模块都要有健康检查，按接口/进程分开检查」）：
   后端 health.py 给每个后台线程记「进程心跳」+「接口结果」两个维度，
   /api/health 返回全部模块的判定（纯内存，不发任何平台请求）。
   前端只拉一次、缓存 60 秒，各卡片标题旁挂一个小圆点。 */
var HLM = { at: 0, mods: {}, worst: '', loading: false };

function loadHealth(force) {
  if (!force && Date.now() - HLM.at < 60000 && HLM.at) return;
  if (HLM.loading) return;
  HLM.loading = true;
  api('/api/health').then(function (j) {
    var h = (j && j.modules) || {};
    HLM.mods = h.mods || {};
    HLM.worst = h.state || '';
    HLM.at = Date.now();
    HLM.loading = false;
    refreshHealthDots();
  }).catch(function () { HLM.loading = false; });
}

function hmOf(mod) { return HLM.mods[mod] || null; }

/* 卡片标题旁的小圆点。mod 支持逗号分隔（多模块取最差）。 */
function hmDot(mod, label) {
  var list = String(mod).split(',');
  var best = null, rank = { ok: 0, idle: 1, warn: 2, bad: 3 }, worst = -1;
  for (var i = 0; i < list.length; i++) {
    var m = hmOf(list[i].trim());
    if (!m) continue;
    var r = rank[m.state] == null ? 0 : rank[m.state];
    if (r > worst) { worst = r; best = m; }
  }
  if (!best) return '';
  var col = { ok: '#16a34a', warn: '#f59e0b', bad: '#dc2626', idle: '#94a3b8' }[best.state] || '#94a3b8';
  var txt = label || { ok: '健康', warn: '降级', bad: '异常', idle: '待机' }[best.state] || '';
  return '<i class="hm-hdot" data-mod="' + mod + '" onclick="hmAll(\'' + mod + '\')"' +
    ' style="display:inline-block;width:7px;height:7px;border-radius:50%;margin-left:6px;' +
    'vertical-align:middle;background:' + col + '"></i>' +
    (txt ? '<span class="hm-hlbl" style="font-size:11px;font-weight:400;color:' + col +
      ';margin-left:4px;vertical-align:middle">' + txt + '</span>' : '');
}

function refreshHealthDots() {
  var ns = document.querySelectorAll('.hm-hdot');
  for (var i = 0; i < ns.length; i++) {
    var mods = (ns[i].getAttribute('data-mod') || '').split(',');
    var rank = { ok: 0, idle: 1, warn: 2, bad: 3 }, worst = -1, st = 'idle';
    for (var k = 0; k < mods.length; k++) {
      var m = hmOf(mods[k].trim());
      if (!m) continue;
      var r = rank[m.state] == null ? 0 : rank[m.state];
      if (r > worst) { worst = r; st = m.state; }
    }
    ns[i].style.background = ({ ok: '#16a34a', warn: '#f59e0b', bad: '#dc2626', idle: '#94a3b8' })[st] || '#94a3b8';
  }
}

function hmAll(focus) {
  var rank = { ok: 0, idle: 1, warn: 2, bad: 3 };
  var rows = [];
  for (var k in HLM.mods) rows.push({ id: k, v: HLM.mods[k] });
  rows.sort(function (a, b) {
    return (rank[b.v.state] || 0) - (rank[a.v.state] || 0);
  });
  var col = { ok: '#16a34a', warn: '#f59e0b', bad: '#dc2626', idle: '#94a3b8' };
  var nm = { ok: '健康', warn: '降级', bad: '异常', idle: '待机' };
  var nOk = 0;
  rows.forEach(function (r) { if (r.v.state === 'ok') nOk++; });
  var body = '';
  if (!rows.length) {
    body = '<div class="ap-item">还没拿到健康数据，稍等几秒…</div>';
  } else {
    for (var i = 0; i < rows.length; i++) {
      var v = rows[i].v;
      var c = col[v.state] || '#94a3b8';
      var hit = focus && (',' + focus + ',').indexOf(',' + rows[i].id + ',') >= 0;
      body += '<div class="ap-item"' + (hit ? ' style="background:#f8fafc"' : '') + '>' +
        '<div class="ap-i1"><b>' + esc(v.label || rows[i].id) + '</b>' +
        '<span style="color:' + c + ';font-size:12px;margin-left:8px">' +
        (nm[v.state] || v.state) + '</span>' +
        '<span style="float:right;color:#94a3b8;font-size:11px">' +
        (v.kind === 'proc' ? '进程' : '数据') + '</span></div>' +
        '<div class="ap-i2"><b class="ap-facts">' + esc(v.why || '') + '</b>' +
        (v.runs ? ' · ' + v.runs + ' 轮' : '') + (v.fails ? ' · 失败 ' + v.fails : '') +
        (v.lastOkTxt ? ' · 上次成功 ' + esc(v.lastOkTxt) : '') +
        (v.rows != null ? ' · ' + v.rows + ' 条' : '') + '</div></div>';
    }
  }
  body += '<div class="ap-sec">判定</div>' +
    '<div class="ap-item" style="color:#64748b;font-size:12px;line-height:1.7">' +
    '进程类：超时未心跳=异常，3 倍内=降级<br>' +
    '数据类：超过刷新周期 2 倍未更新=降级<br>' +
    '全部读内存心跳，不额外请求平台</div>';
  applyModal({ head: '<div><b>模块健康</b>' +
    '<div class="ap-sub">' + nOk + ' / ' + rows.length + ' 正常</div></div>', body: body });
}

function dutyHbHtml(j) {
  var h = (j && j.health) || {};
  var st = DUTY_HB[h.state] ? h.state : 'idle';
  var m = DUTY_HB[st];
  return '<span class="duty-hb" onclick="event.stopPropagation();dutyHbInfo()" ' +
    'style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;' +
    'font-size:11.5px;font-weight:400;color:' + m.c + ';margin-left:8px">' +
    '<i style="width:7px;height:7px;border-radius:50%;background:' + m.c +
    ';display:inline-block;' + (st === 'ok' ? 'box-shadow:0 0 0 3px ' + m.c + '22;' : '') +
    '"></i>' + m.t + '</span>';
}


function dutyHbRecheck() {
  toast('正在检测…');
  api('/api/duty?acct=' + q(ACCT) + '&force=1').then(function (j) {
    if (!j || !j.ok) { toast('检测失败'); return; }
    DUTY.data = j;
    renderDutyCard();
    var b = $('dutyBody');
    if (b) paintDuty(b);
    closeApplyModal();
    dutyHbInfo();
  }).catch(function () { toast('检测失败'); });
}

function dutyHbInfo() {
  var j = DUTY.data || {}, h = j.health || {}, cfg = j.cfg || {};
  var st = DUTY_HB[h.state] ? h.state : 'idle';
  var m = DUTY_HB[st];
  var age = h.snapshotAgeSec;
  var ageTxt = age == null || age < 0 ? '还没采过'
    : (age < 60 ? age + ' 秒前' : Math.floor(age / 60) + ' 分钟前');
  var piv = h.pushAt ? new Date(h.pushAt * 1000).toTimeString().slice(0, 5) : '还没推过';
  var rows = [
    ['状态', m.t + ' · ' + (h.why || m.d)],
    ['最近采样', ageTxt + '（间隔 ' + (h.sampleSec || cfg.sampleSec || 30) + ' 秒）'],
    ['采样轮次', (h.runs || 0) + ' 轮' + (h.fails ? '，失败 ' + h.fails + ' 次' : '')],
    ['最近推送', piv + (h.pushCount ? '（累计 ' + h.pushCount + ' 次）' : '')],
    ['钉钉', h.pushOk === false ? '上次失败：' + (h.pushErr || '未知')
      : (h.pushOk === true ? '上次成功' : '还没推过')]
  ];
  applyModal({
    head: '<b>值班预警 · 运行状态</b><em>' + esc(new Date().toTimeString().slice(0, 5)) + '</em>',
    body: '<div style="padding:4px 0 10px;display:flex;align-items:center;gap:8px">' +
      '<i style="width:10px;height:10px;border-radius:50%;background:' + m.c +
      ';display:inline-block;box-shadow:0 0 0 4px ' + m.c + '22"></i>' +
      '<b style="font-size:15px;color:' + m.c + '">' + m.t + '</b>' +
      '<span style="color:#64748b;font-size:12.5px">' + esc(h.why || m.d) + '</span></div>' +
      rows.map(function (r) {
        return '<div class="ap-pr"><span>' + r[0] + '</span><span style="color:#334155;' +
          'font-size:12.5px;text-align:right">' + esc(String(r[1])) + '</span></div>';
      }).join('') +
      '<div class="ap-pr" style="color:#94a3b8;font-size:11.5px;line-height:1.6"><span></span>' +
      '<span>判定：快照 ≤3 倍采样间隔=健康；3~10 倍=降级；&gt;10 倍或采样失败=异常</span></div>' +
      '<div class="ap-actions"><button class="ap-btn" onclick="dutyHbRecheck()">立即检测</button>' +
      '<button class="ap-btn ghost" onclick="closeApplyModal()">关闭</button></div>'
  });
}

function renderDutyCard() {
  var box = $('dutySec');
  if (!box) return;
  var j = DUTY.data;
  if (!j) {
    box.innerHTML = '<div class="mtr-card ops idle">' +
      '<div class="mtr-top"><span class="mtr-name">值班预警</span><span class="mtr-pill">加载中</span></div>' +
      '<div class="mtr-val">—</div><div class="mtr-sub">扫描中…</div></div>';
    return;
  }
  var cur = j.current || {}, all = j.allday || {};
  var cn = (cur.dur || []).length + (cur.order || []).length;
  var an = (all.dur || []).length + (all.order || []).length;
  var pname = (j.period || {}).name || '';
  var bad = cur.ok === false;
  var cls = bad ? 'bad' : (cn ? 'warn' : 'ok');
  var pill = bad ? '取数失败' : (cn ? '预警' : '正常');
  box.innerHTML = '<div class="mtr-card ops ' + cls + '">' +
    '<div class="mtr-top"><span class="mtr-name">值班预警' + dutyHbHtml(j) + '</span>' +
      '<span class="mtr-pill">' + pill + '</span></div>' +
    '<div class="mtr-val">' + cn + '<span class="mtr-unit">人当前时段</span></div>' +
    '<div class="mtr-sub">时长 ' + ((cur.dur || []).length) + ' · 单量 ' + ((cur.order || []).length) +
      ' · 全天 ' + an + ' 人</div>' +
    '<div class="mtr-ft"><span>' + esc(pname) + ' · ' +
      esc(new Date((j.at || 0) * 1000).toTimeString().slice(0, 5)) + '</span>' +
      '<span class="lnk" onclick="openDuty()">明细 ›</span></div></div>';
}

function openDuty() {
  // ★ 2026-12-13：弹窗先出来，没数据就骨架占位（有缓存则直接画）
  applyModal({
    head: '<b>值班预警</b><em id="dutySub"></em>',
    body: '<div id="dutyBody">' + (DUTY.data ? '' : modalSkel(7)) + '</div>'
  });
  if (DUTY.data) paintDuty($('dutyBody'));
  else loadDuty();            // 没缓存就立刻拉（骨架先顶着）
  dutyRestartTimer();
}

/* ★ 2026-12-10（用户「刷新数据跟推送间隔分开设置」，默认 30 秒，10~180 可调）：
   弹窗开着时按 refreshSec 轮询，和后台自动推送的 everyMin 完全独立。 */
function dutyRefreshSec() {
  var c = (DUTY.data && DUTY.data.cfg) || {};
  var v = parseInt(c.refreshSec, 10);
  if (!(v >= 10 && v <= 180)) v = 30;
  return v;
}

/* ★ 2026-12-11（用户「我设了四个不同间隔，怎么只显示 10 分钟」）：
   状态行原来读的是早就废弃的 auto.everyMin（写死 10），四类间隔真正生效的是
   cfg.push.curDur/curOrder/dayDur/dayOrder。这里按真实配置拼出来。 */
function dutyPushIv(cfg) {
  var p = (cfg || {}).push || {};
  return '时段时长 ' + (p.curDur || 10) + ' / 时段完单 ' + (p.curOrder || 10) +
    ' / 全天时长 ' + (p.dayDur || 30) + ' / 全天完单 ' + (p.dayOrder || 30) + ' 分钟';
}

function dutyRestartTimer() {
  if (DUTY.timer) { clearInterval(DUTY.timer); DUTY.timer = null; }
  DUTY.timer = setInterval(function () {
    if (!$('dutyBody')) { clearInterval(DUTY.timer); DUTY.timer = null; return; }
    loadDuty();
  }, dutyRefreshSec() * 1000);
}

function dutyTab(t) {
  DUTY.tab = t;
  var b = $('dutyBody');
  if (b) paintDuty(b);
}

/* ★ 2026-12-10（用户「点明细能直接打电话」）：有手机号就做成 tel: 链接。
   手机号来自后端 rider_mobile 表（每天从员工管理同步一次）。 */
/* ★ 2026-12-11（用户「站点名优化，只有 xx站，去掉 xx区、xx市之前的内容」）：
   手机上看明细，站点列太长会把后面的数字挤出屏幕。
   「福州台江区茶亭站」→「茶亭站」，「福州福清市福清万达站」→「福清万达站」。 */
function dutySite(v) {
  var raw = String(v || '');
  var s = raw.replace(/-UB$/, '');
  var cities = ['福州', '厦门', '泉州', '莆田', '宁德', '南平', '三明', '龙岩', '漳州'];
  for (var i = 0; i < cities.length; i++) {
    if (s.indexOf(cities[i]) === 0) { s = s.slice(cities[i].length); break; }
  }
  for (var j = 0; j < s.length; j++) {
    var c = s.charAt(j);
    if (c === '市' || c === '区' || c === '县') {
      if (j + 1 < s.length) s = s.slice(j + 1);
      break;
    }
  }
  return s || raw;
}

function dutyName(x) {
  var nm = esc(x.name || '');
  var mob = String(x.mobile || '').trim();
  if (mob.length === 11 && /^1\d{10}$/.test(mob)) {
    return '<a href="tel:' + mob + '" style="color:#0f766e;text-decoration:none">' + nm +
      '<span style="font-size:11px;color:#94a3b8;font-weight:400"> ' + mob.slice(0, 3) +
      '****' + mob.slice(7) + '</span></a>';
  }
  return nm;
}

function paintDuty(box) {
  var j = DUTY.data;
  if (!j || !box) return;
  var sc = box.scrollTop;
  var d = j[DUTY.tab] || {};
  var cfg = j.cfg || {};
  var h = '<div class="ap-btnrow" style="margin-bottom:10px">' +
    '<button class="ap-btn' + (DUTY.tab === 'current' ? ' on' : ' ghost') +
    '" style="font-size:12px;padding:6px 8px;white-space:nowrap" onclick="dutyTab(\'current\')">本时段 ' +
    ((((j.current || {}).dur || []).length + ((j.current || {}).order || []).length)) + '</button>' +
    '<button class="ap-btn' + (DUTY.tab === 'allday' ? ' on' : ' ghost') +
    '" style="font-size:12px;padding:6px 8px;white-space:nowrap" onclick="dutyTab(\'allday\')">全天 ' +
    ((((j.allday || {}).dur || []).length + ((j.allday || {}).order || []).length)) + '</button>' +
    '<button class="ap-btn ghost" style="font-size:12px;padding:6px 8px;white-space:nowrap" onclick="openDutyCfg()">设置</button>' +
    '</div>';

  if (d.ok === false) {
    h += '<div class="ap-err">取数失败：' + esc(d.error || '') + '</div>';
  } else {
    h += '<div class="ap-err" style="background:#f8fafc;color:#334155">目标 <b>' +
      dutyDur(d.targetSec) + '</b> / <b>' + (d.orderTarget || 0) + '</b> 单 · 剩余 <b>' +
      dutyDur(d.remainSec) + '</b> · ' +
      (d.scope === 'allday' ? '排全天班' : '本时段排班') + ' <b>' + (d.scheduled || 0) +
      '</b> · 其中在线 <b>' + (d.online || 0) + '</b><br>阈值 ' + dutyDur(d.thresholdSec) +
      ' · 提前量 ' + dutyDur(d.leadSec) + '</div>';

    var dur = d.dur || [], ord = d.order || [];
    /* ★ 2026-12-10：采样状态提示。
       cold = 刚打开，只有基准还没对比；stale = 隔太久重建了基准。
       这两种情况时长预警一定为空，不说明白用户会以为功能坏了。 */
    var gs = d.growState, gsTxt = '';
    if (gs === 'cold') gsTxt = '首次采样，' + dutyRefreshSec() + ' 秒后再看就能判断时长走没走';
    else if (gs === 'stale') gsTxt = '距上次采样超过 3 分钟，基准已重置，' + dutyRefreshSec() + ' 秒后出结果';
    else if (gs === 'fast') gsTxt = '两次采样间隔太近，下一轮再判断';
    if (gsTxt) h += '<div class="ap-err" style="background:#eff6ff;color:#1d4ed8;font-size:12px">' + esc(gsTxt) + '</div>';

    h += '<div class="ap-sec">时长不够<em style="font-weight:400;color:#94a3b8">（离线或时长停滞，按现状干不满）</em></div>';
    h += dur.map(function (x) {
      return '<div class="ap-item"><div class="ap-i1"><b>' + dutyName(x) + '</b>' +
        '<em>' + esc(dutySite(x.site)) + '</em>' +
        '<span class="' + (x.online ? 'ap-skip' : 'ap-no') + '">' + esc(x.statusText) + '</span>' +
        /* ★ 2026-12-12（用户「有违规就在站点*骑手那一列写违规」）：网页明细同步标出来 */
        (x.punish ? '<span style="color:#b91c1c;font-weight:700;font-size:12px;margin-left:4px">违规</span>' : '') +
        /* ★ 2026-12-11（用户「时长预警把冗余放名字旁边」）：手机上先看到差多少 */
        '<span style="color:#c2410c;font-weight:600;font-size:12px"> ' +
        dutyDur(x.redundant) + '</span></div>' +
        '<div class="ap-i2"><b class="ap-facts">有效 ' + dutyDur(x.valid) + ' / 目标 ' +
        dutyDur(x.target) +
        ' ｜ 在途 ' + (x.road || 0) + ' 单'+
        (x.why ? '<span style="color:#94a3b8"> ｜ ' + esc(x.why) + '</span>' : '') +
        ' ｜ 剩余 ' + dutyDur(x.remain) + '</div></div>';
    }).join('') || '<div class="ap-empty">没有时长预警</div>';

    h += '<div class="ap-sec">单量不够<em style="font-weight:400;color:#94a3b8">（完单+在途也不够，剩余时间内补不齐）</em></div>';
    h += ord.map(function (x) {
      return '<div class="ap-item"><div class="ap-i1"><b>' + dutyName(x) + '</b>' +
        '<em>' + esc(dutySite(x.site)) + '</em>' +
        '<span class="' + (x.online ? 'ap-skip' : 'ap-no') + '">' + esc(x.statusText) + '</span></div>' +
        '<div class="ap-i2"><b class="ap-facts">' +
        /* ★ 2026-12-10（用户「订单预警要加上配送中的单量再判断够不够」）：
           只看完单会低估。手上压着 2 单在送的人，实际差多少要算上在途。 */
        /* ★ 2026-12-11（用户「可以写成 完单 3+1/5，在途包括待到店和待取餐」）：
           在途 = 调度台在途单（待分配/待到店/待取货/配送中），后端算好放 x.road。
           始终写出 +N，在途为 0 也写，免得看不出到底算没算。 */
        '完单 ' + x.orders + '+' + (x.road || 0) + '/' + x.orderTarget +
        ' · 差 <b style="color:#c2410c">' + x.gap + '</b> 单</b> ｜ 剩余 ' + dutyDur(x.remain) + '</div></div>';
    }).join('') || '<div class="ap-empty">没有单量预警</div>';
  }

  var ding = cfg.ding || {};
  var auto = cfg.auto || {};
  h += '<div class="ap-actions"><button class="ap-btn" onclick="dutyPush()">推送到钉钉</button>' +
    '<button class="ap-btn ghost" onclick="loadDuty();toast(\'重新扫描中…\')">重新扫描</button></div>';
  h += '<div class="ap-empty" style="text-align:left;line-height:1.7">' +
    (ding.webhook ? '钉钉已配置' : '⚠ 钉钉未配置，点「设置」填 webhook') +
    ' · 自动推送' + (auto.enabled ? '开着（' + dutyPushIv(cfg) + '；新触发立即推）' : '关着') +
    ' · ' + ((cfg.cli || {}).enabled
      ? ('出口：钉钉CLI卡片（每 ' + ((cfg.cli || {}).refreshSec || 60) + ' 秒刷新，被覆盖才重发）')
      : '出口：群机器人') + '</div>';

  box.innerHTML = h;
  box.scrollTop = sc;
  var sub = $('dutySub');
  if (sub) sub.textContent = (j.period || {}).name + ' · ' +
    new Date((j.at || 0) * 1000).toTimeString().slice(0, 5);
}

function dutyPush() {
  toast('推送中…');
  api('/api/duty/push', { method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ _acct: ACCT, scope: DUTY.tab }) }).then(function (r) {
    if (r && r.ok) toast('已推送 ' + (r.sent || 0) + ' 条');
    else toast('推送失败：' + ((r && r.error) || '未知') + ((r && r.skipped) ? '（' + r.skipped + ' 条无内容）' : ''));
  }).catch(function (e) { toast('推送失败：' + String(e).slice(0, 60)); });
}

var DUTY_CFG_HTML = null;

/* ★ 2026-12-10：站点负责人编辑区。
   数据流：DUTY.data.current.sites = [[teamId, 站点名], ...]（后端 scan 给的全站清单）
        DUTY.data.cfg.leaders = { teamId: [{name, phone}] }
   改动先放 DUTY._lds 草稿里，点保存才提交，避免边改边丢失。 */
function dutyLds() {
  if (!DUTY._lds) {
    var src = (DUTY.data && DUTY.data.cfg && DUTY.data.cfg.leaders) || {};
    DUTY._lds = JSON.parse(JSON.stringify(src));
  }
  return DUTY._lds;
}

function dutySites() {
  var j = DUTY.data || {};
  var sc = j.current || j.allday || {};
  var out = (sc.sites || []).map(function (x) { return { id: String(x[0]), name: x[1] }; });
  // 兜底：快照没带到就从命中人员里凑（至少不空白）
  if (!out.length) {
    var seen = {};
    ['current', 'allday'].forEach(function (k) {
      var d = j[k] || {};
      (d.dur || []).concat(d.order || []).forEach(function (x) {
        var id = String(x.teamId || '');
        if (id && !seen[id]) { seen[id] = 1; out.push({ id: id, name: x.site || id }); }
      });
    });
  }
  return out;
}

function dutyLeadersHtml(cfg) {
  var lds = dutyLds(), sites = dutySites();
  if (!sites.length) {
    return '<div class="ap-empty">还没有站点信息，先打开一次预警再回来设置</div>';
  }
  return sites.map(function (s) {
    var rows = lds[s.id] || [];
    var body = rows.map(function (x, i) {
      return '<div class="ap-i2" style="display:flex;gap:6px;align-items:center;margin-top:4px">' +
        '<input value="' + esc(x.name) + '" placeholder="姓名" style="flex:0 0 74px;min-width:0" ' +
        'oninput="dutyLdSet(\'' + s.id + '\',' + i + ',\'name\',this.value)">' +
        '<input value="' + esc(x.phone) + '" placeholder="11 位手机号" inputmode="numeric" style="flex:1;min-width:0" ' +
        'oninput="dutyLdSet(\'' + s.id + '\',' + i + ',\'phone\',this.value)">' +
        '<button class="ap-btn ghost" ' +
        'style="flex:0 0 34px;width:34px;min-width:34px;max-width:34px;padding:6px 0;font-size:15px;line-height:1" ' +
        'onclick="dutyLdDel(\'' + s.id + '\',' + i + ')">×</button></div>';
    }).join('');
    var cnt = rows.length ? '<em style="color:#0f766e;font-size:11.5px">' + rows.length + ' 人</em>'
                          : '<em style="color:#94a3b8;font-size:11.5px">未配</em>';
    return '<div style="padding:8px 0;border-bottom:1px solid #eef2f7">' +
      '<div class="ap-i1" style="display:flex;justify-content:space-between;align-items:center">' +
      '<b style="font-size:13px">' + esc(String(s.name).replace(/-UB$/, '')) + '</b>' + cnt + '</div>' +
      body +
      '<button class="ap-btn ghost" style="margin-top:6px;padding:3px 10px;font-size:12px" ' +
      'onclick="dutyLdAdd(\'' + s.id + '\')">+ 添加负责人</button></div>';
  }).join('');
}

function dutyLdAdd(sid) {
  var lds = dutyLds();
  lds[sid] = lds[sid] || [];
  lds[sid].push({ name: '', phone: '' });
  dutyPaintLds();
}

function dutyLdDel(sid, i) {
  var lds = dutyLds();
  if (lds[sid]) { lds[sid].splice(i, 1); if (!lds[sid].length) delete lds[sid]; }
  dutyPaintLds();
}

function dutyLdSet(sid, i, key, v) {
  var lds = dutyLds();
  if (lds[sid] && lds[sid][i]) lds[sid][i][key] = v;
}

function dutyPaintLds() {
  var host = $('duLeaders');
  if (host) host.innerHTML = dutyLeadersHtml(DUTY.data && DUTY.data.cfg);
}

// ── 时段目标（来自平台「时段设置 → 生效中方案」）──────────────────────
// ★ 2026-12-13（用户「点击时段设置，点击生效中方案，就可以获取所有时段的目标值了」）：
//   目标值不再写死在前端/后端常量里，统一由后端 shift_target 每 30 分钟同步，
//   这里只做展示 + 手动刷新。
var DUTY_TGT = null;

function dutyTgtHtml() {
  if (!DUTY_TGT) {
    return '<div style="color:#94a3b8;font-size:12px;padding:4px 0">读取中…</div>';
  }
  if (DUTY_TGT.fallback || !(DUTY_TGT.periods || []).length) {
    return '<div style="color:#d97706;font-size:12px;padding:4px 0">' +
      '还没同步到平台目标，正在用兜底值（点右上角刷新试试）</div>';
  }
  var h = '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:12.5px">' +
    '<tr style="color:#64748b"><th style="text-align:left;padding:3px 2px">时段</th>' +
    '<th style="text-align:left">时间</th><th style="text-align:right">目标时长</th>' +
    '<th style="text-align:right">目标单量</th></tr>';
  (DUTY_TGT.periods || []).forEach(function (p) {
    var on = p.current;
    h += '<tr' + (on ? ' style="background:#eff6ff;font-weight:600"' : '') + '>' +
      '<td style="padding:3px 2px">' + esc(p.name || '') + (on ? ' ·当前' : '') + '</td>' +
      '<td style="color:#64748b">' + esc((p.start || '') + '~' + (p.end || '')) + '</td>' +
      '<td style="text-align:right">' + (p.targetHours || 0).toFixed(2) + ' 时</td>' +
      '<td style="text-align:right">' + (p.orderTarget || 0) + ' 单</td></tr>';
  });
  h += '</table></div>';
  var when = DUTY_TGT.syncedAt ? new Date(DUTY_TGT.syncedAt * 1000) : null;
  var stamp = when ? (('0' + (when.getMonth() + 1)).slice(-2) + '-' +
    ('0' + when.getDate()).slice(-2) + ' ' + ('0' + when.getHours()).slice(-2) + ':' +
    ('0' + when.getMinutes()).slice(-2)) : '-';
  h += '<div style="color:#94a3b8;font-size:11px;margin-top:3px">' +
    '来源：平台生效中方案（规则 ' + esc(String(DUTY_TGT.ruleId || '-')) + '）· 同步于 ' + stamp + '</div>';
  return h;
}

function loadDutyTargets(force) {
  var box = $('duTgtBox');
  if (box) box.innerHTML = '<div style="color:#94a3b8;font-size:12px">' +
    (force ? '正在向平台拉取最新目标…' : '读取中…') + '</div>';
  api('/api/shift_target?acct=' + q(ACCT) + (force ? '&force=1' : '')).then(function (j) {
    if (j && j.ok) DUTY_TGT = j;
    var b = $('duTgtBox');
    if (b) b.innerHTML = dutyTgtHtml();
  }).catch(function () {
    var b = $('duTgtBox');
    if (b) b.innerHTML = '<div style="color:#dc2626;font-size:12px">读取失败，稍后再试</div>';
  });
}

function dutyTgtRefresh() {
  loadDutyTargets(1);
}

function openDutyCfg() {
  var j = DUTY.data || {}, cfg = j.cfg || {};
  var th = cfg.threshold || {}, ld = cfg.lead || {}, ding = cfg.ding || {}, auto = cfg.auto || {};
  var push = cfg.push || {};
  applyModal({
    head: '<b>值班预警设置</b><em>改完点保存</em>',
    body: '<div class="ap-sec">时长预警阈值（冗余低于就提示）</div>' +
      '<div class="ap-pr"><span>当前时段</span><input id="duThC" type="number" value="' +
      (th.current || 20) + '" style="width:70px"><em style="color:#94a3b8;font-size:11.5px">分钟</em></div>' +
      '<div class="ap-pr"><span>全天</span><input id="duThA" type="number" value="' +
      (th.allday || 60) + '" style="width:70px"><em style="color:#94a3b8;font-size:11.5px">分钟</em></div>' +
      '<div class="ap-sec">单量预警提前量（快下班前多久开始盯）</div>' +
      '<div class="ap-pr"><span>当前时段</span><input id="duLdC" type="number" value="' +
      (ld.current || 30) + '" style="width:70px"><em style="color:#94a3b8;font-size:11.5px">分钟</em></div>' +
      '<div class="ap-pr"><span>全天</span><input id="duLdA" type="number" value="' +
      (ld.allday || 180) + '" style="width:70px"><em style="color:#94a3b8;font-size:11.5px">分钟</em></div>' +
      '<div class="ap-pr"><span>容忍线</span><input id="duTol" type="number" value="' +
      (cfg.tolerance || 5) + '" style="width:70px"><em style="color:#94a3b8;font-size:11.5px">分钟（差太多就不提醒）</em></div>' +
      '<div class="ap-sec">数据获取（后台多久拉一次骑手时段数据）</div>' +
      '<div class="ap-pr"><span>采样间隔</span><input id="duSample" type="number" min="10" max="180" value="' +
      (cfg.sampleSec || 30) + '" style="width:70px"><em style="color:#94a3b8;font-size:11.5px">秒（10~180）</em></div>' +
      '<div class="ap-pr"><span>弹窗刷新</span><input id="duRefresh" type="number" min="10" max="180" value="' +
      (cfg.refreshSec || 30) + '" style="width:70px"><em style="color:#94a3b8;font-size:11.5px">秒（10~180）</em></div>' +
      '<div class="ap-pr" style="color:#94a3b8;font-size:11.5px;line-height:1.5"><span></span><span>时长预警要比对前后两次有效时长：<br>间隔 ≤3 分钟才判断，超了就重建基准</span></div>' +
      '<div class="ap-sec">推送间隔（四类独立，同时到期的合并成一条）</div>' +
      '<div class="ap-pr"><span>时段有效时长</span><input id="duPushCD" type="number" value="' +
      (push.curDur || 10) + '" style="width:70px"><em style="color:#94a3b8;font-size:11.5px">分钟</em></div>' +
      '<div class="ap-pr"><span>时段完单</span><input id="duPushCO" type="number" value="' +
      (push.curOrder || 10) + '" style="width:70px"><em style="color:#94a3b8;font-size:11.5px">分钟</em></div>' +
      '<div class="ap-pr"><span>全天有效时长</span><input id="duPushDD" type="number" value="' +
      (push.dayDur || 30) + '" style="width:70px"><em style="color:#94a3b8;font-size:11.5px">分钟</em></div>' +
      '<div class="ap-pr"><span>全天完单</span><input id="duPushDO" type="number" value="' +
      (push.dayOrder || 30) + '" style="width:70px"><em style="color:#94a3b8;font-size:11.5px">分钟</em></div>' +
      /* ★ 2026-12-10（用户「设置里要加站点负责人，用于自动 @ 对应负责人」）：
         参考 APK 的站点负责人设置 —— 每个站点可配多个负责人（姓名 + 11 位手机号），
         推送时按命中骑手所属站点自动 @ 到人。 */
      /* ★ 2026-12-13：时段目标来自平台生效中方案，只读展示 + 手动刷新 */
      '<div class="ap-sec">时段目标（平台生效中方案，只读）' +
      '<a href="javascript:;" onclick="dutyTgtRefresh()" style="float:right;font-weight:400;' +
      'font-size:12px;color:#2563eb">刷新</a></div>' +
      '<div id="duTgtBox">' + dutyTgtHtml() + '</div>' +
'<div class="ap-sec">站点负责人（预警时自动 @ 命中骑手所在站点的负责人）</div>' +
      '<div class="ap-pr" style="color:#94a3b8;font-size:11.5px;line-height:1.5"><span></span>' +
      '<span>钉钉 @ 人需要两件事：请求带 atMobiles + 正文出现 @号码，这里两样都做了</span></div>' +
      '<div class="ap-pr"><span>开启 @</span><select id="duAtEn">' +
      '<option value=""' + (cfg.atEnabled === false ? ' selected' : '') + '>关闭</option>' +
      '<option value="1"' + (cfg.atEnabled === false ? '' : ' selected') + '>开启</option></select></div>' +
      '<div id="duLeaders">' + dutyLeadersHtml(cfg) + '</div>' +
      /* ★ 2026-12-12（用户「钉钉机器人或 dws 可以在前端加个开关」）：
         webhook 机器人发的消息钉钉没有撤回接口；走 CLI 用本人身份发卡片才能
         「只留最近 N 条」，而且每张新卡自然落在群最下面（最新位置）。 */
      '<div class="ap-sec">推送通道</div>' +
      '<div class="ap-pr"><span>用哪个发</span><select id="duCliEn">' +
      '<option value=""' + ((cfg.cli || {}).enabled ? '' : ' selected') + '>群机器人（webhook）</option>' +
      '<option value="1"' + ((cfg.cli || {}).enabled ? ' selected' : '') + '>钉钉 CLI · 本人身份（卡片）</option>' +
      '</select></div>' +
      '<div class="ap-pr"><span>群会话 ID</span><input id="duCliGroup" type="text" value="' +
      esc((cfg.cli || {}).group || '') + '" placeholder="cidXXXXXXXX=="></div>' +
      '<div class="ap-pr"><span>卡片刷新</span><input id="duCliRef" type="number" min="30" max="600" value="' +
      ((cfg.cli || {}).refreshSec || 60) + '" style="width:70px"><em style="color:#94a3b8;font-size:11.5px">秒（30~600，到点就把最新数据刷上去）</em></div>' +
      '<div class="ap-pr" style="color:#94a3b8;font-size:11.5px;line-height:1.5"><span></span>' +
      '<span>卡片方式：时长/单量合并成<b>一张</b>卡片，按上面间隔<b>原地刷新</b>（群里不新增消息）；' +
      '只有这张卡片被别人的消息压下去（不再是群最新一条）时，下一次才重新发一张，' +
      '并撤回更早的预警卡片。@ 负责人用 openDingTalkId</span></div>' +
      '<div class="ap-sec">钉钉群机器人</div>' +
      '<div class="ap-pr"><span>webhook</span><input id="duWeb" type="text" value="' +
      esc(ding.webhook || '') + '" placeholder="https://oapi.dingtalk.com/robot/send?access_token=..."></div>' +
      '<div class="ap-pr"><span>加签 secret</span><input id="duSec" type="text" value="' +
      esc(ding.secret || '') + '" placeholder="SEC...（没有就留空）"></div>' +
      '<div class="ap-sec">自动推送</div>' +
      '<div class="ap-pr"><span>启用</span><select id="duAuto">' +
      '<option value=""' + (auto.enabled ? '' : ' selected') + '>关闭</option>' +
      '<option value="1"' + (auto.enabled ? ' selected' : '') + '>开启</option></select></div>' +
      '<div class="ap-pr" style="color:#94a3b8;font-size:11.5px;line-height:1.5"><span></span><span>有骑手刚进预警 → 立刻推一次；同一批人还在预警里，就按上面各自的间隔重复提醒</span></div>' +
      '<div class="ap-actions"><button class="ap-btn" onclick="dutySaveCfg()">保存</button>' +
      '<button class="ap-btn ghost" onclick="openDuty()">取消</button></div>'
  });
  loadDutyTargets(0);
}

function dutySaveCfg() {
  var g = function (id) { var e = $(id); return e ? e.value : ''; };
  // ★ 2026-12-10：负责人手机号先自查一遍，别等后端清洗完悄悄丢掉
  var bad = [];
  var lds = dutyLds();
  Object.keys(lds).forEach(function (sid) {
    (lds[sid] || []).forEach(function (x) {
      var nm = String(x.name || '').trim();
      var ph = String(x.phone || '').replace(/\D/g, '');
      if (!nm && !ph) return;                      // 空行忽略
      if (!nm) { bad.push('有负责人没填姓名'); return; }
      if (!/^1\d{10}$/.test(ph)) bad.push(nm + ' 的手机号不是 11 位');
    });
  });
  if (bad.length) { toast(bad[0]); return; }
  var cfg = {
    threshold: { current: Number(g('duThC')) || 20, allday: Number(g('duThA')) || 60 },
    lead: { current: Number(g('duLdC')) || 30, allday: Number(g('duLdA')) || 180 },
    tolerance: Number(g('duTol')) || 5,
    sampleSec: Math.min(180, Math.max(10, Number(g('duSample')) || 30)),
    refreshSec: Math.min(180, Math.max(10, Number(g('duRefresh')) || 30)),
    leaders: dutyLds(),
    atEnabled: g('duAtEn') === '1',
    push: {
      curDur: Math.max(1, Number(g('duPushCD')) || 10),
      curOrder: Math.max(1, Number(g('duPushCO')) || 10),
      dayDur: Math.max(1, Number(g('duPushDD')) || 30),
      dayOrder: Math.max(1, Number(g('duPushDO')) || 30)
    },
    ding: { webhook: g('duWeb').trim(), secret: g('duSec').trim() },
    cli: {
      enabled: g('duCliEn') === '1',
      group: g('duCliGroup').trim(),
      keep: 1,                      /* ★ 2026-12-12：卡片只保留最新一张 */
      card: true,
      refreshSec: Math.min(600, Math.max(30, Number(g('duCliRef')) || 60))
    },
    auto: { enabled: !!g('duAuto') }
  };
  api('/api/duty/config', { method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ _acct: ACCT, cfg: cfg }) }).then(function (r) {
    if (r && r.ok) { toast('已保存'); openDuty(); loadDuty(); dutyRestartTimer(); }
    else toast('保存失败：' + ((r && r.error) || '未知'));
  }).catch(function (e) { toast('保存失败：' + String(e).slice(0, 60)); });
}

function renderApplyCard() {
  var box = $('applySec');
  if (!box) return;
  var j = APPLY.data;
  if (!j || !j.ok) {
    box.innerHTML = '<div class="mtr-card ops idle">' +
      '<div class="mtr-top"><span class="mtr-name">小休审批</span><span class="mtr-pill">未加载</span></div>' +
      '<div class="mtr-val">—</div><div class="mtr-sub">未加载</div></div>';
    return;
  }
  var cfg = j.cfg || {}, on = !!cfg.enabled, today = j.today || {};
  var pending = j.pending || 0;
  var cls = on ? (pending > 0 ? 'warn' : 'ok') : 'idle';
  var pill = on ? (pending > 0 ? ('待审批 ' + pending) : '运行中') : '已关闭';
  box.innerHTML = '<div class="mtr-card ops ' + cls + '">' +
    '<div class="mtr-top"><span class="mtr-name">小休审批</span>' +
      '<span class="mtr-pill">' + pill + '</span></div>' +
    '<div class="mtr-val">' + pending + '<span class="mtr-unit">单待审批</span></div>' +
    '<div class="mtr-sub">今日 拒绝 ' + (today.reject || 0) + ' · 放过 ' + (today.leave || 0) +
      (today.fail ? ' · 失败 ' + today.fail : '') + '</div>' +
    '<div class="mtr-ft"><span>' + (on ? (j.inWindow ? '运行中' : '已开启 · 不在时段') : '已关闭') + '</span>' +
      '<span class="lnk" onclick="openApply()">明细 ›</span></div></div>';
}

function applyToggle(on) {
  applyApi('/toggle', { enabled: !!on, _acct: ACCT }).then(function (r) {
    if (r && r.ok) { loadApply(1); toast('自动审批已' + (r.enabled ? '开启' : '关闭')); }
    else toast('操作失败');
  });
}

function applyRunNow(btn) {
  if (btn) { btn.disabled = true; btn.textContent = '执行中…'; }
  applyApi('/run', { _acct: ACCT }).then(function (r) {
    if (btn) { btn.disabled = false; btn.textContent = '立即跑一轮'; }
    if (r && r.ok) {
      toast(r.skipped ? ('未执行：' + r.skipped) : ('处理 ' + (r.acted || 0) + ' 单'));
      loadApply(1);
      if ($('apModal')) openApply();
    } else toast((r && r.err) || '执行失败');
  }).catch(function () {
    if (btn) { btn.disabled = false; btn.textContent = '立即跑一轮'; }
    toast('执行失败');
  });
}

/* ---------- 明细弹窗 ---------- */
/* ★★ 2026-12-13 23:20（用户「点设置先弹窗，数据后台加载就好，所有前端都要这样，
   不然卡一下我多点几次体验很差，我宁愿进入页面后等加载」）：
   统一约定：**弹窗永远先出来**，内容用骨架占位，数据回来再填。
   任何 open* / 设置弹窗都不许 await 接口再弹。 */
function modalSkel(rows) {
  rows = rows || 6;
  var out = '<div class="ap-skel">';
  for (var i = 0; i < rows; i++) {
    out += '<div class="ap-sk-row"><i></i><b></b></div>';
  }
  return out + '</div>';
}

function modalSkelSet(el, html) {
  if (el) el.innerHTML = html;
}

/* ★ 2026-12-15（用户「点进详情退不回来，只能退回首页」）：
   弹窗是单例（apModal 只有一个），子弹窗一开旧的就没了。
   这里加一个「返回回调」：子弹窗登记 onBack，关闭时自动重建父弹窗。 */
var MODAL_BACK = null;
function applyModal(html, onBack) {
  MODAL_BACK = (typeof onBack === 'function') ? onBack : null;
  var old = $('apModal');
  var replacing = !!old;
  if (old) old.parentNode.removeChild(old);
  var d = document.createElement('div');
  d.id = 'apModal';
  d.className = 'ap-mask';
  d.innerHTML = '<div class="ap-panel"><div class="ap-head">' + html.head +
    '<span class="ap-x" onclick="closeApplyModal()">✕</span></div>' +
    '<div class="ap-body">' + html.body + '</div></div>';
  d.onclick = function (e) { if (e.target === d) closeApplyModal(); };
  document.body.appendChild(d);
  // ★ 2026-12-21：统一走 lockBody 计数（原来直接 classList.add/remove，
  //   与 toolsView/hrView 的 lockBody 计数混用会互相打架，导致背景能滚或关不掉锁）。
  if (!replacing) lockBody();
  return d;
}

/* ★ 2026-12-09：明细里的倒计时，每秒刷新 —— 直接用「申请时间 + 延迟」算，
   不依赖后端轮询，所以看起来是连续的。 */
var AP_CD = {
  timer: null,
  start: function () {
    AP_CD.stop();
    AP_CD.tick();
    AP_CD.timer = setInterval(AP_CD.tick, 1000);
  },
  stop: function () {
    if (AP_CD.timer) { clearInterval(AP_CD.timer); AP_CD.timer = null; }
  },
  tick: function () {
    var now = Date.now();
    document.querySelectorAll('#apModal .ap-cd').forEach(function (el) {
      var dl = Number(el.getAttribute('data-dl') || 0);
      if (!dl) return;
      var left = Math.round((dl - now) / 1000);
      if (left > 0) {
        el.textContent = '还剩 ' + left + ' 秒执行';
      } else {
        // ★ 2026-12-09（用户「不应该是通过中/拒绝中么」）：到点后直接说动作方向
        var a = el.getAttribute('data-act');
        el.textContent = a === 'approve' ? '通过中…'
                        : (a === 'reject' ? '拒绝中…' : '执行中…');
      }
      el.classList.toggle('ap-cd-hot', left > 0 && left <= 30);
      el.classList.toggle('ap-cd-go', left <= 0);
    });
  }
};

function closeApplyModal(opts) {
  opts = opts || {};
  AP_CD.stop();
  AP_MODE = '';
  AP_KIND = '';
  AP_KIND_DATA = {};
  AP_COUNTS = null;
  if (AP_REFRESH) AP_REFRESH.stop();
  var d = $('apModal');
  if (!d) return;
  d.parentNode.removeChild(d);
  unlockBody();
  if (MODAL_BACK) {
    var _bf = MODAL_BACK;
    MODAL_BACK = null;
    try { _bf.call(null); } catch (e) {}
  }
}

/* ★★ 2026-12-09（用户「点开明细很慢」+「处理完成的也不会更新」）：
   ① 先拿上次的数据立刻画出来（秒开），再异步拉最新替换；
   ② 弹窗开着时每 10 秒自动刷新 —— 后台批完的单会自己从待审批里消失、
      「最近处理」也会继续长，不用反复关掉重开。 */
var AP_REFRESH = { timer: null };

function applyPlanHtml(j) {
  var enabled = !!(j.cfg && j.cfg.enabled);
  return (j.plan || []).map(function (x) {
    var pd = x.predict || x.action;
    var act, cls;
    if (x.action === 'leave') {
      act = '放过'; cls = 'ap-skip';
    } else if (!enabled) {
      act = '不干预'; cls = 'ap-skip';
    } else {
      act = { approve: '等待通过', reject: '等待拒绝', skip: '不处理' }[pd] || '待定';
      cls = pd === 'reject' ? 'ap-no' : (pd === 'approve' ? 'ap-ok' : 'ap-skip');
    }
    var facts = ['背单 ' + (x.bo == null ? '—' : x.bo),
                 '排班' + (x.hasShift === true ? '有' : (x.hasShift === false ? '无' : '未知')),
                 x.etaLast ? ('末单 ' + x.etaLast + (x.etaN > 1 ? '（' + x.etaN + '单）' : '')) : '',
                 x.applyTime ? x.applyTime.slice(11, 19) : ''].filter(Boolean);
    var dl = 0;
    if (x.applyTime) {
      var t0 = new Date(String(x.applyTime).replace(/-/g, '/')).getTime();
      if (!isNaN(t0)) dl = t0 + (x.waitSec || 0) * 1000;
    }
    var cd;
    if (x.action === 'leave') {
      cd = '交给平台超时自动通过';
    } else if (!enabled) {
      cd = '自动审批已关闭 · 等待平台超时自动通过';
    } else if (x.action === 'wait' && dl) {
      cd = (x.reason ? esc(x.reason) + ' · ' : '') +
        '<span class="ap-cd" data-dl="' + dl + '" data-act="' + esc(pd) + '">还剩 --</span>';
    } else {
      cd = esc(x.reason || '');
    }
    return '<div class="ap-item"><div class="ap-i1"><b>' + esc(x.knight || '—') + '</b>' +
      '<em>' + esc(x.type || '') + '</em><span class="' + cls + '">' + esc(act) + '</span></div>' +
      '<div class="ap-i2"><b class="ap-facts">' + esc(facts.join(' · ')) + '</b>' +
      (cd ? ' ｜ ' + cd : '') + '</div></div>';
  }).join('');
}

function applyRecentHtml(j) {
  var enabled = !!(j.cfg && j.cfg.enabled);
  var rows = (j.recent || []).map(function (x) {
    var act = { approve: '通过', reject: '拒绝', leave: '放过' }[x.action] || x.action;
    // ★ 2026-12-09（用户「被系统或他人点击的也要显示」）：
    //   source=other 的是平台超时 / 插件 / 其他调度处理的，标签直接写处理人。
    var other = x.source === 'other';
    var resTxt = other
      ? (x.auditor === '系统' ? '系统' : (x.auditor || '他人'))
      : (x.result === 'ok' ? '已成功' : (x.result === 'fail' ? '失败' : ''));
    var resCls = other ? 'ap-other' : (x.result === 'ok' ? 'ap-ok' : 'ap-no');
    var facts = [];
    if (x.bo != null) facts.push('背单 ' + x.bo);
    if (x.rule) facts.push({ backorder: '背单联动', period: '时段', default: '默认', none: '无' }[x.rule] || x.rule);
    facts.push(x.ts ? new Date(x.ts * 1000).toTimeString().slice(0, 8) : '');
    return '<div class="ap-item"><div class="ap-i1"><b>' + esc(x.knight || '—') + '</b>' +
      '<em>' + esc(x.type || '') + '</em>' +
      (resTxt ? '<span class="' + resCls + '">' + esc(resTxt) + '</span>' : '') +
      '<span style="margin-left:6px;color:#475569;font-weight:600">' + esc(act) + '</span></div>' +
      '<div class="ap-i2"><b class="ap-facts">' + esc(facts.filter(Boolean).join(' · ')) + '</b>' +
      (x.reason ? ' ｜ ' + esc(x.reason) : '') +
      (x.err ? ' ｜ <span style="color:#b91c1c">' + esc(x.err) + '</span>' : '') +
      '</div></div>';
  }).join('');
  return rows || ('<div class="ap-empty">还没有处理记录' + (enabled ? '' : '（自动审批未开启）') + '</div>');
}

/* ★ 2026-12-10：开关和操作搬进弹窗（首页卡只剩状态）。
   放最顶部，一进来就能改，不用再滚到底。 */
function applyToolbarHtml(j) {
  var cfg = (j && j.cfg) || {};
  var on = !!cfg.enabled;
  return '<div class="ap-btnrow" style="margin-bottom:10px">' +
    '<button class="ap-btn' + (on ? ' on' : '') + '" onclick="applyToggle(' + (!on) + ')">' +
    (on ? '关闭自动审批' : '开启自动审批') + '</button>' +
    '<button class="ap-btn ghost" onclick="openApplyCfg()">设置</button>' +
    '<button class="ap-btn ghost" onclick="applyRunNow(this)">立即跑一轮</button>' +
    '</div>';
}

/* ★ 2026-12-24（用户「拒绝 500 · 放过 6 · 他人处理 1492 这里加个按钮选择这三种类型可以查看」）：
   今日汇总的「拒绝 / 放过 / 他人处理」做成可点按钮，点后列出全天该类型明细
   （GET /api/apply/records，平台翻页 + 决策日志分类，后端缓存 90 秒）。 */
var AP_KIND = '';          // '' | reject | leave | other
var AP_KIND_DATA = {};     // {kind: data}
var AP_COUNTS = null;      // 平台口径的今日 counts（点过任一分类后覆盖 state 的近似计数）

function applyShowKind(kind) {
  AP_KIND = (AP_KIND === kind) ? '' : kind;
  if (APPLY.data && $('apBody')) paintApplyModal(APPLY.data);
  if (!AP_KIND) return;
  var k = AP_KIND;
  var box = $('apKindBox');
  if (box) box.innerHTML = '<div class="ap-sync">同步中…</div>' + modalSkel(6);
  applyApi('/records?kind=' + k + '&limit=300').then(function (r) {
    if (!r || !r.ok) {
      if (box) box.innerHTML = '<div class="ap-empty">加载失败：' + esc((r && (r.error || r.err)) || '未知') + '</div>';
      return;
    }
    AP_KIND_DATA[k] = r;
    if (r.counts) AP_COUNTS = r.counts;
    if (AP_KIND === k && APPLY.data && $('apBody')) paintApplyModal(APPLY.data);
  }).catch(function () {
    if (box) box.innerHTML = '<div class="ap-empty">加载失败</div>';
  });
}

function applyKindHtml(j) {
  if (!AP_KIND) return '';
  var tag = { reject: '拒绝', leave: '放过', other: '他人处理' }[AP_KIND] || AP_KIND;
  var data = AP_KIND_DATA[AP_KIND];
  var head = '<div class="ap-sec">今日' + tag + '明细<em style="font-weight:400;color:#94a3b8">' +
    (data ? ('（共 ' + (data.count || 0) + ' 条 · 显示 ' + ((data.rows || []).length) +
             ((data.count || 0) > (data.rows || []).length ? ' 条' : '') + ' · 再点按钮收起）')
          : '（同步中…）') + '</em></div>';
  if (!data) return head + '<div class="ap-sync">同步中…</div>' + modalSkel(6);
  var rows = data.rows || [];
  if (!rows.length) return head + '<div class="ap-empty">该类型今天暂无记录</div>';
  return head + rows.map(function (x) {
    var tagTxt, cls;
    if (AP_KIND === 'reject') { tagTxt = '已拒绝'; cls = 'ap-no'; }
    else if (AP_KIND === 'leave') { tagTxt = '放过'; cls = 'ap-skip'; }
    else { tagTxt = (x.auditor === '系统' ? '系统放行' : ((x.auditor || '他人') + ' 处理')); cls = 'ap-other'; }
    var facts = [String(x.applyTime || '').slice(5, 16), x.applyReason || '',
                 (x.bo != null ? ('背单 ' + x.bo) : '')].filter(Boolean);
    return '<div class="ap-item"><div class="ap-i1"><b>' + esc(x.knight || '—') + '</b>' +
      '<em>' + esc(x.type || '') + '</em><span class="' + cls + '">' + esc(tagTxt) + '</span></div>' +
      '<div class="ap-i2"><b class="ap-facts">' + esc(facts.join(' · ')) + '</b>' +
      (x.reason ? ' ｜ ' + esc(x.reason) : '') + '</div></div>';
  }).join('');
}

function apTypeChip(kind, label, n) {
  return '<button class="ap-type' + (AP_KIND === kind ? ' on' : '') +
    '" onclick="applyShowKind(\'' + kind + '\')">' + label + ' ' + (n || 0) + '</button>';
}

function applyBodyHtml(j) {
  var enabled = !!(j.cfg && j.cfg.enabled);
  var td = j.today || {};
  var sum = '通过 ' + (td.approve || 0) + (td.fail ? ' · 失败 ' + td.fail : '');
  var cnt = AP_COUNTS || { reject: td.reject, leave: td.leave, other: td.other };
  var chips = apTypeChip('reject', '拒绝', cnt.reject) + apTypeChip('leave', '放过', cnt.leave) +
              apTypeChip('other', '他人处理', cnt.other);
  return (!enabled ? '<div class="ap-err" style="background:#fffbeb;color:#b45309">' +
      '⚠ 自动审批未开启 —— 下面的只是现状，不会真的执行</div>' : '') +
    (j.err ? '<div class="ap-err">取数告警：' + esc(j.err) + '</div>' : '') +
    '<div class="ap-sec">待审批 ' + (j.pending || 0) + ' 单<em style="font-weight:400;color:#94a3b8">（仅前 60 条）</em></div>' +
    (applyPlanHtml(j) || '<div class="ap-empty">暂无待审批</div>') +
    '<div class="ap-sec">今日 <span class="ap-types">' + chips + '</span>' +
      '<em style="font-weight:400;color:#94a3b8"> · ' + esc(sum) + '</em></div>' +
    '<div id="apKindBox">' + applyKindHtml(j) + '</div>' +
    '<div class="ap-sec">最近处理</div>' + applyRecentHtml(j);
}

function paintApplyModal(j) {
  var old = $('apBody');
  if (!old) return;
  var sc = old.scrollTop;
  old.innerHTML = applyToolbarHtml(j) + applyBodyHtml(j);   // 工具栏在 apBody 内，一起重画
  old.scrollTop = sc;
  var hd = $('apSub');
  if (hd) hd.textContent = '待审批 ' + (j.pending || 0) + ' 单 · 当前时段 ' + (j.period || '—');
  AP_CD.start();
}

/* ★★ 2026-12-14（用户「点进小休申请模块立刻点设置，过两秒又弹回小休申请页面，
   要再点一次设置」）：
   原因 —— openApply() 的详情请求（?preview=1 要打平台，1~2 秒）回来时，
   弹窗已经被设置页替换掉了，它发现 `#apBody` 不存在，就【重新弹一次详情弹窗】。
   现在用一个模式标记：只有当前确实停在「明细」页才允许重画/重开，
   打开设置时立刻把标记改成 cfg 并停掉 10 秒定时刷新。 */
var AP_MODE = '';          // '' | 'detail' | 'cfg'

function openApply() {
  AP_MODE = 'detail';
  // ① 秒开：有缓存立刻画
  if (APPLY.data && (APPLY.data.plan || APPLY.data.recent)) {
    applyModal({
      head: '<b>小休审批明细</b><em id="apSub">待审批 ' +
        (APPLY.data.pending || 0) + ' 单 · 当前时段 ' + esc(APPLY.data.period || '—') + '</em>',
      body: applyToolbarHtml(APPLY.data) + applyBodyHtml(APPLY.data)
    });
    var b0 = document.querySelector('#apModal .ap-body');
    if (b0) b0.id = 'apBody';
    AP_CD.start();
  }
  else {
    // ★ 2026-12-13：没有缓存也先弹壳，别让用户觉得没反应
    applyModal({
      head: '<b>小休审批明细</b><em id="apSub">同步中…</em>',
      body: '<div id="apBody"><div class="ap-sync">同步中…</div>' + modalSkel(8) + '</div>'
    });
  }
  // ② 拉最新
  applyApi('?preview=1').then(function (j) {
    APPLY.data = j;
    renderApplyCard();
    pwaSyncWidget();
    if (AP_MODE !== 'detail') return;     // 用户已经切到设置 / 关掉了
    if (!$('apBody')) {
      applyModal({
        head: '<b>小休审批明细</b><em id="apSub"></em>',
        body: '<div id="apBody"></div>'
      });
    }
    paintApplyModal(j);
    // ③ 开着就每 10 秒自己刷
    if (!AP_REFRESH.timer) {
      AP_REFRESH.timer = setInterval(function () {
        if (!$('apModal')) { AP_REFRESH.stop(); return; }
        if (AP_MODE !== 'detail') return;       // 停在设置页不刷明细
        applyApi('?preview=1').then(function (k) {
          APPLY.data = k;
          renderApplyCard();
          if (AP_MODE !== 'detail') return;
          paintApplyModal(k);
        });
      }, 10000);
    }
  });
}

AP_REFRESH = {
  timer: null,
  stop: function () {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  }
};

/* ---------- 设置弹窗 ---------- */
function applyCfgCacheKey() {
  return 'fs_applycfg_' + (ACCT || 'default');
}

function applyCfgCached() {
  // ★ 2026-12-14（用户「点击完还是会卡顿下才出来，你可以先让页面出来，
  //   就算后端数据没传过来，先显示同步中」）：
  //   上次拿到的配置存本地，再打开时**立刻**用缓存画出来，
  //   接口回来再以服务端为准校准一次 —— 视觉上就是秒开。
  try {
    var raw = localStorage.getItem(applyCfgCacheKey());
    if (!raw) return null;
    var o = JSON.parse(raw);
    if (!o || !o.j || (Date.now() - (o.at || 0)) > 7 * 24 * 3600 * 1000) return null;
    return o.j;
  } catch (e) { return null; }
}

function applyCfgCacheSave(j) {
  try {
    localStorage.setItem(applyCfgCacheKey(),
      JSON.stringify({ at: Date.now(), j: j }));
  } catch (e) { /* 配额满了就算了 */ }
}

/* ═══════════ 临时管控（2027-01-01，用户要求）═══════════
   点 5/10/15/20 分钟 → 立即生成 T0~T0+n 的时段，期间【冻结】其他自定义时段，
   到点自动恢复原来的时段（后端 tempCtrl 只管有效期，原 customPeriods 不动）。 */
function applyTempCtrlActive(cfg) {
  var t = cfg && cfg.tempCtrl;
  if (!t || typeof t !== 'object') return null;
  if (Number(t.until || 0) * 1000 <= Date.now()) return null;
  return t;
}

function applyTempCtrlHtml(cfg) {
  var t = applyTempCtrlActive(cfg);
  var head = '<div class="ap-sec">临时管控<em style="font-weight:400;color:#94a3b8">' +
    '立即生效 · 冻结其他时段 · 到点自动恢复</em></div>';
  if (t) {
    return head + '<div class="ap-temp-on" id="apTempOn">⏳ 管控中 ' + esc(t.start) + '–' + esc(t.end) +
      ' · <span id="apTempLeft" data-until="' + Number(t.until || 0) + '">剩余 ' +
      Math.max(1, Math.ceil((Number(t.until || 0) * 1000 - Date.now()) / 60000)) + ' 分钟</span>' +
      ' · 其他时段已冻结' +
      '<button class="ap-btn ghost" onclick="applyTempCtrlClear()">立即结束</button></div>';
  }
  var b = '';
  [5, 10, 15, 20].forEach(function (m) {
    b += '<button class="ap-btn ap-temp-b" onclick="applyTempCtrl(' + m + ')">' + m + ' 分钟</button>';
  });
  return head + '<div class="ap-temp-row">' + b + '</div>';
}

function applyTempCtrl(mins) {
  applyApi('/tempctrl', { minutes: mins, _acct: ACCT }).then(function (r) {
    if (!r || r.ok === false) {
      toast((r && (r.err || r.error)) || '开启临时管控失败');
      return;
    }
    toast(r.msg || ('临时管控 ' + mins + ' 分钟'));
    applyApi('?cfgonly=1').then(function (j) {
      if (j && j.ok !== false) { applyCfgCacheSave(j); applyCfgPaint(j); }
    });
    if (typeof loadApply === 'function') { try { loadApply(1); } catch (e) {} }
  }).catch(function () { toast('开启临时管控失败'); });
}

function applyTempCtrlClear() {
  applyApi('/tempctrl/clear', { _acct: ACCT }).then(function (r) {
    if (!r || r.ok === false) { toast((r && (r.err || r.error)) || '结束失败'); return; }
    toast('已结束临时管控，恢复原时段');
    applyApi('?cfgonly=1').then(function (j) {
      if (j && j.ok !== false) { applyCfgCacheSave(j); applyCfgPaint(j); }
    });
    if (typeof loadApply === 'function') { try { loadApply(1); } catch (e) {} }
  }).catch(function () { toast('结束失败'); });
}

/* 倒计时刷新（弹窗开着时每 15 秒更新「剩余 N 分钟」） */
function applyTempTick() {
  var el = $('apTempLeft');
  if (!el) return;
  var until = Number(el.getAttribute('data-until') || 0) * 1000;
  var left = Math.ceil((until - Date.now()) / 60000);
  if (left <= 0) { applyTempCtrlClear(); return; }
  el.textContent = '剩余 ' + left + ' 分钟';
}
if (typeof window !== 'undefined' && !window.__apTempTimer) {
  window.__apTempTimer = setInterval(applyTempTick, 15000);
}

function applyCfgPaint(j) {
  var host = $('apCfgBody');
  if (!host) return;              // 用户已经关掉了
  var cfg = (j && j.cfg) || {};
  APPLY_TEAMS = (j && j.teams) || [];
    var bo = cfg.backorder || {};
    // ★ 2026-12-18（用户「时段结束时间+10 要能自定义，默认 10；时段结束时间判断加个开关，
    //   默认开启、可点击关闭」）：骑手末单预估规则的两项配置
    var ea = cfg.etaApprove || {};
    var opts = function (val, list) {
      return (list || [['approve', '通过'], ['reject', '拒绝'], ['', '不处理']]).map(function (x) {
        return '<option value="' + x[0] + '"' + (String(val || '') === x[0] ? ' selected' : '') + '>' + x[1] + '</option>';
      }).join('');
    };
    var wins = (cfg.windows || []).map(function (w) {
      return '<div class="ap-win"><input type="time" class="ap-ws" value="' + esc(w.start) + '">' +
        '<span>—</span><input type="time" class="ap-we" value="' + esc(w.end) + '">' +
        '<button class="ap-del" onclick="this.parentNode.remove()">删</button></div>';
    }).join('');
    // ★ 2027-01-01（用户「这个自定义时段你好歹排个序」）：按开始时间升序显示
    var _cpsSorted = (cfg.customPeriods || []).slice().sort(function (a, b) {
      return String(a.start || '').localeCompare(String(b.start || ''));
    });
    var cps = _cpsSorted.map(function (w) {
      return '<div class="ap-win">' +
        '<input type="time" class="ap-cps" value="' + esc(w.start) + '">' +
        '<span>—</span><input type="time" class="ap-cpe" value="' + esc(w.end) + '">' +
        '<select class="ap-cpa" style="max-width:90px">' + opts(w.action) + '</select>' +
        '<button class="ap-del" onclick="this.parentNode.remove()">删</button></div>';
    }).join('');
    var host = $('apCfgBody');
    if (!host) return;              // 用户已经关掉了
    host.innerHTML =
        applyTempCtrlHtml(cfg) +
        '<div class="ap-sec">管控站点<em style="font-weight:400;color:#94a3b8">不选 = 全部站点</em></div>' +
        '<div id="apSites" class="ap-sites">' + applySitesHtml(cfg.sites) + '</div>' +
        '<div style="margin:2px 0 4px"><button class="ap-btn ghost" onclick="applySitesPick(true)">全选</button>' +
        '<button class="ap-btn ghost" onclick="applySitesPick(false)">清空</button></div>' +

        '<div class="ap-sec">运行</div>' +
        '<div class="ap-pr"><span>申请后延迟(秒)<em>默认 270</em></span>' +
        '<input id="apDelay" type="number" value="' + (cfg.delaySeconds || 270) + '" style="width:80px"></div>' +
        '<div class="ap-pr"><span>轮询(秒)<em>默认 20</em></span>' +
        '<input id="apPoll" type="number" value="' + (cfg.pollSeconds || 20) + '" style="width:80px"></div>' +
        '<div class="ap-pr"><span>是否开始自动拒绝<em>关掉后只放行、不拦人</em></span>' +
        '<select id="apAllowRej">' + opts(cfg.allowReject === false ? '' : 'approve',
          [['approve', '开启'], ['', '只通过不拒绝']]) + '</select></div>' +

        '<div class="ap-sec">背单联动（最高优先级）</div>' +
        '<div class="ap-pr"><span>启用</span><select id="apBoOn">' + opts(bo.enabled ? 'approve' : '',
          [['approve', '启用'], ['', '关闭']]) + '</select></div>' +
        '<div class="ap-pr"><span>背单数大于</span>' +
        '<input id="apBoTh" type="number" value="' + (bo.threshold || 8) + '" style="width:70px">' +
        '<em style="color:#94a3b8;font-size:11.5px">→ 强制通过</em></div>' +

        '<div class="ap-sec">骑手末单预估<em style="font-weight:400;color:#94a3b8">在途末单预计送达 ≥ 时段结束 + N 分 → 默认通过</em></div>' +
        '<div class="ap-pr"><span>时段结束判断<em>关掉后不再按末单时间放过</em></span>' +
        '<select id="apEtaOn">' + opts(ea.enabled === false ? '' : 'approve',
          [['approve', '开启'], ['', '关闭']]) + '</select></div>' +
        '<div class="ap-pr"><span>时段结束 +（分钟）<em>默认 10</em></span>' +
        '<input id="apEtaAfter" type="number" min="0" max="180" value="' +
        (ea.afterMin != null ? Number(ea.afterMin) : 10) + '" style="width:80px"></div>' +

        '<div class="ap-sec">自定义时段<em style="font-weight:400;color:#94a3b8">时段外不干预，交给平台超时自动处理</em></div>' +
        '<div id="apCps">' + cps + '</div>' +
        '<button class="ap-btn ghost" onclick="applyAddCp()">+ 加时段</button>' +
        '<div class="ap-pr" style="margin-top:10px"><span>都不命中时</span>' +
        '<select id="apDef">' + opts(cfg.defaultAction) + '</select></div>' +
        '<div class="ap-pr"><span>拒绝理由</span>' +
        '<input id="apReason" type="text" value="' + esc(cfg.rejectReason || '') + '"></div>' +
        '<div class="ap-actions"><button class="ap-btn" onclick="applySaveCfg()">保存</button>' +
        '<button class="ap-btn ghost" onclick="closeApplyModal()">取消</button></div>';
}

function openApplyCfg() {
  // ★★ 2026-12-13 22:55（用户「点击设置反应很慢」）：
  //   原来调 applyApi('')，后端会顺带打一次平台的「待审批列表」来数条数，
  //   跨境往返 0.8~2 秒（平台慢时更久），而设置弹窗根本不需要这个数。
  //   改成 cfgonly=1：后端直接返回配置，零平台请求。
  // ★★ 2026-12-14（用户「点击完还是会卡顿下才出来…可以先显示同步中」）：
  //   先弹窗；有本地缓存就**立刻**把上次的配置画出来（右上角写「同步中…」），
  //   接口回来再覆盖一次。没有缓存就骨架 + 「同步中…」，绝不让点击像没反应。
  AP_MODE = 'cfg';
  if (AP_REFRESH) AP_REFRESH.stop();
  var cached = applyCfgCached();
  applyModal({
    head: '<b>小休审批设置</b><em id="apCfgSync">' + (cached ? '同步中…' : '加载中…') + '</em>',
    body: '<div id="apCfgBody">' + (cached ? '' : '<div class="ap-sync">同步中…</div>' + modalSkel(6)) + '</div>'
  });
  if (cached) {
    APPLY_TEAMS = (cached.teams) || APPLY_TEAMS || [];
    applyCfgPaint(cached);
  }
  applyApi('?cfgonly=1').then(function (j) {
    if (!j || j.ok === false) throw new Error((j && j.error) || '接口返回异常');
    applyCfgCacheSave(j);
    var em = $('apCfgSync');
    if (em) em.textContent = '改完点保存即生效';
    applyCfgPaint(j);
  }).catch(function () {
    var host = $('apCfgBody');
    var em = $('apCfgSync');
    if (em) em.textContent = '同步失败';
    if (host && !cached) host.innerHTML = '<div class="hint">配置读取失败，请重试</div>';
  });
}

var APPLY_TEAMS = [];

function shortTeamName(n) {
  n = String(n || '');
  n = n.replace(/-UB$|-SELF$|-MB$/, '');
  n = n.replace(/^(福州|厦门|泉州|莆田|宁德|南平|三明|龙岩|漳州)/, '');
  var i = n.search(/[市区县]/);
  if (i > 0) n = n.slice(i + 1);
  return n.replace(/站$/, '') || n;
}

function applySitesHtml(sel) {
  var on = {};
  (sel || []).forEach(function (t) { on[Number(t)] = 1; });
  var none = !(sel || []).length;
  if (!APPLY_TEAMS.length) {
    return '<div style="color:#94a3b8;font-size:12px;padding:4px 0">站点列表读取中，稍后重开设置即可勾选</div>';
  }
  return APPLY_TEAMS.map(function (t) {
    var ck = none || on[Number(t.id)];
    return '<label class="ap-site"><input type="checkbox" value="' + t.id + '"' +
      (ck ? ' checked' : '') + '><span>' + esc(shortTeamName(t.name)) + '</span></label>';
  }).join('');
}

function applySitesPick(all) {
  document.querySelectorAll('#apSites input[type=checkbox]').forEach(function (b) {
    b.checked = !!all;
  });
}

function applyAddCp() {
  var host = $('apCps');
  if (!host) return;
  var d = document.createElement('div');
  d.className = 'ap-win';
  d.innerHTML = '<input type="time" class="ap-cps" value="17:30"><span>—</span>' +
    '<input type="time" class="ap-cpe" value="20:00">' +
    '<select class="ap-cpa" style="max-width:90px">' +
    '<option value="reject">拒绝</option><option value="approve">通过</option>' +
    '<option value="">不处理</option></select>' +
    '<button class="ap-del" onclick="this.parentNode.remove()">删</button>';
  host.appendChild(d);
}

function applyAddWin() {
  var host = $('apWins');
  if (!host) return;
  var d = document.createElement('div');
  d.className = 'ap-win';
  d.innerHTML = '<input type="time" class="ap-ws" value="09:00"><span>—</span>' +
    '<input type="time" class="ap-we" value="23:00">' +
    '<button class="ap-del" onclick="this.parentNode.parentNode.removeChild(this.parentNode)">删</button>';
  host.appendChild(d);
}

function applySaveCfg() {
  var cps = [];
  document.querySelectorAll('#apCps .ap-win').forEach(function (w) {
    var s0 = w.querySelector('.ap-cps').value, e0 = w.querySelector('.ap-cpe').value;
    var a0 = w.querySelector('.ap-cpa').value;
    if (s0 && e0) cps.push({ start: s0, end: e0, action: a0 });
  });
  // ★ 2026-12-09：保存前先查重叠（后端也会查，这里提前给出人话提示）
  var toMin = function (t) { var a = String(t).split(':'); return Number(a[0]) * 60 + Number(a[1]); };
  for (var i = 0; i < cps.length; i++) {
    for (var j = i + 1; j < cps.length; j++) {
      var a1 = toMin(cps[i].start), b1 = toMin(cps[i].end);
      var a2 = toMin(cps[j].start), b2 = toMin(cps[j].end);
      var ov = (a1 < b2 && a2 < b1) || (a1 > b1 && (a1 < b2 || b1 > a2)) ||
               (a2 > b2 && (a2 < b1 || b2 > a1));
      if (ov) { toast('时段重叠：' + cps[i].start + '-' + cps[i].end +
        ' 与 ' + cps[j].start + '-' + cps[j].end); return; }
    }
  }
  // ★ 2027-01-01：保存前按开始时间排序（后端也会排）
  cps.sort(function (a, b) { return String(a.start).localeCompare(String(b.start)); });
  var sites = [];
  document.querySelectorAll('#apSites input[type=checkbox]').forEach(function (b) {
    if (b.checked) sites.push(Number(b.value));
  });
  var cfg = {
    sites: sites.length ? sites : null,
    customPeriods: cps,
    delaySeconds: Number(document.getElementById('apDelay').value || 270),
    pollSeconds: Number(document.getElementById('apPoll').value || 20),
    allowReject: document.getElementById('apAllowRej').value === 'approve',
    backorder: {
      enabled: document.getElementById('apBoOn').value === 'approve',
      operator: 'gt',
      threshold: Number(document.getElementById('apBoTh').value || 8)
    },
    etaApprove: {
      enabled: document.getElementById('apEtaOn').value === 'approve',
      afterMin: (function () {
        var v = document.getElementById('apEtaAfter').value;
        var n = Number(v === '' ? 10 : v);
        if (!isFinite(n) || n < 0) n = 10;
        return Math.floor(n);
      })()
    },
    defaultAction: document.getElementById('apDef').value,
    rejectReason: document.getElementById('apReason').value
  };
  applyApi('/config', { cfg: cfg, _acct: ACCT }).then(function (r) {
    if (r && r.ok) { toast('设置已保存'); closeApplyModal(); loadApply(1); }
    else toast('保存失败');
  });
}

/* ═══════════ 首页主视觉：今日达成（2026-12-10）
   依据 docs/驾驶舱参考.md（帆软方法论）：
     · 单个主视觉占视觉重心，其余指标降为次要
     · 每个指标都有【目标值】，用红黄绿灯代替「比昨天好还是差」
     · 时间趋势用折线（今日 / 昨日 / 近 7 日均值三条累计曲线）
   ⚠ 纪律：本区只做渲染，取数全在 loadIntraday()；渲染函数里不许出现 api( */
var DASH = { data: null, loading: false, lastMs: 0, metric: 'orders' };

/* 目标值：存本地（每个看板用户自己的经营目标，不该污染别人的库） */
var LS_TGT = 'fs_dash_tgt';
var TGT_DEF = { t8: 96.5, likt: 99.5, dissat: 1.0, eff: 35, orders: 0 };

function dashTgt() {
  var o = {};
  for (var k in TGT_DEF) o[k] = TGT_DEF[k];
  try {
    var s = localStorage.getItem(LS_TGT);
    if (s) {
      var j = JSON.parse(s);
      for (var kk in j) {
        if (j[kk] != null && !isNaN(Number(j[kk]))) o[kk] = Number(j[kk]);
      }
    }
  } catch (e) { /* 坏数据就用默认 */ }
  return o;
}

function dashTgtSave(o) {
  try { localStorage.setItem(LS_TGT, JSON.stringify(o)); } catch (e) { /* 无所谓 */ }
}

/* 灯：达标绿 / 差一点黄 / 不达标红。higher=目标越高越好 */
function dashLight(cur, tgt, higher, tol) {
  if (cur == null || !isFinite(cur) || !tgt) return ['idle', '—'];
  var ok = higher ? cur >= tgt : cur <= tgt;
  if (ok) return ['ok', '达标'];
  var d = higher ? (tgt - cur) : (cur - tgt);
  var near = d <= (tol == null ? (higher ? 1 : 0.5) : tol);
  return [near ? 'warn' : 'bad', near ? '差一点' : '未达标'];
}

function loadIntraday(force) {
  if (DASH.loading) return;
  DASH.loading = true;
  /* 先用上次的分时趋势秒开（缓存超过 30 分钟就不用，避免看到过期曲线） */
  if (!DASH.data) {
    var _ci = swrGet('intraday');
    if (_ci && (Date.now() - _ci.at) < 1800000 && _ci.d && _ci.d.ok) {
      DASH.data = _ci.d;
      renderDashMain();
    }
  }
  var t0 = Date.now();
  api('/api/intraday?acct=' + q(ACCT) + (force ? '&force=1' : '')).then(function (j) {
    DASH.loading = false;
    if (!j || !j.ok) return;
    DASH.data = j;
    swrSet('intraday', j);
    DASH.lastMs = Date.now() - t0;
    NEWDELTA = {};
    renderDashMain();
  }).catch(function () { DASH.loading = false; });
}

/* 曲线可切换指标：单量 / 准时率 / 妥投率 / 不满率 / 人效
   ★ 2026-12-14（用户「我点击准时的时候，上面的图表显示成准时率，也要对比昨天」）：
     数据来自 /api/intraday 的 series（考核口径，和下面 KPI 数字同源）：
       准时率 = (准时单 - 虚假报备 - 虚假改逃 - 提前点×2) / (完单 + 高笔T8非准时)
       妥投率 = 完单 / (完单 + 物流责取消 + 虚假报备/改派/改逃 + 提前点×2)
       不满率 = (差评×5 + 投诉×5 + 索赔) / 考核单总数
     人效 = 累计完单 ÷ 在册骑手（骑手数没有分时，用当日值平摊）。 */
var DASH_M = {
  orders: { n: '单量',   unit: '单',    dp: 0 },
  t8:     { n: '准时率', unit: '%',     dp: 1, rate: 1 },
  likt:   { n: '妥投率', unit: '%',     dp: 2, rate: 1 },
  dissat: { n: '不满率', unit: '%',     dp: 2, rate: 1, lower: 1 },
  eff:    { n: '人效',   unit: '单/人', dp: 1 },
  /* ★ 2026-12-18（用户「单均复合时长不是也可以做趋势图么」） */
  dur:    { n: '单均复合', unit: '秒',   dp: 1, sec: 1 }
};

/* 累计完单 ÷ 骑手数 → 人效曲线（骑手数没有分时，用当日值平摊） */
function dashDiv(arr, r) {
  return (arr || []).map(function (v) { return (r && v != null) ? v / r : null; });
}

/* 取某个指标的【今日 / 昨日同期 / 近7日均】三条数组（已换算成展示单位） */
function dashSeries(d, m, t, y) {
  d = d || {};
  m = m || 'orders';
  var out = { today: [], yday: [], avg7: [] };
  if (m === 'orders') {
    out = { today: d.today || [], yday: d.ydayCum || [], avg7: d.avg7 || [] };
    return out;
  }
  if (m === 'eff') {
    var rt = (t && t.riders) || 0;
    var ry = (y && y.riders) || rt;
    return { today: dashDiv(d.today, rt), yday: dashDiv(d.ydayCum, ry || rt),
             avg7: dashDiv(d.avg7, rt) };
  }
  var s = (d.series || {})[m] || {};
  ['today', 'yday', 'avg7'].forEach(function (k) {
    /* 接口给的是 0~1 的小数，图上按百分数画；dur 本身就是秒，不缩放 */
    out[k] = (s[k] || []).map(function (v) { return v == null ? null : (m === 'dur' ? v : v * 100); });
  });
  return out;
}

function dashFmt(m, v) {
  var M = DASH_M[m] || DASH_M.orders;
  if (v == null || !isFinite(v)) return '—';
  if (m === 'orders') return num(v);
  if (m === 'dur') return v.toFixed(M.dp) + ' 秒';
  return v.toFixed(M.dp) + (M.rate ? '%' : '');
}

/* 三条累计曲线。指标由 DASH.metric 决定。 */
function dashCurve(d, m, t, y) {
  if (!d || !d.today) return '';
  m = m || 'orders';
  var M = DASH_M[m] || DASH_M.orders;
  var S = dashSeries(d, m, t, y);
  var W = 400, H = 112, PL = 6, PR = 10, PT = 10, PB = 20;
  var closed = Math.max(1, Math.min(24, d.closed || 24));
  var vals = [];
  ['today', 'yday', 'avg7'].forEach(function (k) {
    for (var i = 0; i < closed; i++) {
      if (S[k] && S[k][i] != null) vals.push(S[k][i]);
    }
  });
  if (!vals.length) return '';
  var vmax = Math.max.apply(null, vals);
  var vmin = Math.min.apply(null, vals);
  var lo = 0, hi = vmax * 1.12;
  if (M.rate || m === 'eff' || m === 'dur') {
    /* 比率类曲线离 0 很远，从 0 起画会变成一条直线 —— 按实测区间放大 */
    var pad = (vmax - vmin) * 0.18 || Math.max(0.05, vmax * 0.02);
    lo = Math.max(0, vmin - pad);
    hi = vmax + pad;
    if (hi - lo < 1e-6) { lo = vmin * 0.9; hi = vmax * 1.1 || 1; }
  }
  function px(i) { return PL + (W - PL - PR) * (i / 23); }
  function py(v) { return PT + (H - PT - PB) * (1 - (v - lo) / (hi - lo)); }
  function line(k, cls, dash) {
    var pts = [];
    for (var i = 0; i < closed; i++) {
      var v = (S[k] && S[k][i]);
      if (v == null) continue;
      pts.push(px(i).toFixed(1) + ',' + py(v).toFixed(1));
    }
    if (pts.length < 2) return '';
    return '<polyline class="' + cls + '" points="' + pts.join(' ') + '"' +
      (dash ? ' stroke-dasharray="4 3"' : '') + '/>';
  }
  var iNow = closed - 1;
  while (iNow > 0 && (S.today[iNow] == null)) iNow--;
  var vNow = S.today[iNow];
  var yNow = S.yday[iNow];
  var aNow = S.avg7[iNow];
  var ticks = '';
  [0, 6, 12, 18].forEach(function (h) {
    if (h > closed - 1) return;
    var x = px(h);
    ticks += '<line class="dash-grid" x1="' + x + '" y1="' + PT + '" x2="' + x +
      '" y2="' + (H - PB) + '"/>' +
      '<text class="dash-tick" x="' + x + '" y="' + (H - 6) + '" text-anchor="middle">' +
      h + '时</text>';
  });
  /* 与昨日的差：单量是「单」，比率是 pp（百分点） */
  var gap = (vNow != null && yNow != null) ? (vNow - yNow) : null;
  var gapT = '';
  if (gap != null) {
    var better = M.lower ? gap < 0 : gap > 0;
    var w0 = Math.abs(gap);
    var gw = (m === 'orders') ? (num(w0) + ' 单')
      : (m === 'dur' ? (w0.toFixed(1) + ' 秒')
      : (w0.toFixed(M.dp) + (M.rate ? 'pp' : M.unit)));
    var gword = (m === 'dur')
      ? (gap <= 0 ? '↓ 快于昨日 ' : '↑ 慢于昨日 ')
      : (M.lower ? (gap <= 0 ? '↓ 低于昨日 ' : '↑ 高于昨日 ')
                 : (gap >= 0 ? '↑ 领先昨日 ' : '↓ 落后昨日 '));
    gapT = '<span class="dash-cmp ' + (better ? 'up' : 'down') + '">' + gword + gw + '</span>';
  }
  var reset = (m === 'orders') ? '' :
    '<span class="dash-reset" onclick="dashPick(\'orders\')">看单量 ↺</span>';
  return '<svg class="dash-svg" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none">' +
    ticks +
    line('avg7', 'dash-l-avg', true) +
    line('yday', 'dash-l-yday', true) +
    line('today', 'dash-l-today', false) +
    '<circle class="dash-dot" cx="' + px(iNow).toFixed(1) + '" cy="' + py(vNow).toFixed(1) + '" r="3.2"/>' +
    '</svg>' +
    '<div class="dash-legend">' +
    '<span><i class="lg lg-today"></i>今日 ' + dashFmt(m, vNow) + '</span>' +
    '<span><i class="lg lg-yday"></i>昨日同期 ' + dashFmt(m, yNow) + '</span>' +
    '<span><i class="lg lg-avg"></i>' + (d.avgDays || 7) + '日均 ' + dashFmt(m, aNow) + '</span>' +
    gapT + reset +
    '</div>';
}

/* 点 KPI 小格切换曲线；再点一次回到单量 */
function dashPick(m) {
  if (!DASH_M[m]) return;
  DASH.metric = (DASH.metric === m) ? 'orders' : m;
  renderDashMain();
}

/* ═══ 首页 · 结果指标卡片（2026-12-18 风格改版）
   参考「指标监控」页面：分组标题（色条 + 数量）+ 一格一指标的干净卡片，
   每张卡 = 状态胶囊 + 指标名 + 大数值(带单位) + 目标/昨日小注 + 迷你曲线。
   点任一卡片 → 下方趋势曲线切换为该指标（dashPick）。 */
function mtrSpark(m, t, y) {
  var d = DASH.data;
  if (!d || !d.today) return '';
  var S = dashSeries(d, m, t, y);
  var closed = Math.max(2, Math.min(24, d.closed || 24));
  var arr = [];
  for (var i = 0; i < closed; i++) arr.push(S.today[i] == null ? null : S.today[i]);
  var vals = arr.filter(function (v) { return v != null; });
  if (vals.length < 2) return '';
  var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
  if (hi - lo < 1e-9) { hi = lo + 1; lo = lo - 1; }
  var W = 100, H = 22, P = 2, pts = [];
  for (var j = 0; j < arr.length; j++) {
    if (arr[j] == null) continue;
    var x = P + (W - 2 * P) * (j / Math.max(1, closed - 1));
    var yy = P + (H - 2 * P) * (1 - (arr[j] - lo) / (hi - lo));
    pts.push(x.toFixed(1) + ',' + yy.toFixed(1));
  }
  if (pts.length < 2) return '';
  return '<svg class="mtr-spark" viewBox="0 0 ' + W + ' ' + H +
    '" preserveAspectRatio="none"><polyline points="' + pts.join(' ') + '"/></svg>';
}

/* 昨日同期值（取 intraday 的 yday 曲线最后一个有值的点） */
function mtrYday(m, t, y) {
  var d = DASH.data;
  if (!d || !d.today) return null;
  var S = dashSeries(d, m, t, y);
  var arr = S.yday || [];
  var i = Math.max(0, Math.min(24, d.closed || 24) - 1);
  for (; i >= 0; i--) if (arr[i] != null) return arr[i];
  return null;
}

function mtrPc(v) { return (v == null || !isFinite(v)) ? null : v * 100; }

function mtrRateCard(m, name, cur, tgtv, higher, tol, t, y, dp, extra) {
  dp = dp || 1;
  var L = dashLight(cur, tgtv, higher, tol);
  var cls = L[0] === 'ok' ? 'ok' : (L[0] === 'warn' ? 'warn' : (L[0] === 'bad' ? 'bad' : 'idle'));
  var pl = L[0] === 'ok' ? '达标' : (L[0] === 'warn' ? '关注' : (L[0] === 'bad' ? '超限' : '待数据'));
  var yd = mtrYday(m, t, y);
  var isEff = (m === 'eff');
  return {
    m: m, name: name, cls: cls, pill: pl,
    val: cur == null ? '—' : Number(cur).toFixed(dp),
    unit: isEff ? '单/人' : '%',
    sub: '目标 ' + (higher ? '≥' : '≤') + ' ' + tgtv + (isEff ? '' : '%') +
      (extra ? ' · ' + extra : '') +
      (yd == null ? '' : ' · 昨日 ' + (isEff ? Number(yd).toFixed(dp) : yd.toFixed(dp) + '%')),
    spark: mtrSpark(m, t, y)
  };
}


/* ★ 2026-12-25（用户「把商圈片明细也直接在这个卡片中显示」）：
   每个指标挑出最差/最低/最高的站点，直接写在卡片副标题下面，一眼看出谁拖后腿。 */
function dashSiteList(list, key, low, n) {
  // 按「差 → 好」排，取前 n 个（任何有单的站点都参与，凌晨只有几单也照样显示）
  var arr = [];
  for (var i = 0; i < list.length; i++) {
    var v = list[i][key];
    if (v == null || !isFinite(v)) continue;
    if ((list[i].orders || 0) <= 0) continue;
    arr.push({ name: shortArea(list[i].name || '').replace(/-UB$/, ''), v: v,
               orders: list[i].orders || 0, riders: list[i].riders || 0 });
  }
  arr.sort(function (x, y) { return low ? (x.v - y.v) : (y.v - x.v); });
  return arr.slice(0, n || 3);
}

function dashSiteWorst() {
  var list = (HOME.data && HOME.data.sites) || [];
  var o = {};
  if (!list.length) return o;
  /* ★ 站点级 t8/likt/dissat 是 0~1 的小数，展示要 ×100（2026-12-28 修：之前直接 toFixed 成了「1.0%」） */
  var P100 = { scale: 100 };
  o.t8 = dashSiteTxt('最差', dashSiteList(list, 't8', true), 1, '%', P100);
  o.likt = dashSiteTxt('最差', dashSiteList(list, 'likt', true), 2, '%', P100);
  var ds = dashSiteList(list, 'dissat', false);
  o.dissat = (ds.length && ds[0].v > 0) ? dashSiteTxt('最高', ds, 2, '%', P100) : '各站 0.00%';
  o.eff = dashSiteTxt('最低', dashSiteList(list, 'eff', true), 1, '单', {});
  o.dur = dashSiteTxt('最慢', dashSiteList(list, 'duration', false), 0, 's', {});
  o.orders = dashSiteTxt('最少', dashSiteList(list, 'orders', true), 0, '', { raw: true });
  return o;
}

function dashSiteTxt(prefix, arr, dp, suffix, opts) {
  if (!arr || !arr.length) return '';
  opts = opts || {};
  var scale = opts.scale == null ? 1 : opts.scale;
  return prefix + ' ' + arr.map(function (x) {
    var v = x.v * scale;
    return x.name + (opts.raw ? fmtNumShort(v) : v.toFixed(dp)) + suffix;
  }).join(' ');
}

function renderDashMain(j) {
  var host = $('dashMain');
  if (!host) return;
  var d = DASH.data, tgt = dashTgt();
  var t = (j && j.q_today) || HOME.data && HOME.data.q_today || {};
  var y = (j && j.q_yday) || HOME.data && HOME.data.q_yday || {};
  var now = (d && d.now) || {};
  var orders = now.today || (t.orders || 0);
  var base = tgt.orders ? tgt.orders : (now.avg7 || 0);
  var baseTag = tgt.orders ? '目标' : '近' + ((d && d.avgDays) || 7) + '日同时段';
  var progRaw = base ? orders * 100 / base : null;
  var gap = base ? (orders - base) : null;
  var eff = (t.orders && t.riders) ? t.orders / t.riders : null;

  var cards = [];
  /* ① 今日单量：达成度判定（≥100% 达标 / ≥90% 关注 / 否则超限） */
  var stB = 'idle', plB = '待数据';
  if (base) {
    if (gap >= 0) { stB = 'ok'; plB = '已达成'; }
    else if (progRaw >= 90) { stB = 'warn'; plB = '差一点'; }
    else { stB = 'bad'; plB = '落后'; }
  }
  cards.push({
    m: 'orders', name: '今日单量', cls: stB, pill: plB,
    val: fmtNumShort(orders), unit: '单',
    sub: baseTag + ' ' + fmtNumShort(base) +
      (gap == null ? '' : ' · ' + (gap >= 0 ? '超 ' : '差 ') + fmtNumShort(Math.abs(gap))),
    spark: mtrSpark('orders', t, y)
  });
  cards.push(mtrRateCard('t8', '准时率', mtrPc(t.t8), tgt.t8, true, 1, t, y, 1));
  /* ★ 2026-12-18（用户「妥投率跟不满意率需要小数点两位。并要有非妥投多少单，不满意多少单」） */
  cards.push(mtrRateCard('likt', '妥投率', mtrPc(t.likt), tgt.likt, true, 0.3, t, y, 2,
    t.liktMiss != null ? ('非妥投 ' + num(t.liktMiss) + ' 单') : ''));
  cards.push(mtrRateCard('dissat', '不满率', mtrPc(t.dissat), tgt.dissat, false, 0.5, t, y, 2,
    t.dissatCnt != null ? ('不满意 ' + num(t.dissatCnt) + ' 单') : ''));
  cards.push(mtrRateCard('eff', '人效', eff, tgt.eff, true, 2, t, y, 1));
  var durYd = mtrYday('dur', t, y);
  cards.push({
    m: 'dur', name: '单均复合时长', cls: 'idle', pill: '参考',
    val: t.duration != null ? Number(t.duration).toFixed(0) : '—', unit: '秒',
    sub: (durYd != null ? ('昨日同期 ' + durYd.toFixed(1) + ' 秒')
       : (y.duration != null ? ('昨日 ' + Number(y.duration).toFixed(0) + ' 秒') : '无昨日数据')),
    spark: mtrSpark('dur', t, y)
  });

  var worst = dashSiteWorst();
  cards.forEach(function (c) { c.site = (c.m && worst[c.m]) || ''; });

  var html = '';
  cards.forEach(function (c) {
    var pick = c.m ? ' onclick="dashPick(\'' + c.m + '\')" style="cursor:pointer"' : '';
    var chg = '';
    if (c.m && NEWDELTA && NEWDELTA[c.m] != null && NEWDELTA[c.m] !== 0) {
      var dv = NEWDELTA[c.m];
      chg = '<span class="mtr-chg">' + (dv > 0 ? '↑' : '↓') + mtrDeltaTxt(c.m, Math.abs(dv)) + '</span>';
    }
    html += '<div class="mtr-card ' + c.cls + '" data-m="' + (c.m || '') + '"' + pick + '>' +
      '<div class="mtr-top"><span class="mtr-name">' + c.name + '</span>' + chg +
        '<span class="mtr-pill">' + c.pill + '</span></div>' +
      '<div class="mtr-val">' + c.val + '<span class="mtr-unit">' + c.unit + '</span></div>' +
      '<div class="mtr-sub">' + esc(c.sub) + '</div>' +
      (c.site ? '<div class="mtr-site">' + esc(c.site) + '</div>' : '') +
      c.spark + '</div>';
  });

  var mNow = DASH_M[DASH.metric] ? DASH.metric : 'orders';
  host.innerHTML = '<section class="mtr-sec">' +
    '<div class="mtr-hd"><i class="bar res"></i><b>结果指标</b>' +
      '<span class="cnt">' + cards.length + '</span>' +
      '<span class="sp">' + esc((d && d.date) || (j && j.today) || '') +
        ' 截至 ' + hhmmNow() + '</span>' +
      '<span class="lnk" onclick="openDashTgt()">目标 ⚙</span></div>' +
    '<div class="mtr-grid">' + html + '</div>' +
    '<div class="mtr-trend">' +
      '<div class="mtr-trend-h"><b>今日趋势 · ' + DASH_M[mNow].n + '</b>' +
        '<span class="hint">点上面任一指标卡可切换</span></div>' +
      dashCurve(d, mNow, t, y) +
    '</div>' +
    '<div class="mtr-foot">单均复合 ' +
      (t.duration != null ? Number(t.duration).toFixed(0) + 's' : '—') +
      ' · 平台完单 ' + fmtNumShort(t.ordersPlat) +
      ' · 在册骑手 ' + fmtNumShort(t.riders) +
      (DASH.lastMs ? ' · ' + DASH.lastMs + 'ms' : '') + '</div>' +
    '</section>';
  mtrBindLongPress();
}

/* ═══ 2026-12-18（用户「有变标注下数据呀」）：
   后台同步完只亮蓝色「立即更新」按钮时，顺手悄悄拉一次最新数据，
   跟当前正在看的数值对比，把【变了多少】标在对应卡片上（↑128 / ↓0.3%）。
   点「立即更新」真正刷新后清除。 */
var NEWDELTA = {};

/* 按卡片口径取 6 个指标的当前值（与 renderDashMain 用同一套字段） */
function mtrVals(dj, hj) {
  var t = (hj && hj.q_today) || {};
  var d = dj || {};
  var o = {};
  o.orders = (d.now && d.now.today != null) ? d.now.today
             : (t.orders != null ? t.orders : null);
  o.t8 = (t.t8 != null && isFinite(t.t8)) ? t.t8 * 100 : null;
  o.likt = (t.likt != null && isFinite(t.likt)) ? t.likt * 100 : null;
  o.dissat = (t.dissat != null && isFinite(t.dissat)) ? t.dissat * 100 : null;
  o.eff = (t.orders && t.riders) ? Math.round(t.orders / t.riders * 100) / 100 : null;
  o.dur = (t.duration != null && isFinite(t.duration)) ? Number(t.duration) : null;
  return o;
}

function mtrDeltaTxt(m, v) {
  if (m === 'orders') return ' ' + num(Math.round(v));
  if (m === 'likt' || m === 'dissat') return ' ' + v.toFixed(2) + 'pp';
  if (m === 't8') return ' ' + v.toFixed(1) + 'pp';
  if (m === 'eff') return ' ' + v.toFixed(1);
  if (m === 'dur') return ' ' + v.toFixed(1) + ' 秒';
  return ' ' + v.toFixed(1);
}

function peekNewDelta() {
  if (!DASH.data) return;
  Promise.all([
    api('/api/intraday?force=1&acct=' + q(ACCT)),
    api('/api/home?acct=' + q(ACCT), { timeout: 25000 })
  ]).then(function (r) {
    var j = r[0], h = r[1];
    if (!j || !j.ok || !h || !h.ok) return;
    var cur = mtrVals(DASH.data, HOME.data);
    var nxt = mtrVals(j, h);
    var out = {}, any = false;
    ['orders', 't8', 'likt', 'dissat', 'eff', 'dur'].forEach(function (m) {
      if (cur[m] == null || nxt[m] == null) return;
      var dv = nxt[m] - cur[m];
      /* 抖动阈值：比率 0.05pp 以内不算变 */
      var eps = (m === 'orders') ? 0.5 : (m === 'eff' ? 0.05 : (m === 'dur' ? 0.5 : 0.05));
      if (Math.abs(dv) <= eps) return;
      out[m] = dv; any = true;
    });
    NEWDELTA = out;
    if (any) renderDashMain();
  }).catch(function () { /* 悄悄失败，不影响按钮 */ });
}

function hhmmNow() {
  var d0 = new Date();
  return ('0' + d0.getHours()).slice(-2) + ':' + ('0' + d0.getMinutes()).slice(-2);
}

/* ═══ 2026-12-18（用户「这些数据卡片可以做长按1秒弹窗显示各个商圈片的数据」）═══
   长按任一指标卡 ~0.9 秒 → 弹窗列出该指标【各商圈片】今日值 + 昨日同期对比。
   数据来自 /api/district_today（纯本地 SQL，一条 GROUP BY）。 */
var MTR_LP = { t: null, el: null, fired: false };

function mtrLpStart(el, m) {
  MTR_LP.fired = false;
  MTR_LP.el = el;
  if (MTR_LP.t) clearTimeout(MTR_LP.t);
  MTR_LP.t = setTimeout(function () {
    MTR_LP.t = null;
    MTR_LP.fired = true;
    try { if (navigator.vibrate) navigator.vibrate(12); } catch (e) {}
    openDistrictSheet(m);
  }, 900);
}
function mtrLpCancel() {
  if (MTR_LP.t) { clearTimeout(MTR_LP.t); MTR_LP.t = null; }
}
function mtrLpEnd(e) {
  mtrLpCancel();
  if (MTR_LP.fired) {
    MTR_LP.fired = false;
    if (e && e.preventDefault) e.preventDefault();
    if (e && e.stopPropagation) e.stopPropagation();
  }
}
function mtrLpClick(e) {
  if (MTR_LP.fired) {
    MTR_LP.fired = false;
    e.preventDefault();
    e.stopPropagation();
  }
}
function mtrBindLongPress() {
  var host = $('dashMain');
  if (!host) return;
  var cards = host.querySelectorAll('.mtr-card[data-m]');
  for (var i = 0; i < cards.length; i++) (function (el) {
    var m = el.getAttribute('data-m');
    if (!m || !DASH_M[m]) return;
    el.addEventListener('touchstart', function () { mtrLpStart(el, m); }, { passive: true });
    el.addEventListener('touchmove', mtrLpCancel, { passive: true });
    el.addEventListener('touchend', mtrLpEnd);
    el.addEventListener('touchcancel', mtrLpCancel);
    el.addEventListener('mousedown', function () { mtrLpStart(el, m); });
    el.addEventListener('mouseup', mtrLpCancel);
    el.addEventListener('mouseleave', mtrLpCancel);
    el.addEventListener('click', mtrLpClick, true);
  })(cards[i]);
}

function distVal(m, x) {
  if (!x) return '—';
  if (m === 'orders') return num(x.orders);
  if (m === 't8') return x.t8 == null ? '—' : Number(x.t8).toFixed(1) + '%';
  if (m === 'likt') return x.likt == null ? '—' : Number(x.likt).toFixed(2) + '%';
  if (m === 'dissat') return x.dissat == null ? '—' : Number(x.dissat).toFixed(2) + '%';
  if (m === 'eff') return x.eff == null ? '—' : Number(x.eff).toFixed(1);
  if (m === 'dur') return x.dur == null ? '—' : Number(x.dur).toFixed(1) + ' 秒';
  return '—';
}

/* 商圈片 / 昨日同期各自的「非妥投 / 不满意」单数（显示在数值下方） */
function distCnt(m, x) {
  if (!x) return '';
  if (m === 'likt' && x.liktMiss != null) return '<i class="ds-sub">非妥投 ' + num(x.liktMiss) + ' 单</i>';
  if (m === 'dissat' && x.dissatCnt != null) return '<i class="ds-sub">不满意 ' + num(x.dissatCnt) + ' 单</i>';
  return '';
}

function distDelta(m, x, y) {
  if (!x || !y) return '';
  var a = x[m], b = y[m];
  if (a == null || b == null) return '';
  var dv = a - b;
  if (Math.abs(dv) < 1e-6) return '<span class="ds-same">持平</span>';
  /* 时长/不满率越低越好；其余越高越好 */
  var good = (m === 'dur' || m === 'dissat') ? (dv < 0) : (dv > 0);
  var txt = mtrDeltaTxt(m, Math.abs(dv)).trim();
  return '<span class="' + (good ? 'ds-up' : 'ds-down') + '">' + (dv > 0 ? '↑' : '↓') + txt + '</span>';
}

function distTableHtml(m, j) {
  var M = DASH_M[m] || {};
  var rows = (j && j.districts) || [];
  if (!rows.length) return '<div class="am-empty">今天还没有商圈片数据</div>';
  var h = '<div class="ds-tip">' + esc((j.date || '') + ' 截至 ' + (j.at || '') +
    ' · 共 ' + rows.length + ' 个商圈片 · 与昨日同期对比') + '</div>' +
    '<div class="ds-wrap"><table class="ds-tbl"><thead><tr>' +
    '<th>商圈片</th><th class="r">今日</th><th class="r">昨日同期</th><th class="r">差值</th>' +
    '</tr></thead><tbody>';
  rows.forEach(function (x) {
    var y = x.y || {};
    h += '<tr><td class="nm">' + esc(shortArea(x.name || x.id)) + '</td>' +
      '<td class="r v">' + distVal(m, x) + distCnt(m, x) + '</td>' +
      '<td class="r d">' + distVal(m, y) + distCnt(m, y) + '</td>' +
      '<td class="r">' + distDelta(m, x, y) + '</td></tr>';
  });
  h += '</tbody></table></div>';
  if (m === 'eff') h += '<div class="ds-foot">人效 = 该商圈片完单 ÷ 该片出勤（有完单的骑手数）</div>';
  return h;
}

function openDistrictSheet(m) {
  var M = DASH_M[m] || { n: m };
  applyModal({ head: esc(M.n + ' · 各商圈片'), body:
    '<div id="dsBody"><div class="am-empty">正在汇总各商圈片…</div></div>' });
  api('/api/district_today?acct=' + q(ACCT)).then(function (j) {
    var box = document.getElementById('dsBody');
    if (!box) return;
    if (!j || !j.ok) { box.innerHTML = '<div class="am-empty">加载失败，请稍后再试</div>'; return; }
    box.innerHTML = distTableHtml(m, j);
  }).catch(function () {
    var box = document.getElementById('dsBody');
    if (box) box.innerHTML = '<div class="am-empty">加载失败，请稍后再试</div>';
  });
}

/* 目标值设置弹窗 —— 用户自己的经营目标，只存本地 */
function openDashTgt() {
  var t = dashTgt();
  var f = function (id, label, v, unit) {
    return '<label class="dt-row"><span>' + label + '</span>' +
      '<input id="' + id + '" type="number" step="0.1" value="' + v + '">' +
      '<em>' + unit + '</em></label>';
  };
  applyModal({ head: '首页目标值', body:
    '<div class="dt-tip">达标显示绿点，差一点黄，超线红。' +
    '「单量目标」留 0 表示用「近 7 日同时段」作基准。</div>' +
    f('dtT8', '准时率 ≥', t.t8, '%') +
    f('dtLikt', '妥投率 ≥', t.likt, '%') +
    f('dtDs', '不满率 ≤', t.dissat, '%') +
    f('dtEff', '人效 ≥', t.eff, '单/人') +
    f('dtOrders', '单量目标', t.orders, '单') +
    '<div class="dt-btns"><button onclick="closeApplyModal()">取消</button>' +
    '<button class="primary" onclick="dashTgtApply()">保存</button></div>' });
}

function dashTgtApply() {
  var g = function (id) {
    var n = Number((document.getElementById(id) || {}).value);
    return isFinite(n) ? n : 0;
  };
  var o = { t8: g('dtT8'), likt: g('dtLikt'), dissat: g('dtDs'),
            eff: g('dtEff'), orders: g('dtOrders') };
  if (o.t8 <= 0 || o.t8 > 100 || o.likt <= 0 || o.likt > 100) { toast('比例要在 0~100 之间'); return; }
  dashTgtSave(o);
  closeApplyModal();
  toast('目标已保存');
  renderDashMain();
}

function renderHome(j) {
  var box = $('homeView');
  if (!box) return;
  var t = j.q_today, y = j.q_yday;
  var h = '';

  /* ⓪ 主视觉：今日达成 —— 结果优先。依据帆软驾驶舱方法论：
     核心指标放最前、单块大面积 + 时间趋势曲线，其余降为次要。
     ★ 2026-12-10：原来的「今日 KPI 六格」并进这里（指标 12 → 9），
       单量从「两个数字」变成「进度条 + 三条累计曲线 + 落后多少单」。 */
  h += '<div id="dashMain"></div>';


  /* ① 今日运营状态：出勤 / 值班 / 审批 收进【同一张卡】，用分隔线切开。
     ★ 2026-12-10（用户「能合并显示的合并」）：原来是三张独立的卡，
       每张都有标题、留白、边框，一屏只放得下两张，真正要紧的「今天几单」被挤下去。 */
  /* ★ 2026-12-11（用户「实时超时只要显示汇总然后合并到今日运营状态」）：
     预警从独立卡片变成这张卡的第一段 —— 它是最紧急的，放最上面。
     明细收进点分类后的弹窗。 */
  h += '<section class="mtr-sec" id="opsStateCard">' +
    '<div class="mtr-hd"><i class="bar ops"></i><b>运营状态</b>' +
    '<span class="cnt">4</span>' +
    '<span class="sp">实时预警 · 出勤 · 值班 · 小休审批</span></div>' +
    '<div class="mtr-grid">' +
    '<div id="hmAlerts"></div><div id="attSec"></div>' +
    '<div id="dutySec"></div><div id="applySec"></div>' +
    '</div></section>';

  /* ① 今日 + 昨日 合并成一张卡
     ★ 2026-12-06（用户「我是要这两个合并显示呀。只保留第一张卡片就好」）：
     原来是「今日」和「昨日」两张卡并排，同一批指标显示两遍 —— 完单 526 下面挂
     「昨日 10,191」，再往下整张卡又写一遍 10,191，纯属重复。
     现在一张卡：每格大数是今日实时，底下小字是昨日同指标，一眼就能比。 */

  /* ② 业务摘要：质量 / 财务 / 人事 三小卡（只放「一眼看出好坏」的数字） */
  h += '<div class="dash-biz" id="bizSec"></div>';

  /* ③ 系统状态：数据到哪天、有没有缺口、占多少盘 —— 一行够了 */
  h += '<div id="sysSec"></div>';

  /* ★★ 2026-12-10（用户「首页主看板，运营主功能」）：
     质量 / 财务 / 人事 / 待办 / 数据 / 存储 全部搬去运营页。
     首页只回答一个问题 ——「今天跑得怎么样」。搬运代码见 renderOpsSummary()。 */

  box.innerHTML = h;
  /* ★ 2026-12-19：innerHTML 重建会清掉 6 张指标卡/运营 4 卡/趋势图，
     网络回来前先用【内存里已有的数据】同步画一遍（避免卡片先消失再出现）；
     下面各 load* 仍照常发请求，回来后再静默更新。 */
  renderDashMain(j);
  if (HOME.alerts) { renderAlerts(HOME.alerts); updateAlertBadge(HOME.alerts); }
  if (ATT.data) renderAttCard();
  if (DUTY.data) renderDutyCard();
  if (APPLY.data) renderApplyCard();
  loadIntraday();
  renderBizCards(j);
  renderSysLine(j);
  renderOpsSummary(j);
  loadAtt();
  loadDuty();
  loadApply();
  loadHealth();
  alertPollStart();
  box.querySelectorAll('[data-go]').forEach(function (el) {
    el.onclick = function (ev) {
      ev.stopPropagation();
      var g = el.getAttribute('data-go');
      if (g === 'ops') { setView('ops'); window.scrollTo(0, 0); return; }
      if (g === 'fin') { var b1 = $('btnFin'); if (b1) b1.click(); return; }
      if (g === 'hr') { var b2 = $('btnHr'); if (b2) b2.click(); return; }
      if (g === 'todo') { setView('ops'); var tb = $('todoCard'); if (tb) tb.scrollIntoView({ behavior: 'smooth' }); return; }
    };
  });
}

/* 本地缓存小工具（2026-12-05）：只存最近一份 metrics 响应，用于秒开首屏 */
function mcGet(k) {
  try { var s = localStorage.getItem(k); return s ? JSON.parse(s) : null; }
  catch (e) { return null; }
}
function mcPut(k, v) {
  try {
    for (var i = localStorage.length - 1; i >= 0; i--) {
      var kk = localStorage.key(i);
      if (kk && kk.indexOf('fs_mc_') === 0 && kk !== k) localStorage.removeItem(kk);
    }
    localStorage.setItem(k, JSON.stringify(v));
  } catch (e) { /* 超配额就放弃缓存，不影响功能 */ }
}
/* 时间戳 → HH:MM */
function hhmm(ms) {
  try {
    var d = new Date(ms);
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  } catch (e) { return ''; }
}

function loadCards(dfrom, dto, withList) {
  var r = computeRange();
  dfrom = dfrom || r[0]; dto = dto || r[1];
  var aq = ACCT ? 'acct=' + q(ACCT) + '&' : '';
  $('cards').innerHTML = skCards(6);
  var keyq = S.key ? '&key=' + q(S.key) : '';
  // ★ 记住发起请求时的层级：切维度是异步的，快速连点时旧响应可能后到。
  //   原来不校验，于是「整商」的响应在用户已切到「骑手」后渲染列表：
  //       listTitle 按【当前 S.level】写成"骑手明细"，
  //       内容却是【整商那 1 行】，工具条显示"显示 1 / 1 人"。
  //   导出图片时就把它当骑手明细导了出去（用户 2026-10-06 实测）。
  var reqLevel = S.level, reqKey = S.key;
  /* ★★ 2026-12-05（按 Apple 标准：性能即体验）：
     跨境链路实测 1~15 秒，而数据本身是 T-1 的，滞后几小时。
     所以先用【上一次的响应】把界面立刻填满（标注时间），再静默刷新 ——
     首屏从 3 秒降到 0.2 秒，代价只是几秒钟的旧数据。
     缓存 key 含 账号/层级/起止日期，不会串。 */
  var _ck = 'fs_mc_' + (ACCT || '') + '_' + reqLevel + '_' + dfrom + '_' + dto + (reqKey || '');
  if (withList) {
    var _cc = mcGet(_ck);
    if (_cc && _cc.total) {
      try {
        LAST_TOTAL = _cc.total;
        renderCards(_cc.total);
        if (_cc.rows && _cc.rows.length) { renderList(_cc.rows, true); }
        if (_cc.at) {
          var el2 = $('heroState');
          if (el2) el2.textContent = '显示 ' + hhmm(_cc.at) + ' 的数据，正在刷新…';
        }
      } catch (e) { /* 缓存坏了就当没有 */ }
    }
  }
  return api('/api/metrics?' + aq + 'level=' + reqLevel + '&from=' + dfrom + '&to=' + dto + keyq)
    .then(function (j) {
      // 响应回来时用户已经切走/点了别的对象 → 直接丢弃，别污染当前视图
      if (reqLevel !== S.level || reqKey !== S.key) return null;
      LAST_TOTAL = j.total || {};
      renderCards(j.total);
      // 存一份给下次首屏用（只留最近一份，避免撑爆 localStorage）
      try {
        if (withList && j.rows) {
          mcPut(_ck, { at: Date.now(), total: j.total || {}, rows: j.rows });
        }
      } catch (e) {}
      // ★ 本地指标到达后同步给罗盘，让「平台 / 我算」两列都能显示 ——
      //   罗盘接口要 2.4 秒，比 metrics 慢，两者到达时间不同。
      if (S.level === 'agency' && Object.keys(RT_PLAT).length) {
        renderRt();
      }
      if (withList) {
        // ★★ 只有这里的数据是【权威全量】，所以只有这里能改写 LAST_ROWS。
        // ★★ 数据指纹变了才把版本号 +1（并让得分作废重算）。
        //   /api/metrics 每次切维度、切日期、每 10 分钟的自动同步都会调用，
        //   若无条件 +1，就会在数据没变时也重算一遍全量得分（白等 1 秒多）。
        //   变了才作废，正好对应"分数又更新了 → 刷新排序"（用户 2026-10-07）。
        var fp = rowsFingerprint(j.rows || []);
        if (fp !== _lastRowsFp) {
          _lastRowsFp = fp;
          DATA_VER++;
          SCORE_SIG = '';        // 显式作废，下面 renderList 会触发全量重算
        }
        renderList(j.rows || [], true);
      }
      return j;
    })
    .catch(function (e) {
      // ★ 出错要能自救：原来只有一行错误文字，用户只能整页刷新
      $('cards').innerHTML = '<div class="empty">' + esc(e.message) +
        '<br><button class="mini" style="margin-top:8px" onclick="loadAll()">重试</button></div>';
    });
}

/* ── 实时 ─────────────────────────────────────────────────────────── */
/* 今日实时（风神实时运营罗盘）
 * ────────────────────────────────────────────────────────────────
 * 数据来源：**风神后台原样拉取**（/api/realtime → basicAnalysis）。
 * ★ 这个模块存在的意义是【核对】：把平台给的今日实时值和本地运单算出来的值
 *   并排放，一眼看出差多少。自己算自己核对毫无意义，所以平台值必须是原值，
 *   不做任何换算/覆盖。
 * ★ 只在【整商】维度显示 —— 平台 basicAnalysis 只有整商粒度，
 *   硬套到商圈片/站点/骑手上会给出对不上的数字（维度错配比不显示更糟）。
 */
var RT_PLAT = {};   // 平台指标缓存：key → {name, value}
var RT_ERR = '';

function renderRt(state) {
  var box = $('rt');
  if (S.level !== 'agency') { $('rtPanel').hidden = true; return; }
  $('rtPanel').hidden = false;
  // ★ 折叠时在标题上给个提示（"有 N 项 · 点开核对"），
  //   否则默认折叠 = 用户看不到有数据，以为模块坏了。
  var fc = $('rtFold'), rb = $('rtBody');
  var n = Object.keys(RT_PLAT).length;
  if (fc) fc.title = rb && rb.hidden
    ? (n ? '展开核对（平台 ' + n + ' 项）' : '展开')
    : '折叠';
  if (n && rb && rb.hidden) {
    fc.textContent = '▸ ' + n;
  } else if (fc) {
    fc.textContent = '▾';
  }

  if (state === 'loading' && !Object.keys(RT_PLAT).length) {
    box.innerHTML = '<div class="empty">正在拉取风神后台实时数据…（该接口较慢，约 3 秒）</div>';
    return;
  }
  if (!Object.keys(RT_PLAT).length) {
    box.innerHTML = '<div class="empty">暂时取不到风神后台实时数据'
      + (RT_ERR ? '（' + esc(RT_ERR) + '）' : '')
      + '。平台实时接口时常超时，稍后会自动重试；本地指标不受影响。</div>';
    return;
  }

  // 平台指标 → 本地对应口径，用于核对
  // ★★ 只有【口径相同】的平台指标才配本地值。配错 = 显示一个根本不该存在的差值。
  //   实测（2026-10-10 18:xx 同刻）：
  //     平台 预测T8准时率   = 97.20%   ← 考核口径，README/考核评分口径.md 的公式与 t8 逐字一致
  //     平台 骑手准时送达率 = 96.92%   ← 平台【实时】口径，跟考核 t8 不是一回事
  //     我们 t8 考核口径    = 3214 / 3281 = 97.96%
  //   ⇒ t8 只跟「预测T8准时率」对；「骑手准时送达率」本地无对应，不给值
  //     （原来两个都挂 t8，等于拿一个值去对两个不同指标，必然有一个假差）。
  //   妥投率同理：平台另给了【物流妥投率】99.91%（对应我们的 likt 99.97%），
  //     而「妥投率」97.77% 是另一种口径 → 只留给物流妥投率。
  var MINE = {
    complete_order_count: function (t) { return t.orders; },
    wl_complete_order_rate: function (t) { return t.likt; },
    predict_t8_ontime_rate: function (t) { return t.t8; },
    attend_driver_count: function (t) { return t.attendRiders; },
    complain_order_rate: function (t) { return t.dissat; }
  };
  // ★ 按平台实际返回的 21 个指标来选，不要凭空猜字段名
  //   （原来写了 rider_efficiency，平台根本没有 → 可展示项少一半，看起来"没有数据"）。
  var NAME = {
    push_order_count: '推单量',
    complete_order_count: '完单量',
    delivering_order_count: '配送中运单',
    cancel_order_count: '取消单量',
    complete_order_rate: '妥投率',
    wl_complete_order_rate: '物流妥投率',
    logistics_un_complete_count: '物流责取消',
    driver_t_ontime_rate: '骑手准时送达率',
    predict_t8_ontime_rate: '预测T8准时率',
    attend_driver_count: '出勤骑手数',
    online_driver_count: '在线骑手',
    delivering_driver_count: '配送中骑手',
    avg_delivery_time: '平均时长',
    complain_order_rate: '投诉率',
    bad_rating_order_rate: '差评率',
    illegal_operation_order_rate: '违规操作率',
    overtime_claim_count: '超时申诉',
    bad_weather_final_order_rate: '恶劣天气占比'
  };
  // ★ 0~1 的比率字段全登记 —— 漏登记的会走「绝对值差 ≥1 才算不一致」的分支，
  //   于是永远显示「一致」（predict_t8 曾经漏登记，0.972 vs 0.979 的 0.76pp 被吞掉）。
  var isRate = { complete_order_rate: 1, wl_complete_order_rate: 1,
                 driver_t_ontime_rate: 1, predict_t8_ontime_rate: 1,
                 complain_order_rate: 1, bad_rating_order_rate: 1,
                 illegal_operation_order_rate: 1, bad_weather_final_order_rate: 1 };

  // ★ 直接读 LAST_TOTAL —— 它由 loadCards 写入，而请求本身带了当前 level+key，
  //   所以它【天然就是当前对象】的指标。
  //   之前绕道 RT_TOTAL 中间变量，而它只在两个时机赋值：
  //     ① loadRt 开头（此时 LAST_TOTAL 可能还是空的）
  //     ② loadCards 完成 且 罗盘已有数据（如果 metrics 先回来就被跳过）
  //   两个接口谁先返回不确定 → 经常两边都错过，「我算」那列永远是 —。
  var t = LAST_TOTAL || {};
  var h = '<div class="rt-note">左＝<b>风神后台</b>原值，右＝本地运单计算值，差值用于核对</div>';
  h += Object.keys(NAME).filter(function (k) {
    return RT_PLAT[k] && RT_PLAT[k].value != null;
  }).map(function (k) {
    var pv = RT_PLAT[k].value;
    var mine = MINE[k] ? MINE[k](t) : null;
    var fmt = function (v) {
      if (v == null || v === '') return '—';
      var n = typeof v === 'number' ? v : parseFloat(v);
      if (isNaN(n)) return String(v);      // ★ 平台偶尔返字符串，原样显示别强行算
      if (isRate[k]) return (n * 100).toFixed(2) + '%';
      return num(n);
    };
    // 差值：率用 pp，其他用绝对差。平台值可能是字符串，先转数字
    var pvN = typeof pv === 'number' ? pv : parseFloat(pv);
    var mineN = typeof mine === 'number' ? mine : parseFloat(mine);
    var diff = '';
    if (!isNaN(pvN) && mineN != null && !isNaN(mineN)) {
      if (isRate[k]) {
        var dpp = (pvN - mineN) * 100;
        var ok = Math.abs(dpp) < 0.5;
        diff = '<span class="rt-d ' + (ok ? 'good' : 'bad') + '">' +
          (dpp > 0 ? '+' : '') + dpp.toFixed(2) + 'pp</span>';
      } else if (Math.abs(pvN - mineN) >= 1) {
        diff = '<span class="rt-d ' + (mineN >= pvN ? 'good' : 'bad') + '">' +
          (mineN - pvN > 0 ? '+' : '') + Math.round(mineN - pvN) + '</span>';
      } else {
        diff = '<span class="rt-d good">一致</span>';
      }
    }
    return '<div class="rt-row">' +
      '<div class="rt-nm"><b>' + esc(NAME[k]) + '</b>' +
        '<span class="rt-sub">' + esc(RT_PLAT[k].name || '') + '</span></div>' +
      '<div class="rt-cells">' +
        '<div class="rt-cell"><div class="k">平台</div><div class="v">' + fmt(pv) + '</div></div>' +
        '<div class="rt-cell"><div class="k">我算</div><div class="v">' + fmt(mine) + '</div>' + diff + '</div>' +
      '</div></div>';
  }).join('');
  box.innerHTML = h + (h.length > 60 ? '' : '<div class="empty">风神后台未返回实时指标</div>');
}

/* 拉风神后台实时数据（平台原值，不做任何加工）+ 当前对象 total 供核对 */
function loadRt() {
  // ★ 罗盘只保留在【整商】维度（平台 basicAnalysis 只有整商粒度），
  //   而且放在页面最底部、默认折叠 —— 它是用来核对数据的，不是主内容。
  if (S.level !== 'agency') { $('rtPanel').hidden = true; return; }
  $('rtPanel').hidden = false;          // ★ 先显示面板，取不到数据也保留（并说明原因）
  var aq = ACCT ? '?acct=' + q(ACCT) : '';
  // ★ 2026-12-21：只读服务器内存缓存（后台 _rt_warm_loop 预热），不再重复请求
  RT_PLAT = {}; RT_ERR = '';
  renderRt('loading');
  fetchRt();
}

function fetchRt() {
  var aq = ACCT ? '?acct=' + q(ACCT) : '';
  return api('/api/realtime' + aq).then(function (j) {
    if (j.ok && j.indicators && Object.keys(j.indicators).length) {
      RT_PLAT = j.indicators;
      MOM = j.indicators;
      // 两个接口谁先返回不确定：平台值到了就画一次，
      // 之后 metrics 到达时 loadCards 里还会再刷一次 —— 两边都到齐。
      renderRt();
    } else {
      // ★ 不再把面板藏掉：之前一失败就 hidden=true，用户完全看不到这个模块，
      //   也不知道它存在。改成显示"暂时取不到"。
      RT_PLAT = {};
      renderRt();
    }
  }).catch(function (e) {
    RT_PLAT = {};
    RT_ERR = e && e.message ? e.message : '接口不可用';
    renderRt();
  });
}

function fmtNumShort(n) {
  n = Number(n) || 0;
  if (n >= 100000000) return (n / 100000000).toFixed(2) + ' 亿';
  if (n >= 10000) return (n / 10000).toFixed(1) + ' 万';
  return String(n);
}

function loadState() {
  var aq = ACCT ? '?acct=' + q(ACCT) : '';
  api('/api/status' + aq).then(function (j) {
    var have = j.cachedDates || [];
    var st = [];
    if (!j.hasCookie) st.push('登录态 ✗（去 ⚙ 登录）');
    st.push('已缓存 ' + have.length + ' 天' + (have.length ? '（最新 ' + have[have.length - 1] + '）' : ''));
    if ((j.pulling || []).length) st.push('正在拉取 ' + j.pulling.length + ' 天');
    $('heroState').textContent = st.join(' · ');
    window._lastBackup = j.backup || null;
    renderStore(j.storage);
    renderGaps(j.gaps);
    if (!$('pFrom').value) { $('pFrom').value = have[0] || today(); $('pTo').value = today(); }
    return j;
  }).catch(function (e) { $('heroState').textContent = '后端不可用：' + e.message; });
}

/* ★ 2026-12-04（用户要求）：顶部显示「数据占用存储情况」 */
function renderStore(sg) {
  var el = $('heroStore');
  if (!el) return;
  if (!sg || !sg.bytes) { el.textContent = ''; el.hidden = true; return; }
  el.hidden = false;
  var mb = sg.mb >= 1024 ? (sg.mb / 1024).toFixed(2) + ' GB' : (sg.mb.toFixed(1) + ' MB');
  var parts = ['占用 <b>' + mb + '</b>'];
  if (sg.waybill) parts.push('运单 <b>' + fmtNumShort(sg.waybill) + '</b>');
  // ★ 2026-12-05：对象存储备份用量（后端查 rclone，缓存 30 分钟；没有就跳过）
  var bk = window._lastBackup;
  if (bk && bk.bytes) {
    var bmb = bk.mb >= 1024 ? (bk.mb / 1024).toFixed(2) + ' GB' : bk.mb.toFixed(0) + ' MB';
    parts.push('备份 <b>' + bmb + '</b>');
  }
  el.innerHTML = parts.join(' · ');
  var rows = [];
  if (sg.from || sg.to) rows.push('运单区间 ' + (sg.from || '?') + ' ~ ' + (sg.to || '?') +
    '（' + (sg.days || 0) + ' 个日期）');
  var other = [];
  var R = sg.rows || {};
  for (var k in R) { if (R[k]) other.push(k + ' ' + fmtNumShort(R[k])); }
  if (other.length) rows.push('其它表：' + other.join(' · '));
  var bk2 = window._lastBackup;
  if (bk2 && bk2.bytes) {
    rows.push('对象存储备份 ' + bk2.mb.toFixed(0) + ' MB / ' + bk2.quotaGb + ' GB 额度（' +
      (bk2.pct == null ? '?' : bk2.pct) + '%）· ' + bk2.count + ' 个文件');
    if (bk2.days && bk2.days.length)
      rows.push('快照日期：' + bk2.days.join('、'));
  }
  el.title = rows.join('\n');
}

/* ★ 2026-12-04（用户「就算导出失败你也是首页提示呀」）：
 * 顶部「⚠ N 天未更新」红色药丸。
 * 第一下点：把「哪几天 / 什么原因」摊开在 heroSub 上；
 * 第二下点：立即按这些日期补拉（后端 /api/pull 支持 dates 清单）。
 * 今天的失败不算缺口（数据还在长），只提示历史日期。 */
var GAP_LIST = [];
function renderGaps(gaps) {
  var el = $('heroGaps');
  if (!el) return;
  var list = (gaps || []).filter(function (g) { return !g.isToday; });
  GAP_LIST = list;
  el.classList.remove('pulling');
  if (!list.length) { el.hidden = true; el.innerHTML = ''; el.onclick = null; return; }
  el.hidden = false;
  el.__armed = false;
  el.innerHTML = '⚠ ' + list.length + ' 天未更新';
  el.title = list.map(function (g) {
    return g.date + ' · ' + (g.status || '?') +
      (g.rows ? ' · ' + g.rows + ' 行' : '') + (g.msg ? ' · ' + g.msg : '');
  }).join('\n');
  el.onclick = function () {
    if (!el.__armed) {
      el.__armed = true;
      var subs = list.slice(0, 6).map(function (g) {
        return g.date + '（' + (g.source === 'assess' ? '考核' : '运单') +
          ' ' + (g.rows || 0) + ' 行' + (g.msg ? '，' + String(g.msg).slice(0, 30) : '') + '）';
      });
      if (list.length > 6) subs.push('等 ' + list.length + ' 天');
      $('heroSub').textContent = '未更新：' + subs.join('；') + ' —— 再点一次立即补拉';
      clearTimeout(el.__t);
      el.__t = setTimeout(function () {
        el.__armed = false;
        if (!NEWDATA) { loadAll(); }
      }, 8000);
      return;
    }
    el.__armed = false;
    el.classList.add('pulling');
    el.textContent = '补拉中…';
    var ds = list.map(function (g) { return g.date; }).sort();
    api('/api/pull', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dates: ds, acct: ACCT, force: true })
    }).then(function (j) {
      if (!j.ok && j.error) { $('heroSub').textContent = '✗ ' + j.error; return; }
      $('heroSub').textContent = '已提交补拉 ' + ds.length + ' 天（' + ds[0] + ' ~ ' + ds[ds.length - 1] + '）…';
      if (typeof pollProgress === 'function') pollProgress();
    }).catch(function (e) {
      el.classList.remove('pulling');
      el.textContent = '⚠ ' + list.length + ' 天未更新';
      $('heroSub').textContent = '✗ ' + e.message;
    });
  };
}

/* ── 今日数据同步：进度条 + 明细 + 百分比 ──────────────────────────── */
var _syncPoll = null, _wasRunning = false;
// 最近一次已消费的同步特征（完成时间|水位|新增行数）。变了 = 有新数据入库。
// 首屏置空，保证第一次进来就会 loadAll 一次。
var _lastSig = '';

/* ★ 2026-11-26：有新数据时的提示（不自动重绘页面）
 * 用户明确要求「我在浏览的时候不要继续刷新」—— 后台每 10 分钟同步一次，
 * 原来每次都 loadAll()，正在看列表或趋势时会把页面重绘、滚动位置打断。
 * 现在只亮提示条，用户点了才更新。 */
var NEWDATA = false;
function markNewData() {
  NEWDATA = true;
  var el = $('newDataBtn');
  if (el) el.hidden = false;
  try { peekNewDelta(); } catch (e) { /* 老版本兜底 */ }
}
function clearNewData() {
  NEWDATA = false;
  NEWDELTA = {};
  var el = $('newDataBtn');
  if (el) el.hidden = true;
}

function fmtDur(s) {
  s = Math.max(0, Math.round(s || 0));
  if (s < 60) return s + ' 秒';
  var m = Math.floor(s / 60);
  return m + ' 分 ' + (s % 60) + ' 秒';
}

/* ★ 2026-11-28（用户要求）：导出用六段进程，独立于上面的水位条。
   两个通道来自后端不同的字典（progress / export），互不覆盖，
   只是画在同一个框里。 */
function renderExport(pe) {
  var box = $('sbSteps');
  if (!box) return;
  pe = pe || {};
  var STEPS = [['req', '请求数据'], ['gen', '生成数据'], ['wait', '等待下载链接'],
               ['dl', '下载文件'], ['parse', '解析入库'], ['done', '完成']];
  // 没有导出任务、也没有历史结果 → 整块隐藏
  if (!pe.started && !pe.finished) {
    box.hidden = true; box.innerHTML = ''; return;
  }
  // ★ 跑完后保留一会儿让人看到结果，10 分钟后自动收起，免得一直占着框
  if (!pe.running && pe.finished && (Date.now() / 1000 - pe.finished) > 600) {
    box.hidden = true; box.innerHTML = ''; return;
  }
  box.hidden = false;

  var running = !!pe.running;
  var curIdx = 0;
  for (var i = 0; i < STEPS.length; i++) {
    if (STEPS[i][0] === pe.step) { curIdx = i; break; }
  }
  var lab = STEPS[curIdx][1];
  var curTxt = String(pe.current || '').trim();
  var stage;
  if (pe.error && !running) {
    stage = '导出失败 · ' + (curTxt || lab);
  } else if (!running && pe.step === 'done') {
    stage = '导出完成';
  } else if (!curTxt) {
    stage = lab;
  } else {
    // current 常常已含环节名，按字符重合率去重，避免「解析入库 · 解析入库」
    var same = 0;
    for (var ci = 0; ci < lab.length; ci++) {
      if (curTxt.indexOf(lab.charAt(ci)) >= 0) same++;
    }
    stage = (same / lab.length >= 0.6) ? curTxt : (lab + ' · ' + curTxt);
  }
  var pct = Number(pe.percent || 0);
  if (!running && !pe.error) pct = 100;

  var h = '<div class="sb-exp-top">' +
          '<span class="sb-exp-dot' + (running ? ' on' : '') + '"></span>' +
          '<span class="sb-exp-stage">导出：' + esc(stage) + '</span>' +
          '<span class="sb-exp-pct">' + (pe.error && !running ? '失败'
            : Math.max(0, Math.min(100, pct)).toFixed(0) + '%') + '</span></div>' +
          '<div class="sb-track sb-exp-track"><div class="sb-fill sb-exp-fill" style="width:' +
          Math.max(0, Math.min(100, pct)) + '%"></div></div><div class="sb-steps">';
  // ★ 2026-12-01（用户要求）：没在拉取任务时，六段【全部灰色】——
  //   原来非运行态也会把第 1 步画成绿色（curIdx=0 → done），看起来像还在请求。
  //   只有 running 时才区分「已完成 / 当前环节」；出错时当前环节标红。
  for (var sj = 0; sj < STEPS.length; sj++) {
    var cls = 'sb-step';
    if (running) {
      if (sj < curIdx) cls += ' done';
      else if (sj === curIdx) cls += ' cur';
    } else if (pe.error && sj === curIdx) {
      cls += ' err';
    }
    h += '<span class="' + cls + '"><span class="n">' + (sj + 1) + '</span>' +
         STEPS[sj][1] + '</span>';
  }
  h += '</div>';
  if (pe.error) h += '<div class="sb-exp-meta">⚠ ' + esc(pe.error) + '</div>';
  box.innerHTML = h;
}

function renderSync(p) {
  var bar = $('syncBar'); if (!bar) return;
  p = p || {};
  var running = !!p.running;
  // ★ 同步条【常驻可见】，不再因「当前没有任务」就整条隐藏 ——
  //   用户反馈"看不到同步条"：非运行时只有 finished/error 才显示，
  //   而 finished 是服务启动后才有，页面首屏经常什么都不显示。
  //   现在无论状态如何都显示，至少能告诉用户上次同步到什么时候。
  bar.hidden = false;
  bar.classList.toggle('on', running);
  bar.classList.toggle('done', !running && !p.error && (p.percent >= 100 || p.finished));
  bar.classList.toggle('err', !running && !!p.error);

  var pct = Number(p.percent || 0);
  if (!running && !p.error) pct = 100;
  $('sbPct').textContent = (p.error && !running ? '失败' : Math.max(0, Math.min(100, pct)).toFixed(0) + '%');
  $('sbFill').style.width = Math.max(0, Math.min(100, pct)) + '%';

  function hhmm(ts) {
    return ts ? new Date(ts * 1000).toLocaleTimeString('zh-CN',
      { hour: '2-digit', minute: '2-digit' }) : '';
  }
  var stage = p.stage || (running ? '同步中…' : (p.error ? '同步失败' : '已完成'));
  // ★ 2026-11-28（用户要求）：主条只显示【水位增量】的原始视图
  //   （stage + 页数 + 水位），六段进程挪到下面独立的导出块。
  //   两条通道数据完全分开（后端 progress / export），互不覆盖。
  if (!running && !p.error && p.finished) {
    stage = '已是最新 · ' + new Date(p.finished * 1000).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  }
  $('sbStage').textContent = stage;

  var b = [];
  // ★ 运单更新条要显示【最近一次更新开始时间】（用户要求）——
  //   之前只有「已是最新 · 结束时间」，看不出这轮是什么时候开始的。
  // ★ 只要时间，不要日期（用户要求）—— 开始时间 + 用时够了
  if (p.started) b.push('开始 ' + hhmm(p.started));
  else if (p.lastSync) b.push('上次 ' + hhmm(p.lastSync));
  if (p.watermark) b.push('水位 ' + p.watermark);
  if (p.pages) b.push('页 ' + (p.page || 0) + '/' + p.pages);
  if (p.total) b.push('接口 ' + p.total + ' 单');
  if (p.scanned) b.push('已扫 ' + p.scanned);
  if (p.newRows !== null && p.newRows !== undefined) b.push('入库 ' + p.newRows);
  if (p.elapsed) b.push('用时 ' + fmtDur(p.elapsed));
  if (running && p.eta) b.push('约剩 ' + fmtDur(p.eta));
  if (p.error) b.push('⚠ ' + p.error);
  $('sbMeta').textContent = b.join(' · ');
}

/* 没更新成功的日期：标出来，并说明会自动补 */
function renderPending(list) {
  var el = $('pendingTip');
  if (!el) return;
  if (!list || !list.length) { el.hidden = true; el.textContent = ''; return; }
  var t1 = list.filter(function (x) { return x.isToday; }).map(function (x) { return x.date; });
  var t2 = list.filter(function (x) { return !x.isToday; }).map(function (x) { return x.date; });
  var parts = [];
  if (t2.length) parts.push('待补：' + t2.join('、'));
  if (t1.length) parts.push('今日同步未完成：' + t1.join('、'));
  el.hidden = false;
  el.innerHTML = '⚠ ' + esc(parts.join('　')) +
    '<span class="hint">（重试 3 次仍失败才标记，下一轮有条件会自动补更新）</span>';
}

function syncTick() {
  if (_syncPoll) { clearTimeout(_syncPoll); _syncPoll = null; }
  // ★ 2026-12-21：页面不可见时停下来，别让手机后台标签页一直轮询
  if (document.hidden) {
    _syncPoll = setTimeout(syncTick, 5000);
    return;
  }
  api('/api/progress').then(function (j) {
    var p = (j && j.progress) || {};
    renderSync(p);
    // ★ 2026-11-28：导出进度走独立通道，画在同一框的下半部分
    renderExport((j && j.export) || {});
    // ★ 显示「没拉成功的日期」—— 用户要求能看见哪几天缺了。
    //   后端会在下一轮定时任务里自动补更新（连续 3 次失败才标记）。
    renderPending((j && j.pending) || []);
    if (p.running) {
      _wasRunning = true;
      _syncPoll = setTimeout(syncTick, 2000);
    } else {
      // ★★★ 判定「有新数据入库」不能只看 running 的下降沿。
      //
      //   后端每 600 秒自动同步一次，而前端空闲时 20 秒才轮询一次 ——
      //   一次同步常常在【两次轮询之间】开始并结束，
      //   于是 p.running 一直是 false，_wasRunning 永远不置 true，
      //   下面的 loadAll() 永远不执行 → 用户看到「同步完了但数据不更新，
      //   必须自己刷页面」。
      //
      //   ★ 改成比对「最近一次完成的批次时间戳」：只要它变了就是有新数据，
      //     不管那次同步有没有被我们「看见」在跑。
      var sig = String(p.finished || '') + '|' + String(p.watermark || '') + '|' + String(p.newRows || '');
      if (_wasRunning || (sig !== _lastSig)) {
        _wasRunning = false;
        _lastSig = sig;
        // ★★ 2026-11-26（用户「我在浏览的时候不要继续刷新」）：
        //   以前这里直接 loadAll()，每 10 分钟一次，正在翻列表/看趋势时
        //   整个页面重绘、滚动位置跳走、展开的行被收起，非常打断。
        //   现在只亮一个「有新数据」提示，用户点了才更新。
        markNewData();
      }
      _syncPoll = setTimeout(syncTick, 20000);
    }
  }).catch(function () {
    _syncPoll = setTimeout(syncTick, 15000);
  });
}

/* ══ 待办任务 · 甘特图 ═══════════════════════════════════════════════
   时间轴设计要点（★ 这决定了图怎么画）：
   · 离职审批：有 initiatingAt（发起）和 发起+72h（自动通过）两个端点 → 天然的甘特条
   · 商站任务：平台【只给到期时间 taskExpireTime，没有开始时间】
     → 画成「一段虚线（已开启，来历不明）+ 到期日之前的实心条」
     虚线只是示意，右端实心条才是真的（有终点的量）。
*/
var TODO = { items: [], errors: {}, summary: {}, fetchedAt: 0, loaded: false };

function dstr2(ms) {
  var d = new Date(ms);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' +
         String(d.getDate()).padStart(2, '0');
}
function mdd(ms) { var d = new Date(ms); return (d.getMonth() + 1) + '/' + d.getDate(); }
function hm(ms) { var d = new Date(ms); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }

function durText(h) {
  if (h == null) return '';
  var a = Math.abs(h);
  var s = a >= 48 ? (a / 24).toFixed(0) + ' 天'
        : a >= 1  ? a.toFixed(0) + ' 小时'
        : a * 60 >= 1 ? (a * 60).toFixed(0) + ' 分钟' : '<1 小时';
  return (h < 0 ? '已逾期 ' + s : '剩 ' + s);
}

/* 统一算出每条的 start / end（start 可能为 null = 平台未提供） */
function todoNorm(it) {
  var now = Date.now();
  var end = it.end || null;
  var start = it.start || null;
  var openLeft = false;      // 没有起点 → 画虚线示意段
  if (!start) { start = now; openLeft = true; }   // 虚线段：今天 → 起点未知
  return {
    it: it, start: start, end: end, openLeft: openLeft,
    over: !!(end && end < now),
    left: end == null ? null : (end - now) / 3600000
  };
}

function renderTodo() {
  var box = $('todoChart');
  var items = (TODO.items || []).map(todoNorm);
  var s = TODO.summary || {};
  var errs = Object.keys(TODO.errors || {});

  var _gAll = ['商站任务', '离职审批', '离职待生效', '健康证', '发薪任务'];
  Object.keys(s).forEach(function (k) {
    if (k !== '合计' && _gAll.indexOf(k) < 0) _gAll.push(k);
  });
  $('todoStat').innerHTML = _gAll.filter(function (g) {
    return (s[g] || 0) > 0 || ['商站任务', '离职审批', '发薪任务'].indexOf(g) >= 0;
  }).map(function (g) {
    var n = s[g] || 0;
    return '<span class="tchip' + (n ? ' on' : ' off') + '">' + g + ' <b>' + n + '</b></span>';
  }).join('')
    + (TODO.notes && TODO.notes['车电审核']
        ? '<span class="tchip off" title="' + esc(TODO.notes['车电审核']) + '">车电审核 无权限</span>' : '') + (errs.length ? '<span class="tchip err" title="' + esc(TODO.errors[errs[0]]) + '">⚠ ' + errs.length + '源失败</span>' : '')
    // ★ 需要人工处理时（风神账号失效/账户下线）：把原因和动作直接显示出来。
    //   原来只把原始 JSON 塞进 title，用户看到「账户下线 AeolusAccountSerivce...」
    //   完全不知道该干嘛。现在给一句人话 + 一个「去登录」按钮。
    + (TODO.needRelogin && TODO.errMsg
        ? '<span class="tchip err auth" title="' + esc(TODO.errMsg) + '">⚠ ' + esc(TODO.errMsg) +
          '<button class="mini tfix" onclick="loadTodo(true)">重试</button></span>' : '')
    // ★ 数据是缓存、正在后台刷新时，给个不抢眼的提示（数据本身照常显示）
    + (TODO.stale ? '<span class="tchip stale" title="显示的是缓存数据，后台正在刷新">'
        + '⟳ ' + (TODO.ageSec >= 60 ? Math.floor(TODO.ageSec / 60) + '分钟前' : TODO.ageSec + '秒前')
        + '</span>' : '');

  if (!items.length) {
    // ★ 2026-11-05：后端没有缓存时会先返回 pending，后台在拉 —— 这里说明清楚，
    //   不要让用户以为"没有待办"或"又失败了"。
    box.innerHTML = '<div class="empty">' +
      (TODO.pending ? '正在后台获取待办…（首次可能需要 10 秒，拉好后自动显示）'
       : (errs.length ? ('待办拉取失败：' + esc(Object.values(TODO.errors)[0]))
                      : '暂无待办（任务已全部完成 / 离职已审完）')) + '</div>';
    $('todoTip').textContent = '';
    return;
  }

  /* ── 时间轴范围：以【今天】为中心，向左留出足够的已过去时长，向右留足到期 ── */
  var now = Date.now();
  var DAY = 86400000;
  var starts = items.map(function (r) { return r.start; });
  var ends = items.filter(function (r) { return r.end; }).map(function (r) { return r.end; });
  var lo = Math.min.apply(null, starts.concat([now]));
  var hi = Math.max.apply(null, ends.concat([now]));
  // 左右各留 1 天，并向上取整到「天」
  var d0 = new Date(lo); d0.setHours(0, 0, 0, 0); d0 = d0.getTime() - DAY;
  var d1 = new Date(hi); d1.setHours(0, 0, 0, 0); d1 = d1.getTime() + 2 * DAY;
  var total = d1 - d0;
  var X = function (ms) { return ((ms - d0) / total) * 100; };   // 百分比定位

  /* 按天画竖线；★ 标签密度要跟【可见轨道宽度】走，不能只看天数。
     原来条件是 ticks.length > 34，34 天刚好不触发 → 34 个标签全画出来挤成一团。
     每个标签 "9/26" 约 30px 宽，留 24px 间隙 → 按每 110px 一个标签估算，
     再夹到 1~10 个，宁可少标也不要糊成一片。 */
  var ticks = [];
  var t = new Date(d0); t.setHours(0, 0, 0, 0);
  while (t.getTime() <= d1) { ticks.push(t.getTime()); t = new Date(t.getTime() + DAY); }
  var boxEl = $('todoChart');
  var trackPx = Math.max(200, (boxEl ? boxEl.clientWidth : 900) - 300);
  var maxLabels = Math.max(1, Math.min(10, Math.floor(trackPx / 110)));
  var labelEvery = Math.max(1, Math.ceil(ticks.length / maxLabels));

  var h = ['<div class="gantt-wrap">'];
  h.push('<div class="gantt-axis"><div class="g-lab"></div><div class="g-track">' +
    ticks.map(function (ms, i) {
      var isToday = dstr2(ms) === today();
      var show = (i % labelEvery) === 0;
      /* ★ 靠右的刻度：span 是 nowrap + left:3px，文字必然向右伸出容器
         → gantt-wrap 出现几 px 横向溢出。给这类刻度加 .r 让 CSS 改成右对齐。 */
      var edge = X(ms) >= 88 ? ' r' : '';
      return '<div class="g-tick' + (isToday ? ' now' : '') + edge + '" style="left:' + X(ms) + '%">' +
        (show ? '<span>' + mdd(ms) + '</span>' : '') + '</div>';
    }).join('') + '<div class="g-nowline" style="left:' + X(now) + '%"></div></div></div>');

  /* 按 group 分行，行内按结束时间排序（快到期的在前） */
  var groups = ['离职审批', '离职待生效', '健康证', '车电审核', '发薪任务', '商站任务'];
  groups.forEach(function (g) {
    var rows = items.filter(function (r) { return r.it.group === g; });
    if (!rows.length) return;
    rows.sort(function (a, b) { return (a.end || 0) - (b.end || 0); });
    h.push('<div class="g-group"><div class="g-groupname">' + esc(g) + ' <b>' + rows.length + '</b></div>');
    rows.forEach(function (r) {
      var it = r.it;
      var a = X(r.start), b = r.end == null ? a : X(r.end);
      if (b < a) b = a;
      var wid = Math.max(0.6, b - a);
      /* ★ 夹到 [0,100]：平台偶尔返回轴范围之外的时间（open 任务 end=null、
         或极端时间戳），不夹的话条子会溢出轨道 —— 手机版上直接横飞出去。 */
      var ax = Math.max(0, Math.min(100, a));
      var bx = Math.max(0, Math.min(100, b));
      if (bx < ax) bx = ax;
      a = ax; b = bx; wid = Math.max(0.6, b - a);
      var cls = r.over ? 'over' : (r.left != null && r.left <= 12 ? 'soon' : 'ok');
      if (r.openLeft) cls += ' open';
      var meta = [];
      if (r.end) meta.push('到期 ' + mdd(r.end) + ' ' + hm(r.end));
      else meta.push('无期限');
      if (r.left != null) meta.push(durText(r.left));
      h.push('<div class="g-row ' + cls + '" data-url="' + esc(it.url || '') + '"' +
        (it.url ? ' role="link"' : '') + '>' +
        '<div class="g-lab"><div class="g-title" title="' + esc(it.title) + '">' + esc(it.title) + '</div>' +
          '<div class="g-sub">' + esc(it.site || '') + (it.owner ? ' · ' + esc(it.owner) : '') + '</div></div>' +
        '<div class="g-track' + (it.tip ? ' has-tip' : '') + '">' +
        '<div class="g-bar" style="left:' + a + '%;width:' + wid + '%" ' +
          'title="' + esc(it.title + ' · ' + meta.join(' · ')) + '">' +
          (it.priority ? '<span class="g-pri">' + esc(it.priority) + '</span>' : '') + '</div>' +
        (it.tip ? '<div class="g-tip">' + esc(it.tip) + '</div>' : '') + '</div>' +
        '<div class="g-right">' + (r.left != null
          ? '<b class="' + (r.over ? 'over' : (r.left <= 12 ? 'soon' : '')) + '">' + durText(r.left) + '</b>'
          : '<span class="dim">' + esc(it.status || '') + '</span>') + '</div></div>');
    });
    h.push('</div>');
  });
  h.push('</div>');

  var overN = items.filter(function (r) { return r.over; }).length;
  $('todoTip').innerHTML = '数据 ' + (TODO.fetchedAt ? new Date(TODO.fetchedAt).toLocaleString('zh-CN') : '—') +
    ' · 虚线段表示平台未提供开始时间（实心段才是有明确终点的部分）' +
    ' · 离职只列【待审核】状态（已通过/已撤回/已离职不算待办）' +
    (overN ? ' · <b class="over">' + overN + ' 条已逾期</b>' : '');

  box.innerHTML = h.join('');
  Array.prototype.forEach.call(box.querySelectorAll('.g-row[data-url]'), function (el) {
    el.onclick = function () { var u = el.getAttribute('data-url'); if (u) window.open(u, '_blank', 'noopener'); };
  });
}

function loadTodo(force, silent) {
  var aq = ACCT ? '?acct=' + q(ACCT) + (force ? '&force=1' : '') : (force ? '?force=1' : '');
  // ★ 先把上次的结果画出来，别让用户盯着「加载中…」
  //   后端已改成 stale-while-revalidate：命中过期缓存会【立即返回旧的】+ 后台刷，
  //   所以这里正常情况下是毫秒级返回，不会再有 10 秒空窗。
  if (TODO.loaded && TODO.items.length) { TODO.loading = false; renderTodo(); }
  else if (!silent) $('todoStat').textContent = '加载中…';
  // ★ force（点 ↻）后端会同步去平台拉，8~15 秒，超时给足
  api('/api/todo' + aq, force ? { timeout: 60000 } : {}).then(function (j) {
    TODO.items = j.items || []; TODO.errors = j.errors || {};
    TODO.notes = j.notes || {};
    TODO.summary = j.summary || {}; TODO.fetchedAt = j.fetchedAt || 0; TODO.loaded = true;
    TODO.stale = !!j.stale; TODO.ageSec = j.ageSec || 0; TODO.loading = false;
    TODO.needRelogin = !!j.needRelogin; TODO.pending = !!j.pending; if (j.ok) TODO.errMsg = '';
    // ★ 2026-11-05（用户要求）：前端只读缓存。后端没有缓存时立刻返回 pending，
    //   并起后台线程去拉 —— 这里 6 秒后静默再取一次，一拿到就自动上屏。
    if (j.pending) {
      renderTodo();
      clearTimeout(TODO.pendTimer);
      TODO.pendTimer = setTimeout(function () { loadTodo(false, true); }, 6000);
      return;
    }
    clearTimeout(TODO.pendTimer);
    renderTodo();
  }).catch(function (e) {
    // ★ 已有旧数据时不要清空 —— 后端抖动不该让看板变空
    TODO.errMsg = e.message;
    if (!TODO.items.length) {
      TODO.items = []; TODO.errors = { '接口': e.message };
    }
    TODO.loaded = true; TODO.loading = false;
    renderTodo();
  });
}

$('todoRefresh').onclick = function () { this.textContent = '…'; loadTodo(true); setTimeout(todoRefreshIdle, 1200); };
function todoRefreshIdle() { $('todoRefresh').textContent = '↻'; }
// ★ 待办与罗盘都默认折叠（index.html 里 body 带 hidden）。
//   折叠状态写 localStorage：刷新后保持用户上次的选择，不会每次都被强制弹开。
//   两块共用一个 toggle —— 逻辑一样，别复制两份。
function initFold(btnId, bodyId, lsKey, openTip, closeTip) {
  var btn = $(btnId), body = $(bodyId);
  if (!btn || !body) return;
  btn.onclick = function () {
    var f = body.hidden;
    body.hidden = !f;
    this.textContent = f ? '▾' : '▸';
    this.title = f ? closeTip : openTip;
    try { localStorage.setItem(lsKey, f ? '1' : '0'); } catch (e) {}
  };
  // 恢复上次状态（首次访问无记录 → 保持默认折叠）
  try {
    if (localStorage.getItem(lsKey) === '1') {
      body.hidden = false;
      btn.textContent = '▾';
      btn.title = closeTip;
    }
  } catch (e) {}
}
initFold('todoFold', 'todoBody', 'fs.todoFold', '展开待办', '折叠待办');
initFold('rtFold', 'rtBody', 'fs.rtFold', '展开罗盘', '折叠罗盘');
// 手动重取：平台实时接口慢且偶发失败，给用户一个不用等 3 秒的手段
$('rtReload').onclick = function () {
  this.textContent = '…';
  RT_PLAT = {}; RT_ERR = ''; renderRt('loading');
  fetchRt().then(function () { setTimeout(function () { $('rtReload').textContent = '↻'; }, 400); });
};

/* 保留旧名字，拉取页面的按钮还在用 */
function pollProgress() { syncTick(); }



function requestRefresh(force) {
  api('/api/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ acct: ACCT, force: !!force, minGap: 40 }) })
    .then(function (j) {
      if (j && j.progress) renderSync(j.progress);
      syncTick();
    })
    .catch(function () { syncTick(); });
}

if ($('sbNow')) {
  $('sbNow').onclick = function () {
    this.disabled = true;
    var self = this;
    requestRefresh(true);
    setTimeout(function () { self.disabled = false; }, 3000);
  };
}

/* 正在跑的拉取任务列表（含取消）—— 用户要求：
   原来只显示一句「已有拉取任务在跑」，不知道卡在哪天、也没法中断。 */
function renderPulling(tasks) {
  var box = $('pullingBox');
  if (!box) return;
  if (!tasks || !tasks.length) { box.hidden = true; box.innerHTML = ''; return; }
  var SRC = { waybill: '运单（生成时间）', assess: '考核明细' };
  box.hidden = false;
  box.innerHTML = '<div class="pl-head">正在拉取的任务（新的拉取需等这些结束、暂停或取消）</div>' +
    tasks.map(function (t) {
      var src = SRC[t.source] || t.source || '';
      var st = t.cancelling ? '取消中…' : (t.pausing ? '暂停中…' : '运行中');
      return '<div class="pl-row" data-d="' + esc(t.date) + '">' +
        '<span class="pl-d">' + esc(t.date) + '</span>' +
        '<span class="pl-s">' + esc(src) + ' · ' + st + '</span>' +
        '<span class="pl-t">已跑 ' + (t.elapsed != null ? Math.round(t.elapsed) + 's' : '—') + '</span>' +
        '<button class="pl-p" data-pause="' + esc(t.date) + '">' +
          (t.pausing ? '恢复' : '暂停') + '</button>' +
        '<button class="pl-x" data-cancel="' + esc(t.date) + '">取消</button>' +
      '</div>';
    }).join('');
  // 暂停 / 恢复
  Array.prototype.forEach.call(box.querySelectorAll('[data-pause]'), function (b) {
    b.onclick = function () {
      var d = b.getAttribute('data-pause');
      var act = b.textContent === '暂停' ? 'pause' : 'resume';
      b.disabled = true;
      api('/api/pull_pause', { method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: d, action: act, acct: ACCT }) })
        .then(function (j) {
          $('progText').textContent = j.ok ? (j.msg || '已处理')
            : '✗ ' + (j.error || '操作失败');
          pollPulling();
        }).catch(function () { b.disabled = false; });
    };
  });
  Array.prototype.forEach.call(box.querySelectorAll('[data-cancel]'), function (b) {
    b.onclick = function () {
      var d = b.getAttribute('data-cancel');
      b.textContent = '取消中…'; b.disabled = true;
      api('/api/pull_cancel', { method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: d, acct: ACCT }) })
        .then(function (j) {
          $('progText').textContent = j.ok ? (j.msg || '已取消')
            : '✗ ' + (j.error || '取消失败');
          pollPulling();
        }).catch(function (e) { b.textContent = '✗ 失败'; });
    };
  });
}

function pollPulling() {
  // ★ 必须用 POST：这两个接口注册在 do_POST 里（与 /api/pull 同分支），
  //   用 GET 会落到 do_GET 直接 404。
  api('/api/pulling', { method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ acct: ACCT }) }).then(function (j) {
    renderPulling(j.tasks || []);
    if ((j.tasks || []).length) setTimeout(pollPulling, 2500);
  }).catch(function () {});
}

function startPull(f, t) {
  var fc = !!($('forcePull') && $('forcePull').checked);
  $('progText').textContent = '已提交拉取任务 ' + f + ' ~ ' + t + (fc ? '（覆盖模式）' : '（跳过已完整拉取的日期）') + ' …';
  api('/api/pull', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: f, to: t, acct: ACCT, force: !!($('forcePull') && $('forcePull').checked) }) })
    .then(function (j) {
      if (!j.ok && j.error) { $('progText').textContent = '✗ ' + j.error; return; }
      pollProgress();
      pollPulling();          // ★ 展示在跑的任务并允许取消
    })
    .catch(function (e) { $('progText').textContent = '✗ ' + e.message; });
}

/* ── 事件 ─────────────────────────────────────────────────────────── */
$('lvlTabs').onclick = function (e) {
  var b = e.target.closest('button'); if (!b) return;
  Array.prototype.forEach.call(this.querySelectorAll('button'), function (x) { x.classList.remove('on'); });
  b.classList.add('on');
  S.level = b.getAttribute('data-lvl'); S.key = ''; S.keyName = '';
  SUPPRESS_AUTO = false; loadAll();
};
// ★ 2026-12-04：区间栏上的趋势跨度按钮（近七天 / 本月 / 近30天）
(function () {
  var tb = $('trSpan');
  if (!tb) return;
  tb.onclick = function (e) {
    var b = e.target.closest ? e.target.closest('button[data-span]') : null;
    if (!b) return;
    setTrendSpan(b.getAttribute('data-span'));
  };
  renderTrendSpan();
})();

$('quick').onclick = function (e) {
  var b = e.target.closest('button'); if (!b) return;  Array.prototype.forEach.call(this.querySelectorAll('button'), function (x) { x.classList.remove('on'); });
  b.classList.add('on');
  S.quick = b.getAttribute('data-q');
  var _ov = $('opsView'); if (_ov) _ov.classList.remove('f-open');
  updateFiltTxt();
  $('dates').hidden = (S.quick !== 'custom' && S.quick !== 'range');
  if (S.quick === 'custom') { $('d1').value = $('d1').value || today(); $('d2').hidden = true; }
  else if (S.quick === 'range') { $('d2').hidden = false; }
  if (S.quick === 'custom' || S.quick === 'range') {
    if (!$('d1').value) { $('d1').value = today(); $('d2').value = today(); }
    return;
  }
  S.key = ''; loadAll();
};
$('btnApply').onclick = function () {
  S.from = $('d1').value; S.to = (S.quick === 'custom') ? $('d1').value : $('d2').value;
  if (S.from > S.to) { var t = S.from; S.from = S.to; S.to = t; }
  var _ov2 = $('opsView'); if (_ov2) _ov2.classList.remove('f-open');
  updateFiltTxt();
  S.key = ''; loadAll();
};
$('acctSel').onchange = function () {
  ACCT = this.value;
  localStorage.setItem(LS_ACCT, ACCT);
  api('/api/accounts/active', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: ACCT }) })
    .then(function () { S.key = ''; loadState(); loadAll(); loadAccounts(); loadTodo(true); });
};
$('btnCfg').onclick = function () {
  $('cfgApi').value = API;
  $('cfgModal').hidden = false;
  loadAccounts(); loadState();
};
$('btnClose').onclick = function () { $('cfgModal').hidden = true; };
/* ★ 骑手管理（见文件末尾模块）：整屏覆盖，打开时按需拉 /api/hr */
$('btnHr').onclick = function () { hrOpen(); };
$('btnFin').onclick = function () { finOpen(); };
$('finClose').onclick = function () { finClose(); };
$('finSync').onclick = function () { finSync(); };
// ★ 元素可能不存在（旧 index.html 被缓存时）→ 必须判空，
//   否则顶层抛错会把后面所有按钮绑定全打断。
(function () {
  var pm = $('finPrevMonth');
  if (pm) pm.onclick = function () { finSetYm(ymShift(FIN.ym || ymNow(), -1), true); };
  var ymIn = $('finYm');
  if (!ymIn) return;
  ymIn.onchange = function (e) {
    if (!e.target.value) return;
    finSetYm(e.target.value, true);
  };
  ymIn.onclick = function (e) {
    // 某些桌面浏览器点一下才弹出月份面板
    try { if (e.target.showPicker) e.target.showPicker(); } catch (err) {}
  };
})();
$('finRule').onclick = function () { finRuleOpen(); };
$('finRuleClose').onclick = function () { finRuleClose(); };
$('btnSched').onclick = function () { schedOpen(); };
$('schedClose').onclick = function () { schedClose(); };
$('schedDate').onchange = function (e) {
  SCHED.date = e.target.value; SCHED.data = null; schedLoad();
};
function schedShiftDay(n) {
  var d = new Date(SCHED.date + 'T00:00:00');
  d.setDate(d.getDate() + n);
  SCHED.date = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' +
    ('0' + d.getDate()).slice(-2);
  $('schedDate').value = SCHED.date;
  SCHED.data = null;
  schedLoad();
}
$('schedPrev').onclick = function () { schedShiftDay(-1); };
$('schedNext').onclick = function () { schedShiftDay(1); };
$('schedRefresh').onclick = function () {
  if (SCHED.busy) return;
  SCHED.force = true;
  SCHED.data = null;
  schedLoad();
};
$('schedTabs').onclick = function (e) {
  var b = e.target.closest('button[data-st]');
  if (!b) return;
  SCHED.tab = b.getAttribute('data-st');
  Array.prototype.forEach.call($('schedTabs').querySelectorAll('button'), function (x) {
    x.classList.toggle('on', x === b);
  });
  SCHED.data = null;
  schedLoad();
};
$('btnAddUser').onclick = function () { boardUserAdd(); };
$('btnCfg').addEventListener('click', function () { setTimeout(boardUsersLoad, 300); });
$('finPlan').onclick = function () { finPlanOpen(); };
$('finPlanClose').onclick = function () { finPlanClose(); };
$('finPlanAdd').onclick = function () {
  finPlanCollect();
  FPLAN.plans.push({name: '', inPrice: 0, outPrice: 0, pickPrice: 0, sendPrice: 0, useHard: true});
  finPlanRender();
};
$('finPlanSave').onclick = function () { finPlanSave(); };

$('finBindDo').onclick = function () { finBindDo(false); };
$('finBindClear').onclick = function () { finBindDo(true); };
// ★ 全选 / 取消全选 合并成一个按钮：当前筛选结果全勾上时就变成「取消全选」
$('finBindAll').onclick = function () {
  var rows = finBindRows();
  var allSel = rows.length > 0 && rows.every(function (r) {
    return FPLAN.sel[String(r.knight_id || '')];
  });
  if (allSel) {
    FPLAN.sel = {};
  } else {
    rows.forEach(function (r) { FPLAN.sel[String(r.knight_id || '')] = 1; });
  }
  finBindRender();
};
['finBindDist', 'finBindNature', 'finBindOld'].forEach(function (id) {
  var el = $(id);
  if (el) el.onchange = finBindRender;
});
$('finBindKw').oninput = function () { finBindRender(); };
$('finRuleSave').onclick = function () { finRuleSave(); };
$('finRuleAdd').onclick = function () { finRuleAdd(); };
$('hrClose').onclick = function () { hrClose(); };
$('hrSync').onclick = function () { hrSync(); };
$('abnClose').onclick = function () { $('abnModal').hidden = true; };
$('vioClose').onclick = function () { $('vioModal').hidden = true; };
$('ordClose').onclick = function () { $('ordModal').hidden = true; };
$('ordModal').onclick = function (e) { if (e.target === this) this.hidden = true; };
$('vioModal').onclick = function (e) { if (e.target === this) this.hidden = true; };
$('abnModal').onclick = function (e) { if (e.target === this) this.hidden = true; };
/* ★ 2026-10-18：手机上「点了添加没反应」的兜底。
   真机反馈：号码明明填了，点按钮却提示"请填手机号和密码" —— 典型的
   「值还在输入法缓冲区 / 浏览器自动填充只画了字没写进 value」。
   这里 ① 用 input/change 事件把值实时同步到 ADD，按钮读不到 value 时回退用它；
        ② 点击前先 blur()，强制把输入法的候选内容上屏。 */
var ADD = {a: '', p: ''};
(function () {
  function bind(id, k) {
    var el = $(id);
    if (!el) return;
    ['input', 'change', 'blur'].forEach(function (ev) {
      el.addEventListener(ev, function () { ADD[k] = el.value; });
    });
  }
  bind('newAcc', 'a'); bind('newPwd', 'p');
})();
$('btnAdd').onclick = function () {
  var elA = $('newAcc'), elP = $('newPwd');
  if (elA) elA.blur();
  if (elP) elP.blur();
  var a = String((elA && elA.value) || ADD.a || '').trim();
  var p = String((elP && elP.value) || ADD.p || '');
  if (!a || !p) {
    $('cfgStatus').textContent = (!a ? '请填风神登录手机号' : '请填密码') +
      '（如果框里已经有字，点一下输入框再点按钮）';
    if (!a && elA) elA.focus(); else if (elP) elP.focus();
    return;
  }
  $('cfgStatus').textContent = '创建账号…';
  api('/api/accounts', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ account: a, password: p }) })
    .then(function () { ADD.p = ''; $('newPwd').value = ''; return loadAccounts(); })
    .then(function () {
      $('cfgStatus').textContent = '账号已保存，正在启动后端登录…';
      doLogin(a, p);
    })
    // ★ 2026-10-18：原来这里【没有 catch】—— 请求一失败（网关 502 / 会话过期 / 后端 500）
    //   整条 Promise 链静默断掉，界面上什么都不会变，看起来就是「点了按钮没反应」。
    .catch(function (e) {
      $('cfgStatus').textContent = '✗ 账号保存失败：' + ((e && e.message) || e);
    });
};
$('cfgSave').onclick = function () {
  API = $('cfgApi').value.trim();
  localStorage.setItem(LS_API, API);
  $('cfgStatus').textContent = '已保存';
  loadAccounts().then(loadState);
};
$('btnPw').onclick = function () {
  var n = $('pwNew').value;
  if (n.length < 8) { $('cfgStatus').textContent = '新密码至少 8 位'; return; }
  var old = prompt('请输入当前密码');
  if (old === null) return;
  api('/api/auth/password', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ oldPassword: old, newPassword: n }) })
    .then(function () { $('cfgStatus').textContent = '✓ 密码已修改'; $('pwNew').value = ''; })
    .catch(function (e) { $('cfgStatus').textContent = '✗ ' + e.message; });
};
$('btnLogout').onclick = function () {
  if (!confirm('退出登录？')) return;
  api('/api/auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    .catch(function () {}).then(function () {
      logoutLocal();
      try { FIN.data = null; SB.districts = []; } catch (e) {}
      try { localStorage.removeItem(LS_ACCT); } catch (e) {}
      $('lgPwd').value = '';
      showLogin(false);
      $('lgMsg').textContent = '已退出登录';
    });
};
$('btnPull2').onclick = function () { startPull($('pFrom').value || today(), $('pTo').value || today()); };

/* ★ 2026-11-26：有新数据提示条的按钮 —— 用户主动点了才更新 */
if ($('newDataBtn')) {
  $('newDataBtn').onclick = function () {
    clearNewData();
    loadAll();
    loadState();
  };
}
/* ★ 顶部「立即刷新」= 刷新【今日运单增量】，不是补历史日期。
 *   原来 btnPull 调的是 startPull() → /api/pull，那是"拉取页面"用的全量接口，
 *   点它不会触发今日增量同步（用户反馈"点击立即刷新目前不会更新"）。
 *   btnPull2 保留给拉取页面（那个确实是补指定日期区间）。 */
$('btnPull').onclick = function () {
  var r = computeRange();
  if (r[0] !== today()) {
    // 不是看今天 → 提示去拉取页面补该区间，避免"点了没反应"
    $('progText').textContent = '当前区间是 ' + r[0] +
      (r[0] === r[1] ? '' : ' ~ ' + r[1]) + '，今日增量刷新只针对今天；' +
      '补历史日期请用「拉取数据」';
    return;
  }
  requestRefresh(true);
};

$('capOk').onclick = function () {
  var code = $('capCode').value.trim();
  if (!code) return;
  $('capMsg').textContent = '提交中…';
  api('/api/login/captcha', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sid: LOGIN.sid, code: code, account: LOGIN.account }) })
    .then(function (j) {
      if (j.status === 'ok') {
        $('capModal').hidden = true; $('capCode').value = '';
        $('cfgStatus').textContent = '✓ 登录成功 · ' + (j.agencyName || '');
        return loadAccounts().then(function () { loadAll(); });
      }
      if (j.status === 'captcha') {
        $('capImg').src = 'data:' + (j.captchaMime || 'image/png') + ';base64,' + j.captcha;
        $('capMsg').textContent = '验证码不对，换一个再试';
        return;
      }
      $('capMsg').textContent = '✗ ' + (j.error || '失败');
    })
    .catch(function (e) { $('capMsg').textContent = '✗ ' + e.message; });
};
$('capCancel').onclick = function () {
  $('capModal').hidden = true;
  if (LOGIN.sid) api('/api/login/close', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sid: LOGIN.sid }) });
};

/* ── 启动 ─────────────────────────────────────────────────────────── */
(function init() {
  var p = new URLSearchParams(location.search);
  if (p.get('api') !== null) { API = p.get('api'); localStorage.setItem(LS_API, API); }
  if (p.get('from')) {
    S.quick = (p.get('to') && p.get('to') !== p.get('from')) ? 'range' : 'custom';
    S.from = p.get('from'); S.to = p.get('to') || p.get('from');
  }
  // ★★ 2026-12-05（用户「改为自动选择接口吧，根据测速」）：
  //   未登录时先并行测两条线路，另一条明显更快（<60% 耗时）就自动切过去并重载。
  //   · 已登录不自动切：CF 和直连是两套账号体系，token 不通用，切了就等于被踢下线。
  //   · 每次会话只自动选一次（sessionStorage 标记），避免来回 reload。
  //   调用点放在 showLogin() 里 —— 只有真正停在登录页时才选线，
  //   已登录（能进主界面）的用户不该被动切线路。
  // ★★ 2026-12-04（用户「cf后端你改坏了」）：
  //   CF 边缘偶发挂起（实测 8 次 /api/auth/state 里有 1 次 35 秒无响应），
  //   原来首屏必须先等这次探测成功才进主界面 → 一挂就卡在登录页，
  //   还弹「首次探测超时」，看着像后端坏了。
  //   现在：本地有 token + key 就直接进主界面，探测改成【后台静默校验】，
  //   真有会话过期，各业务请求的 401 会自己把用户退回登录页。
  if (TOKEN && APIKEY) {
    enterApp();
    api('/api/auth/state', { timeout: 12000 }).catch(function () { /* 静默 */ });
    return;
  }
  api('/api/auth/state', { timeout: 20000 }).then(function (j) {
    if (j.needSetup) return showLogin(true);
    if (!j.user) return showLogin(false);
    if (TOKEN && APIKEY) return enterApp();
    showLogin(false);
  }).catch(function (e) {
    // ★ 2026-11-17：这一步失败会让用户以为「密码不对」，其实只是首屏探测超时
    //   （服务器在境外，国内 5G 下 3~6 秒很常见，以前 7 秒上限经常踩线）。
    //   现在：文案说清楚 + 3 秒后自动重探一次，用户也可以直接点登录。
    showLogin(false);
    var msg = String((e && e.message) || e);
    var isTimeout = /abort|timeout|Failed to fetch|NetworkError/i.test(msg);
    $('lgMsg').textContent = isTimeout
      ? '首次探测超时（服务器在境外，网络慢时需要多等几秒）—— 正在自动重试…'
      : ('接口暂时连不上：' + msg + ' —— 请再点一次登录，或换个网络');
    if (isTimeout && !window.__stateRetried) {
      window.__stateRetried = 1;
      setTimeout(function () {
        api('/api/auth/state').then(function (j) {
          if (j.needSetup) return showLogin(true);
          if (!j.user) return showLogin(false);
          if (TOKEN && APIKEY) return enterApp();
          showLogin(false);
        }).catch(function (e2) {
          $('lgMsg').textContent = '接口连不上：' + String((e2 && e2.message) || e2) +
            ' —— 请检查网络后刷新页面';
        });
      }, 3000);
    }
  });
})();

/* ── 账号 ─────────────────────────────────────────────────────────── */
/* 自动重登需要验证码 → 弹窗（同一张图只弹一次，避免每次轮询都弹） */
function maybeCaptcha(a) {
  if (!a || a.status !== 'need_captcha' || !a.captchaB64) return;
  var sig = a.id + ':' + (a.captchaSid || '') + ':' + a.captchaB64.length;
  if (window.__capSig === sig) return;
  window.__capSig = sig;
  LOGIN.sid = a.captchaSid || null;
  LOGIN.account = a.account || '';
  $('capImg').src = 'data:' + (a.captchaMime || 'image/png') + ';base64,' + a.captchaB64;
  $('capMsg').textContent = '自动重登需要验证码（' + (a.accountMask || a.account || '') +
    '），请输入图中字符';
  $('capCode').value = '';
  $('capModal').hidden = false;
}

function loadAccounts() {
  return api('/api/accounts').then(function (j) {
    ACC = j;
    var sel = $('acctSel');
    if (!j.list.length) {
      sel.innerHTML = '<option value="">未配置风神账号</option>';
      $('acctState').textContent = '';
    } else {
      sel.innerHTML = j.list.map(function (a) {
        return '<option value="' + esc(a.id) + '"' + (a.id === j.active ? ' selected' : '') + '>' +
          esc(a.accountMask || a.account) + (a.agencyName ? ' · ' + esc(a.agencyName.slice(0, 8)) : '') + '</option>';
      }).join('');
      var act = j.list.filter(function (a) { return a.id === j.active; })[0];
      $('acctState').textContent = act ? (act.status === 'ok' ? '登录态 ✓' : '登录态 ✗') : '';
      // ★ 2026-12-15：把账号名记下来 —— 下次网络慢、账号列表还没回来时，
      //   顶栏胶囊不会先显示成「未配置账号」。
      try {
        if (act) localStorage.setItem('fs_acct_name', act.user || act.agencyName || act.accountMask || '');
      } catch (e) {}
    }
    if (j.active && ACCT !== j.active) { ACCT = j.active; localStorage.setItem(LS_ACCT, ACCT); }
    renderAcctList();
    updateChip();
    // ★ 2026-10-18：自动重登撞到验证码时，后端把图和 sid 存在账号记录里。
    //   这里发现 need_captcha 就自动弹窗 —— 不弹的话用户只知道「自动重登失败」，
    //   却没有任何地方能输验证码。
    (j.list || []).forEach(maybeCaptcha);
    return j;
  });
}

function doLogin(account, password, id) {
  if (!TOKEN || $('appView').hidden) { showLogin(false); return; }
  $('cfgStatus').textContent = '正在启动无头浏览器登录 ' +
    (account || id || '') + ' …（约 20-40 秒）';
  // ★ id 优先：账号卡片上的 account 是脱敏的（18*******56），拿它当账号会算出一个新 id
  api('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ account: account, password: password, id: id || '' }) })
    .then(function (j) {
      if (j.status === 'captcha') {
        // ★ 验证码只可能在「已登录看板 + 添加风神账号」时出现
        if (!TOKEN || document.getElementById('appView').hidden) {
          $('cfgStatus').textContent = '✗ 需要先登录看板';
          return;
        }
        LOGIN.sid = j.sid; LOGIN.account = account;
        // 只用内嵌 base64（图片 URL 需要额外放行，不安全）
        var mime = j.captchaMime || 'image/png';
        $('capImg').src = 'data:' + mime + ';base64,' + j.captcha;
        $('capMsg').textContent = j.tip || '';
        $('capModal').hidden = false;
        $('cfgStatus').textContent = '需要图形验证码';
        return;
      }
      if (j.status === 'ok') {
        $('cfgStatus').textContent = '✓ 登录成功 · ' + (j.agencyName || '') + ' · ' + (j.user || '');
        return loadAccounts().then(function () { loadAll(); });
      }
      $('cfgStatus').textContent = '✗ ' + (j.error || '登录失败');
    })
    .catch(function (e) { $('cfgStatus').textContent = '✗ ' + e.message; });
}

function renderAcctList() {
  if (!ACC.list.length) { $('acctList').innerHTML = '<div class="empty">还没有风神账号，下面添加一个</div>'; return; }
  $('acctList').innerHTML = ACC.list.map(function (a) {
    var on = a.id === ACC.active;
    return '<div class="acct-row' + (on ? ' on' : '') + '">' +
      '<div class="nm"><b>' + esc(a.accountMask) + '</b>' +
      '<div class="sub">' + (a.agencyName ? esc(a.agencyName) : '未取到代理商') +
      (a.user ? ' · ' + esc(a.user) : '') + ' · ' +
      (a.status === 'ok' ? '<span class="g">登录态✓</span>' : '<span class="r">未登录</span>') +
      // ★ 2026-10-18：没有存密码 = 自动重登这条链彻底断了（relogin 第一行就 return None）。
      //   必须让人一眼看到，否则只会看到「自动重登失败」却不知道为什么。
      (!a.hasPassword ? ' · <span class="r">没存密码，无法自动重登</span>' : '') + '</div></div>' +
      '<button class="mini" data-act="use" data-id="' + esc(a.id) + '">' + (on ? '当前' : '切换') + '</button>' +
      '<button class="mini" data-act="login" data-id="' + esc(a.id) + '">登录</button>' +
      '<button class="mini danger" data-act="del" data-id="' + esc(a.id) + '">删</button>' +
      '</div>';
  }).join('');
  Array.prototype.forEach.call($('acctList').querySelectorAll('button'), function (b) {
    b.onclick = function () {
      var act = b.getAttribute('data-act'), id = b.getAttribute('data-id');
      if (act === 'use') {
        api('/api/accounts/active', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: id }) })
          .then(function () {
            ACCT = id; localStorage.setItem(LS_ACCT, id);
            resetForAccount();     // ★ 完全隔离：先清空上一个账号的所有前端状态
            return loadAccounts();
          })
          .then(function () { loadAll(); });
      } else if (act === 'login') {
        var a = ACC.list.filter(function (x) { return x.id === id; })[0];
        // ★ 2026-10-18：从旧配置恢复出来的账号可能【没有密码】(hasPassword=false)，
        //   这时点「登录」后端必然回「缺少账号或密码」，白等 30 秒。
        //   直接引导去下面的新增表单重填一次，upsert 会命中同一个 id，cookie 不会丢。
        if (a && !a.hasPassword) {
          // ★ 2026-10-18：记录里没密码（账号文件被清空后恢复出来的），
          //   这里直接问一次密码 → 存进同一条记录 → 立刻登录。
          //   不用再去填下面那个表单（手机号是脱敏的，填错反而会新建一个账号）。
          var pw = prompt('请输入 ' + (a.accountMask || '该账号') + ' 的风神登录密码\n' +
                          '（保存后，以后 Cookie 掉了后台就能自动重登）');
          if (!pw) return;
          $('cfgStatus').textContent = '正在保存密码…';
          api('/api/accounts/password', { method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: a.id, password: pw }) })
            .then(function () { return loadAccounts(); })
            .then(function () { doLogin(a.account, pw, a.id); })
            .catch(function (e) {
              $('cfgStatus').textContent = '✗ 保存密码失败：' + ((e && e.message) || e);
            });
          return;
        }
        doLogin(a.account, null, a.id);
      } else if (act === 'del') {
        if (!confirm('删除该风神账号？')) return;
        api('/api/accounts/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: id }) })
          .then(function () { return loadAccounts(); }).then(function () { loadAll(); });
      }
    };
  });
}

/* ═══════════════════════════════════════════════════════════════════════════
   骑手管理模块（2026-10-14）
   ───────────────────────────────────────────────────────────────────────────
   两个数据源都在风神体系内，由后端 backend/hr.py 同步入库：
     ① 骑手名册 = 风神-成员管理（targetId 61068）
        → xtop.ryze.fs.knight.entry.listByPage（626 人；平台单批会返重复行，已去重）
     ② 三方人资招聘明细 = 人资综合服务-招聘数据看板（targetId 66628 → fearow #/fbi
        → Quark 报表 resourceId=1986382，近 12 个月）
        → 报表在 quark.alibaba.com，令牌一次性 + 取数 body 是 guid 编码，
          只能开浏览器渲染再点组件自带的「复制数据」（见 backend/hr_quark.py）

   接口：GET /api/hr?part=all|summary|staff|leads
        POST /api/hr/sync（后台线程跑，约 3~4 分钟）
   ═══════════════════════════════════════════════════════════════════════════ */
var HR = {tab: 'staff', busy: false, data: null,
          // ★ 名册默认看【在职】（用户指定）；下拉一改就立刻生效，不必再点「筛选」
          filt: {status: '1', dept: '', kw: ''},
          // 线索明细自己的筛选：entry='已入职'/'未入职'，onjob=只看目前在职
          lfilt: {entry: '', onjob: false, kw: ''}};

var HR_STATUS = {'1': '在职', '2': '已离职', '3': '待入职', '4': '已拒绝'};

function hrOpen() {
  var v = $('hrView');
  if (!v) return;
  var already = !v.hidden;
  v.hidden = false;
  if (!already) { lockBody(); uiPushLayer('hr'); }
  if (!HR.data) hrLoad(); else hrRender();
}
function hrClose(opts) { opts = opts || {}; var v = $('hrView'); if (!v || v.hidden) return; v.hidden = true; unlockBody(); if (!opts.fromPop) uiPopLayer('hr'); }

function hrNum(v, d) {
  if (v == null || v === '' || isNaN(v)) return '—';
  var n = Number(v);
  return Math.abs(n - Math.round(n)) < 1e-9 ? String(Math.round(n)) : n.toFixed(d == null ? 2 : d);
}
function hrPct(v) { return (v == null || v === '' || isNaN(v)) ? '—' : Number(v).toFixed(2) + '%'; }
function hrAgo(sec) {
  if (sec == null) return '未同步';
  if (sec < 90) return '刚刚';
  if (sec < 3600) return Math.round(sec / 60) + ' 分钟前';
  if (sec < 86400) return Math.round(sec / 3600) + ' 小时前';
  return Math.round(sec / 86400) + ' 天前';
}

var _hrSeq = 0;   // ★ 2026-11-13：切换账号时丢弃过期响应，避免旧公司的名册覆盖新公司
function hrLoad() {
  // ★ busy 只挡重复点击；换账号时 resetForAccount 会把 busy 清成 false，
  //   而这里用序号保证「后发的请求赢」，迟到的旧响应直接丢弃。
  if (HR.busy) return;
  HR.busy = true;
  var seq = ++_hrSeq;
  HR.leadsAll = null;
  $('hrState').textContent = '加载中…';
  // ★ 首次就带上名册的默认筛选（默认「在职」），否则拿回来的 626 行和下拉显示的
  //   「在职」对不上 —— 看起来又像筛选没生效。
  api('/api/hr?part=all' +
      '&status=' + encodeURIComponent(HR.filt.status) +
      '&dept=' + encodeURIComponent(HR.filt.dept) +
      '&kw=' + encodeURIComponent(HR.filt.kw) +
      '&acct=' + encodeURIComponent(ACCT || ''))
    .then(function (j) {
      if (seq !== _hrSeq) return;                // 过期响应，丢掉
      HR.busy = false;
      if (!j || j.ok === false) { $('hrState').textContent = '加载失败'; return; }
      HR.data = j;
      HR.leadsAll = j.leads || [];      // ★ 线索本地过滤的全量底表
      $('hrState').textContent = '';
      hrRender();
    })
    .catch(function (e) {
      if (seq !== _hrSeq) return;
      HR.busy = false;
      $('hrState').textContent = '加载失败：' + e;
    });
}

function hrSync() {
  if (HR.busy) return;
  HR.busy = true;
  $('hrState').textContent = '已触发同步（名册 + 招聘明细，约 3~4 分钟）…';
  api('/api/hr/sync', {method: 'POST', headers: {'Content-Type': 'application/json'},
                       body: JSON.stringify({acct: ACCT || ''})})
    .then(function () {
      setTimeout(function () { HR.busy = false; $('hrState').textContent = ''; hrLoad(); }, 200000);
    })
    .catch(function (e) { HR.busy = false; $('hrState').textContent = '同步触发失败：' + e; });
}

function hrRender() {
  var d = HR.data || {};
  var s = d.summary || {}, m = d.month || {};
  // ★ 顶部卡片统一按【本月】口径（用户 2026-10-15 指定）。
  //   「N天有效留存数」= 有效留存天数 >= N 的累计人数（已用线索明细逐条验证：
  //    >=7 → 19、>=15 → 16，与报表的 7天/15天有效留存数完全一致）；
  //   「入职满N天数」是【在职天数】口径（不要求达标），两者不能并列，
  //   并列会看成"7天留存 < 15天留存"。
  var cards = [
    ['在职骑手', hrNum(s.onJob), '人', '名册总数 ' + hrNum(s.total) + ' 人（含已离职）'],
    ['本月入职', hrNum(s.joinedThisMonth), '人',
     '本月离职 ' + hrNum(s.leftThisMonth) + ' 人' +
     (d.leave ? '（近30天自离 ' + hrNum(d.leave.selfQuit) + ' 人）' : '') +
     ' · 三方入职 ' + hrNum(m.hires) +
     ' 人 · 离职骑手 ' + hrNum(s.leftTotal) + ' 人'],
    ['本月线索', hrNum(m.leads), '条',
     '三方人资 · 面试 ' + hrNum(m.interviews) + ' · 入职 ' + hrNum(m.hires)],
    // ★ 口径提示（2026-10-17）：这个「全渠道入职」来自【招聘报表】（Quark），
    //   统计的是走招聘系统归档到该月的入职；上面「本月入职」来自【HR 名册】
    //   （entry_time 落在本月的人，含直接到站报名/复职/站间调动）。
    //   两个数天然对不上（实测 17 vs 21），不写清楚会被当成数据错了。
    ['三方入职占比', hrPct(m.hireRatio), '',
     '全渠道入职 ' + hrNum(m.hiresAll) + ' 人（招聘系统口径）'],
    ['7天有效留存', hrNum(m.r7), '人',
     '7天留存率 ' + hrPct(m.r7Rate) + ' · 15天有效留存 ' + hrNum(m.r15) +
     '（' + hrPct(m.r15Rate) + '）']
    // ★ 「线索明细 N 条」这张卡删掉了（用户 2026-10-15）：上面的「本月线索」
    //   已经是同一个月的条数，两张卡说的是同一件事。
  ];
  $('hrCards').innerHTML = cards.map(function (c) {
    return '<div class="hr-card"><div class="hr-k">' + esc(c[0]) + '</div>' +
           '<div class="hr-v">' + esc(c[1]) + '<span class="hr-u">' + esc(c[2]) + '</span></div>' +
           '<div class="hr-s">' + esc(c[3]) + '</div></div>';
  }).join('');

  var sy = d.sync || {}, rec = d.recruit || {};
  var rng = (rec.months && rec.months.length) ? rec.months[0] : {};
  $('hrMeta').innerHTML = '名册同步：' + hrAgo(sy.staff && sy.staff.ageSec) +
    (sy.staff && sy.staff.msg ? ' <span class="r">' + esc(sy.staff.msg) + '</span>' : '') +
    ' · 招聘明细同步：' + hrAgo(sy.recruit && sy.recruit.ageSec) +
    ' · 离职名单同步：' + hrAgo(sy.leave && sy.leave.ageSec) +
    (sy.leave && sy.leave.msg ? ' <span class="r">' + esc(sy.leave.msg) + '</span>' : '') +
    (rng.rangeFrom ? ' · 明细区间 ' + esc(rng.rangeFrom) + '~' + esc(rng.rangeTo) +
      '（卡片=本月）' : '') +
    (sy.recruit && sy.recruit.msg ? ' <span class="r">' + esc(sy.recruit.msg) + '</span>' : '');

  hrRenderTab();
}

function hrSwitch(tab) {
  HR.tab = tab;
  Array.prototype.forEach.call($('hrTabs').querySelectorAll('button'), function (b) {
    b.className = b.getAttribute('data-t') === tab ? 'on' : '';
  });
  hrRenderTab();
}

function hrRenderTab() {
  var d = HR.data || {};
  if (HR.tab === 'staff') return hrRenderStaff(d);
  if (HR.tab === 'recruit') return hrRenderRecruit(d);
  return hrRenderLeads(d);
}

/* ── 名册 ─────────────────────────────────────────────────────────────── */
function hrRenderStaff(d) {
  var sites = d.sites || [];
  var opts = ['<option value="">全部站点（' + hrNum((d.summary || {}).total) + ' 人）</option>']
    .concat(sites.map(function (x) {
      return '<option value="' + esc(x.deptId) + '"' +
        (String(HR.filt.dept) === String(x.deptId) ? ' selected' : '') + '>' +
        esc(x.deptName) + '（在职 ' + x.onJob + ' / 共 ' + x.n + '）</option>';
    }));
  var st = HR.filt.status;
  var stSel = ['all', '1', '2'].map(function (v) {
    var lbl = v === 'all' ? '全部状态' : (HR_STATUS[v] || v);
    return '<option value="' + v + '"' + (st === v ? ' selected' : '') + '>' + lbl + '</option>';
  }).join('');

  $('hrBody').innerHTML =
    '<div class="hr-filter">' +
      '<select id="hrSt">' + stSel + '</select>' +
      '<select id="hrDep">' + opts.join('') + '</select>' +
      '<input id="hrKw" placeholder="姓名 / 手机 / 站点" value="' + esc(HR.filt.kw) + '">' +
      '<button id="hrGo" class="hr-btn">筛选</button>' +
      '<span class="hint" id="hrSMsg">显示 <b>' + hrNum((d.staff || []).length) + '</b> 人</span>' +
    '</div>' +
    '<div class="daily-wrap"><table class="hr-tbl"><thead><tr>' +
      '<th>姓名</th><th>手机</th><th>属性</th><th>状态</th><th>站点</th><th>入职时间</th><th>离职时间</th><th>身份证</th>' +
    '</tr></thead><tbody>' +
    (d.staff || []).map(function (x) {
      var cls = x.workStatus === 1 ? '' : ' class="hr-off"';
      return '<tr' + cls + '><td>' + esc(x.name) + '</td><td>' + esc(x.mobile) + '</td>' +
        '<td>' + (x.workType === 0 ? '全职' : x.workType === 1 ? '兼职' : '—') + '</td>' +
        '<td>' + esc(HR_STATUS[String(x.workStatus)] || x.workStatus) + '</td>' +
        '<td>' + esc(x.deptName) + '</td>' +
        '<td>' + esc((x.entryTime || '').slice(0, 16)) + '</td>' +
        '<td>' + esc((x.leaveTime || '').slice(0, 16) || '—') + '</td>' +
        '<td class="hr-dim">' + esc(x.idNumber) + '</td></tr>';
    }).join('') +
    '</tbody></table></div>';

  // ★ 改成【改一下就生效】：原来必须先点「筛选」，下拉选了没反应，看起来就像筛选坏了。
  var stEl = $('hrSt'), dpEl = $('hrDep'), kwEl = $('hrKw');
  function hrApplyStaff() {
    HR.filt.status = stEl.value;
    HR.filt.dept = dpEl.value;
    HR.filt.kw = (kwEl.value || '').trim();
    hrFilterStaff();
  }
  stEl.onchange = hrApplyStaff;
  dpEl.onchange = hrApplyStaff;
  var kwT = null;
  kwEl.oninput = function () { clearTimeout(kwT); kwT = setTimeout(hrApplyStaff, 400); };
  $('hrGo').onclick = hrApplyStaff;
}

function hrFilterStaff() {
  var q = '/api/hr?part=staff&status=' + encodeURIComponent(HR.filt.status) +
          '&dept=' + encodeURIComponent(HR.filt.dept) +
          '&kw=' + encodeURIComponent(HR.filt.kw) + '&limit=2000' +
          '&acct=' + encodeURIComponent(ACCT || '');
  // ★ 反馈写在筛选条里（#hrSMsg）—— 原来写在页面最顶部的 #hrState，
  //   用户滚到表格下面点「筛选」，出错/加载中都看不见，就像按钮没反应。
  var msg = $('hrSMsg');
  if (msg) msg.textContent = '筛选中…';
  $('hrState').textContent = '筛选中…';
  api(q).then(function (j) {
    HR.data.staff = (j && j.staff) || [];
    $('hrState').textContent = '';
    hrRenderStaff(HR.data);
  }).catch(function (e) {
    $('hrState').textContent = '';
    if ($('hrSMsg')) $('hrSMsg').textContent = '筛选失败：' + e;
  });
}

/* ── 三方人资（复刻插件 workforce.js「三方人资监控」）────────────────────
   数据：/api/hr3（后端 hr3.py 从「招募缺口管理 → 线索结果明细」拉带
        headHunterCompanyName 的结算批次，再左连成员管理 / 运单）
   口径与插件一致：一行 = 一个结算批次（骑手 × 结算月），人数类按骑手去重；
        已结算 = 归因状态「成功/结算完成」且金额 > 0；待确认 = 「待确认」；
        结算达标门槛默认 16 天（可改），待结算单价默认 2500 元/人（可改）。 */
var HR3 = {data: null, busy: false, at: 0, target: 16, price: 2500,
           filt: {company: '', risk: '', kw: ''}};

var HR3_RISK = {
  postLeave7:    {t: '结算后≤7天离职', c: '#dc2626'},
  postLeave:     {t: '结算后离职',     c: '#f97316'},
  leftUnsettled: {t: '离职未结算',     c: '#dc2626'},
  pending7:      {t: '待结算达标',     c: '#f59e0b'},
  reachedOn:     {t: '已达标未结算',   c: '#2563eb'},
  near5:         {t: '即将达标',       c: '#0891b2'}
};
var HR3_RANK = ['postLeave7', 'postLeave', 'leftUnsettled', 'pending7', 'reachedOn', 'near5'];

function hr3CfgLoad() {
  try {
    var t = Number(localStorage.getItem('fs_hr3_target'));
    if (t >= 1 && t <= 90) HR3.target = Math.round(t);
    var p = Number(localStorage.getItem('fs_hr3_price'));
    if (p >= 1) HR3.price = Math.round(p);
  } catch (e) { /* 偏好损坏用默认 */ }
}

function hr3Load(force) {
  if (HR3.busy) return;
  hr3CfgLoad();
  HR3.busy = true;
  var box = $('hrBody');
  if (box) box.innerHTML = '<div class="hint">正在取三方人资数据…</div>';
  api('/api/hr3?target=' + HR3.target + '&price=' + HR3.price).then(function (j) {
    HR3.busy = false;
    HR3.at = Date.now();
    if (!j || !j.ok) {
      if ($('hrBody')) $('hrBody').innerHTML =
        '<div class="hint r">取数失败：' + esc((j && j.error) || '未知错误') + '</div>';
      return;
    }
    HR3.data = j;
    if (HR3.filt.company && !(j.summary || []).some(function (s) {
      return s.company === HR3.filt.company; })) HR3.filt.company = '';
    hr3Paint();
  }).catch(function (e) {
    HR3.busy = false;
    if ($('hrBody')) $('hrBody').innerHTML =
      '<div class="hint r">取数失败：' + esc(e && e.message ? e.message : e) + '</div>';
  });
}

function hr3Money(v) {
  if (v == null || v === '' || isNaN(v)) return '—';
  var n = Number(v);
  return n >= 10000 ? '¥' + (n / 10000).toFixed(2) + '万' : '¥' + n.toFixed(0);
}

function hr3SetTarget(v) {
  var n = Math.round(Number(v) || 0);
  if (n < 1 || n > 90) { alert('结算标准要 1~90 天'); hr3Paint(); return; }
  HR3.target = n;
  try { localStorage.setItem('fs_hr3_target', n); } catch (e) {}
  hr3Load(true);
}
function hr3SetPrice(v) {
  var n = Math.round(Number(v) || 0);
  if (n < 1 || n > 100000) { alert('待结算单价要 1~100000 元'); hr3Paint(); return; }
  HR3.price = n;
  try { localStorage.setItem('fs_hr3_price', n); } catch (e) {}
  hr3Load(true);
}
function hr3Sync() {
  if (HR3.busy) return;
  HR3.busy = true;
  if ($('hrBody')) $('hrBody').innerHTML = '<div class="hint">正在从平台重新拉取线索（约 2~5 秒）…</div>';
  api('/api/hr3/sync', {method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({})}).then(function (j) {
    HR3.busy = false;
    if (!j || !j.ok) {
      alert('同步失败：' + ((j && j.error) || '未知错误'));
      hr3Load(true);
      return;
    }
    hr3Load(true);
  }).catch(function (e) { HR3.busy = false; alert('同步失败：' + (e.message || e)); });
}

function hr3PickCompany(v) { HR3.filt.company = v; hr3Paint(); }
function hr3PickRisk(v) { HR3.filt.risk = v; hr3Paint(); }
function hr3Kw(v) { HR3.filt.kw = String(v || '').trim(); hr3Paint(); }

function hr3Paint() {
  var d = HR3.data || {};
  var rows = (d.rows || []).slice();
  var sum = d.summary || [];
  var tot = d.total || {};
  var meta = d.meta || {};
  var cards = d.cards || [];
  var f = HR3.filt;

  // 明细排序：先按预警等级，再按结算金额 / 达标天数
  rows.sort(function (a, b) {
    var ra = a.risk ? HR3_RANK.indexOf(a.risk) + 1 : 99;
    var rb = b.risk ? HR3_RANK.indexOf(b.risk) + 1 : 99;
    if (ra !== rb) return ra - rb;
    if ((b.settle_amount || 0) !== (a.settle_amount || 0)) return (b.settle_amount || 0) - (a.settle_amount || 0);
    return (b.days || 0) - (a.days || 0);
  });
  var kw = f.kw.toLowerCase();
  var show = rows.filter(function (r) {
    if (f.company && r.company !== f.company) return false;
    if (f.risk && r.risk !== f.risk) return false;
    if (kw && (String(r.knight_name) + ' ' + String(r.mobile) + ' ' + String(r.team_name))
        .toLowerCase().indexOf(kw) < 0) return false;
    return true;
  });

  var cardHtml = '<div class="hr-cards" style="grid-template-columns:repeat(3,minmax(0,1fr))">' +
    cards.map(function (c) {
    return '<div class="card"><div class="k">' + esc(c.h) + '</div>' +
      '<div class="v">' + hrNum(c.v) + '</div></div>';
  }).join('') + '</div>';

  var bar = '<div class="hint" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:8px">' +
    '<span>结算标准 <input id="hr3Target" type="number" min="1" max="90" value="' + HR3.target +
      '" style="width:58px;padding:3px 6px;border-radius:6px;border:1px solid var(--line,#30363d);background:transparent;color:inherit" ' +
      'onchange="hr3SetTarget(this.value)"> 天</span>' +
    '<span>待结算单价 <input id="hr3Price" type="number" min="1" value="' + HR3.price +
      '" style="width:74px;padding:3px 6px;border-radius:6px;border:1px solid var(--line,#30363d);background:transparent;color:inherit" ' +
      'onchange="hr3SetPrice(this.value)"> 元/人</span>' +
    '<select onchange="hr3PickCompany(this.value)" style="padding:3px 6px;border-radius:6px;border:1px solid var(--line,#30363d);background:transparent;color:inherit">' +
      '<option value="">全部人资商</option>' + sum.map(function (s) {
        return '<option value="' + esc(s.company) + '"' + (f.company === s.company ? ' selected' : '') + '>' +
          esc(s.company) + '</option>'; }).join('') + '</select>' +
    '<select onchange="hr3PickRisk(this.value)" style="padding:3px 6px;border-radius:6px;border:1px solid var(--line,#30363d);background:transparent;color:inherit">' +
      '<option value="">全部预警</option>' + HR3_RANK.map(function (k) {
        return '<option value="' + k + '"' + (f.risk === k ? ' selected' : '') + '>' + HR3_RISK[k].t + '</option>';
      }).join('') + '</select>' +
    '<input placeholder="骑手 / 手机 / 站点" value="' + esc(f.kw) + '" oninput="hr3Kw(this.value)" ' +
      'style="width:130px;padding:3px 8px;border-radius:6px;border:1px solid var(--line,#30363d);background:transparent;color:inherit">' +
    '<button class="hr-btn" onclick="hr3Sync()">从平台同步</button>' +
    '<span style="color:var(--sub)">数据 ' + hrAgo(meta.ageSec) + ' · ' + hrNum(meta.n) + ' 条 / ' +
      hrNum(meta.riders) + ' 人</span></div>';

  var COLS = [
    ['人资商', 'company'], ['推荐', 'rec'], ['入职', 'join'], ['离职', 'left'],
    ['在职', 'onJob'], ['离职率', 'leaveRate'], ['已结算人数', 'settledCount'],
    ['结算金额', 'settleAmount'], ['总订单量', 'orders'], ['单均招募成本', 'avgCost'],
    ['已结算单均成本', 'settledCost'], ['待确认人数', 'pendingCount'],
    ['待确认≥7天', 'pending7'], ['待确认订单', 'pendingOrders'],
    ['待结算预估', 'pendingEstimate'], ['待结算单均成本', 'pendingCost'],
    ['结算后离职', 'postLeave'], ['其中≤7天', 'postLeave7'],
    ['离职未结算', 'leftUnsettled'], ['已达标未结算', 'reachedOn']
  ];
  var MONEY = {settleAmount: 1, avgCost: 1, settledCost: 1, pendingEstimate: 1, pendingCost: 1};
  var RISKY = {postLeave: 1, postLeave7: 1, leftUnsettled: 1};

  function sumCell(s, k) {
    var v = s[k];
    if (k === 'company') return esc(v);       // 第一列是名字，不能走数字格式化
    if (k === 'leaveRate') return hrPct(v);
    if (MONEY[k]) return hr3Money(v);
    return hrNum(v);
  }
  var sumTbl = '<div class="daily-wrap"><table class="hr-tbl"><thead><tr>' +
    COLS.map(function (c) { return '<th>' + c[0] + '</th>'; }).join('') +
    '</tr></thead><tbody>' +
    sum.map(function (s) {
      return '<tr>' + COLS.map(function (c, i) {
        var risky = RISKY[c[1]] && s[c[1]] > 0;
        var st = [];
        if (!i) st.push('color:inherit', 'font-weight:600');
        if (risky) st.push('color:#dc2626', 'font-weight:600');
        return '<td' + (st.length ? ' style="' + st.join(';') + '"' : '') + '>' +
          sumCell(s, c[1]) + '</td>';
      }).join('') + '</tr>';
    }).join('') +
    (sum.length ? '<tr class="hr-total"><td>合计</td>' + COLS.slice(1).map(function (c) {
      return '<td>' + sumCell(tot, c[1]) + '</td>'; }).join('') + '</tr>' : '') +
    '</tbody></table></div>';

  var DCOLS = ['人资商', '站点', '骑手', '是否在职', '剩余达标天数', '结算预警',
               '结算金额', '结算月', '入职', '离职', '首跑', '达标天数', '达标单量',
               'T-3', 'T-2', 'T-1'];
  function riderCell(r) {
    var nm = r.knight_name || r.mobile || ('#' + r.knight_id);
    if (r.mobile && r.mobile.indexOf('*') < 0) {
      return '<a href="tel:' + esc(r.mobile) + '" style="color:inherit;text-decoration:none;border-bottom:1px dotted currentColor">' +
        esc(nm) + '</a>';
    }
    return esc(nm);
  }
  var detTbl = '<div class="daily-wrap"><table class="hr-tbl"><thead><tr>' +
    DCOLS.map(function (h) { return '<th>' + h + '</th>'; }).join('') +
    '</tr></thead><tbody>' +
    show.map(function (r) {
      var rk = HR3_RISK[r.risk];
      return '<tr' + (r.on_job === '否' ? ' class="hr-off"' : '') + '>' +
        '<td style="color:inherit">' + esc(r.company) + '</td>' +
        '<td>' + esc(r.team_name || '—') + '</td>' +
        '<td>' + riderCell(r) + '</td>' +
        '<td>' + (r.on_job === '—' ? '<span class="hr-dim">—</span>' : esc(r.on_job)) + '</td>' +
        '<td>' + (r.reached ? '<span style="color:#16a34a">已达标</span>' : hrNum(r.remain)) + '</td>' +
        '<td>' + (rk ? '<i style="font-style:normal;color:' + rk.c + ';font-weight:600">' +
          esc(r.risk_text || rk.t) + '</i>' : '<span class="hr-dim">—</span>') + '</td>' +
        '<td>' + (r.settle_amount > 0 ? hr3Money(r.settle_amount) : '—') + '</td>' +
        '<td>' + esc(r.month || '') + '</td>' +
        '<td>' + esc(r.entry || '—') + '</td>' +
        '<td>' + esc(r.leave || '—') + '</td>' +
        '<td>' + esc(r.first_run || '—') + '</td>' +
        '<td>' + hrNum(r.days) + '</td><td>' + hrNum(r.finish_orders) + '</td>' +
        '<td>' + hrNum(r.t3) + '</td><td>' + hrNum(r.t2) + '</td><td>' + hrNum(r.t1) + '</td>' +
        '</tr>';
    }).join('') +
    (show.length ? '' : '<tr><td colspan="' + DCOLS.length + '" class="hr-dim">没有符合条件的记录</td></tr>') +
    '</tbody></table></div>';

  // 旧的「按月招聘留存」（招聘数据看板）保留在折叠区
  var ms = ((d.recruit || {}).months) || [];
  var oldHtml = '';
  if (ms.length) {
    var agg = ms.filter(function (m) { return m.ym === ''; });
    var mrows = ms.filter(function (m) { return m.ym !== ''; });
    oldHtml = '<details style="margin-top:16px"><summary style="cursor:pointer;color:var(--sub)">' +
      '按月招聘留存（招聘数据看板 · 近 12 个月）</summary>' +
      (agg.length ? '<div class="hint">区间合计：线索 ' + hrNum(agg[0].leads) + ' · 面试 ' +
        hrNum(agg[0].interviews) + ' · 入职 ' + hrNum(agg[0].hires) + ' · 7天留存 ' +
        hrNum(agg[0].r7) + ' · 15天留存 ' + hrNum(agg[0].r15) + '</div>' : '') +
      '<div class="daily-wrap"><table class="hr-tbl"><thead><tr><th>年月</th><th>站点</th><th>线索</th>' +
      '<th>面试</th><th>入职</th><th>结算率</th><th>7天留存</th><th>15天留存</th></tr></thead><tbody>' +
      mrows.map(function (m) {
        return '<tr><td>' + esc(m.ym) + '</td><td>' + esc(m.siteName || m.siteId) + '</td><td>' +
          hrNum(m.leads) + '</td><td>' + hrNum(m.interviews) + '</td><td>' + hrNum(m.hires) +
          '</td><td>' + hrPct(m.settleRate) + '</td><td>' + hrNum(m.r7) + '</td><td>' +
          hrNum(m.r15) + '</td></tr>';
      }).join('') + '</tbody></table></div></details>';
  }

  $('hrBody').innerHTML =
    '<div class="hint">一行 = 一个结算批次（骑手 × 结算月），人数按骑手去重。' +
    '已结算 = 归因状态「成功 / 结算完成」且金额 &gt; 0；状态成功但金额 0 的算「确认不达标」，' +
    '不当结算后离职。门槛 ' + HR3.target + ' 天、单价 ' + HR3.price + ' 元/人可在上面改。</div>' +
    cardHtml + bar + sumTbl +
    '<h4 style="margin:16px 0 6px;font-size:14px">明细（' + show.length + ' 条，按风险排序）</h4>' +
    detTbl + oldHtml;
}

/* ── 三方人资月维度（招聘数据看板 · 旧表，仅保留渲染入口）──────────────── */
function hrRenderRecruit(d) {
  if (!HR3.data) { hr3Load(); return; }
  HR3.data.recruit = d.recruit;   // 旧按月表复用同一次 /api/hr 的数据
  hr3Paint();
}

/* ── 线索明细 ─────────────────────────────────────────────────────────── */
function hrRenderLeads(d) {
  // ★ 线索明细是「全量小表」（近12个月 46 条），直接【本地过滤】——
  //   原先前端每次都发一次 /api/hr?part=leads 再重渲染，只要那次请求慢/失败
  //   （错误又只写在页面最顶部的 #hrState，滚到表格时根本看不见），
  //   用户看到的就是「筛选按钮不能用」。本地过滤是同步的，不可能失败。
  if (!HR.leadsAll) HR.leadsAll = d.leads || [];
  var all = HR.leadsAll;
  var s = d.leadSummary || {};
  var f = HR.lfilt;
  var ls = all.filter(function (x) {
    if (f.onjob && !x.onJob) return false;
    if (!f.onjob && f.entry && x.entryStatus !== f.entry) return false;
    if (f.kw) {
      var blob = (x.riderName || '') + '|' + (x.humanName || '') + '|' + (x.leadId || '');
      if (blob.indexOf(f.kw) < 0) return false;
    }
    return true;
  });
  var cur = f.onjob ? 'onjob' : (f.entry || '');
  var opts = [
    ['', '全部（' + hrNum(s.total) + '）'],
    ['已入职', '已入职（' + hrNum(s.hired) + '）'],
    ['未入职', '未入职（' + hrNum(s.notHired) + '）'],
    ['onjob', '目前在职（' + hrNum(s.onJob) + '）']
  ].map(function (o) {
    return '<option value="' + esc(o[0]) + '"' + (cur === o[0] ? ' selected' : '') + '>' +
      esc(o[1]) + '</option>';
  }).join('');

  $('hrBody').innerHTML =
    '<div class="hr-filter">' +
      '<select id="hrLE">' + opts + '</select>' +
      '<input id="hrLK" placeholder="骑手 / 人资商 / 线索id" value="' + esc(f.kw) + '">' +
      '<button id="hrLG" class="hr-btn">筛选</button>' +
      '<span class="hint" id="hrLMsg">显示 <b>' + hrNum(ls.length) + '</b> 条 · ' +
      '按<b>有效留存天数正序</b>（— 等无数据排最后）</span>' +
    '</div>' +
    '<div class="daily-wrap"><table class="hr-tbl"><thead><tr>' +
      '<th>线索日期</th><th>骑手</th><th>是否在职</th><th>人资商</th><th>面试状态</th>' +
      '<th>入职状态</th><th>入职时间</th><th>有效留存天数</th><th>总完单数</th><th>推送站点</th>' +
    '</tr></thead><tbody>' +
    ls.map(function (x) {
      var onJob = x.onJob ? '<span class="g">在职</span>' : (x.entryStatus === '已入职'
        ? '<span class="r">已离职</span>' : '—');
      return '<tr><td>' + esc(x.leadDate) + '</td><td>' + esc(x.riderName) + '</td>' +
        '<td>' + onJob + '</td><td>' + esc(x.humanName) + '</td>' +
        '<td>' + esc(x.interviewStatus) + '</td>' +
        '<td>' + esc(x.entryStatus) + '</td>' +
        '<td>' + esc((x.entryAt || '').slice(0, 16) || '—') + '</td>' +
        '<td>' + esc(x.remainDays || '—') + '</td><td>' + esc(x.ordersTotal || '—') + '</td>' +
        '<td>' + esc(x.pushSiteName || '') + '</td></tr>';
    }).join('') +
    '</tbody></table></div>' +
    (ls.length ? '' : '<div class="hint">没有符合条件的线索。</div>');

  var el = $('hrLE'), kwEl = $('hrLK'), btn = $('hrLG');
  // ★ 改一下就生效：下拉直接触发；关键词按 500ms 防抖；回车也立刻查。
  //   「筛选」按钮保留，且一定要能点（.hr-btn 放大了触控区域）。
  function hrApplyLeads() {
    var v = el.value;
    HR.lfilt.onjob = (v === 'onjob');
    HR.lfilt.entry = (v === 'onjob' ? '' : v);
    HR.lfilt.kw = (kwEl.value || '').replace(/^\s+|\s+$/g, '');
    hrRenderLeads(HR.data || {});      // 纯本地，同步完成
  }
  if (el) el.onchange = hrApplyLeads;
  if (kwEl) {
    kwEl.onkeydown = function (e) {
      if (e.key === 'Enter' || e.keyCode === 13) { hrApplyLeads(); return false; }
    };
    var t = null;
    kwEl.oninput = function () { clearTimeout(t); t = setTimeout(hrApplyLeads, 500); };
  }
  if (btn) btn.onclick = hrApplyLeads;
}


/* ═══════════════════════════════════════════════════════════════════════════
   财务模块（2026-10-22）
   ───────────────────────────────────────────────────────────────────────────
   数据源：风神「财务管理 → 骑手账单管家」的 xTop 接口
     xtop.lpd.price.mng.zsSalaryBillQueryFs.pageQuerySalaryBill
   后端 backend/finance.py 每天 09:00 由 cron 导出最新月份入库，
   前端点「导出」= POST /api/fin/sync 手动再抓一次。
   三个维度：整商 / 商圈片 / 骑手。
═══════════════════════════════════════════════════════════════════════════ */
var FIN = {tab: 'agency', data: null, busy: false, kw: '', ym: ''};

/* ★ 2026-12-02（用户要求）：账单月份 —— 默认本月，可手动选，带「上一月」快捷键 */
function ymNow() {
  var d = new Date();
  return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2);
}
function ymShift(ym, n) {
  var p = String(ym || ymNow()).split('-');
  var y = parseInt(p[0], 10), m = parseInt(p[1], 10) + n;
  y += Math.floor((m - 1) / 12);
  m = ((m - 1) % 12 + 12) % 12 + 1;
  return y + '-' + ('0' + m).slice(-2);
}
function finSetYm(ym, reload) {
  FIN.ym = ym || ymNow();
  var el = $('finYm');
  if (el && el.value !== FIN.ym) el.value = FIN.ym;
  if (reload) { FIN.data = null; finLoad(); }
}

function finOpen() {
  var v = $('finView');
  if (!v) return;
  var already = !v.hidden;
  v.hidden = false;
  if (!already) { lockBody(); uiPushLayer('fin'); }
  if (!FIN.ym) finSetYm(ymNow(), false);   // 默认本月
  if (!FIN.data) finLoad(); else finRender();
}
function finClose(opts) { opts = opts || {}; var v = $('finView'); if (!v || v.hidden) return; v.hidden = true; unlockBody(); if (!opts.fromPop) uiPopLayer('fin'); }

function finMoney(v) {
  if (v == null || isNaN(v)) return '—';
  return Number(v).toLocaleString('zh-CN', {minimumFractionDigits: 2, maximumFractionDigits: 2});
}

/* 单均统一保留 3 位小数 */
function finMoney3(v) {
  if (v == null || isNaN(v)) return '—';
  return Number(v).toLocaleString('zh-CN',
    {minimumFractionDigits: 3, maximumFractionDigits: 3});
}

function finLoad() {
  if (FIN.busy) return;
  FIN.busy = true;
  $('finState').textContent = '加载中…';
  api('/api/fin?acct=' + encodeURIComponent(ACCT || '') +
      (FIN.ym ? '&ym=' + encodeURIComponent(FIN.ym) : ''))
    .then(function (j) {
      FIN.busy = false;
      if (!j || j.ok === false) {
        // ★ 2026-12-02：切到没有数据的月份时，把旧表格清掉再提示，
        //   否则会以为「11 月的人怎么跑到 10 月了」
        FIN.data = null;
        $('finState').textContent = '';
        $('finMeta').textContent = '';
        $('finCards').innerHTML = '';
        $('finBody').innerHTML = '<div class="empty">' + esc(FIN.ym || '该月') +
          ' 还没有账单数据' + (j && j.error ? '（' + esc(j.error) + '）' : '') +
          '，点右上角「导出」从风神拉一次</div>';
        return;
      }
      FIN.data = j;
      $('finState').textContent = '';
      finRender();
    })
    .catch(function (e) {
      FIN.busy = false;
      $('finState').textContent = '加载失败：' + ((e && e.message) || e);
    });
}

/* ══ 扣款方案 ══════════════════════════════════════════════════════════
   ★ 2026-10-24 v2（用户要求）：绑定维度是【商圈片 × 骑手类型】组合，
   两边都可以多选；都不选 = 全部骑手。
   一档 = 一组维度 + 9 类违规单价。骑手命中多档时：
     限定维度越多越优先（商圈片+类型 > 只限一个 > 都不限），同级别后配的赢。
   ★ 没配单价 = 不扣款（0），不会用任何默认值。 */
var FRULE = {tiers: [], vios: [], districts: [], loaded: false, busy: false};

function finRuleOpen() {
  $('finRuleView').hidden = false;
  lockBody();
  // 事件委托：卡片是动态渲染的，绑在容器上一次即可（幂等）
  $('finRuleForm').onclick = function (ev) {
    var t = ev.target;
    var b = (t && t.closest) ? t.closest('[data-act]') : null;
    if (!b) return;
    var act = b.getAttribute('data-act');
    var i = parseInt(b.getAttribute('data-i'), 10);
    if (act === 'del') finRuleDel(i);
    else if (act === 'tog') finRuleToggle(i, b.getAttribute('data-kind'), b.getAttribute('data-v'));
  };
  if (!FRULE.loaded) finRuleLoad(); else finRuleRender();
}

function finRuleClose() {
  $('finRuleView').hidden = true;
  unlockBody();
}

function finRuleLoad() {
  $('finRuleMeta').textContent = '加载中…';
  var ds = ((FIN.data && FIN.data.districts) || []).map(function (d) {
    return {id: String(d.id || ''), name: d.name || '未匹配商圈片', riders: d.riders || 0};
  });
  api('/api/fin/rules?acct=' + encodeURIComponent(ACCT || ''))
    .then(function (j) {
      if (!j || j.ok === false) {
        $('finRuleMeta').textContent = (j && j.error) || '加载失败';
        return;
      }
      FRULE.tiers = (j.tiers || []).map(function (t) {
        return {id: t.id, districts: t.districts || [], natures: t.natures || [],
                prices: t.prices || {}, insurance: t.insurance || 0};
      });
      FRULE.vios = j.vios || [];
      FRULE.districts = ds;
      FRULE.loaded = true;
      $('finRuleMeta').textContent = '单价留空或 0 = 该类不扣款。改完点右上角「保存」。';
      finRuleRender();
    })
    .catch(function (e) {
      $('finRuleMeta').textContent = '加载失败：' + ((e && e.message) || e);
    });
}

/* 把界面上已输入的单价收回到 FRULE（重渲染前必调，否则输入会丢） */
function finRuleCollect() {
  var cards = document.querySelectorAll('#finRuleForm .fr-card');
  for (var i = 0; i < cards.length; i++) {
    var t = FRULE.tiers[i];
    if (!t) continue;
    t.prices = t.prices || {};
    var ins = cards[i].querySelectorAll('.fr-price');
    for (var k = 0; k < ins.length; k++) {
      var vio = ins[k].getAttribute('data-vio');
      var v = parseFloat(ins[k].value);
      if (vio === '__insurance') {
        t.insurance = (!isNaN(v) && v > 0) ? v : 0;
        continue;
      }
      if (!isNaN(v) && v > 0) t.prices[vio] = v; else delete t.prices[vio];
    }
  }
}

function finRuleRender() {
  var box = $('finRuleForm');
  if (!FRULE.tiers.length) {
    box.innerHTML = '<div class="empty">还没有配任何档。点右上角「+ 新增一档」开始；' +
      '如果所有骑手一个标准，就加一档、两个都不选、直接填单价。</div>';
    return;
  }
  var dOpts = [['', '全部商圈片']].concat(FRULE.districts.map(function (d) {
    // 商圈片名去掉「福州仓山区」这类前缀，chip 才不会挤成一列
    var nm = String(d.name || '').replace(/^.*?区/, '') || d.name;
    return [d.id, nm + (d.riders ? '（' + hrNum(d.riders) + '）' : '')];
  }));
  var nOpts = [['', '全部类型'], ['全职', '全职'], ['兼职', '兼职']];

  function chips(kind, idx, vals, opts) {
    return opts.map(function (o) {
      var on = o[0] === '' ? (!vals.length) : (vals.indexOf(o[0]) >= 0);
      return '<button class="chip' + (on ? ' on' : '') + '" data-act="tog" data-kind="' + kind +
        '" data-i="' + idx + '" data-v="' + esc(o[0]) + '">' + esc(o[1]) + '</button>';
    }).join('');
  }

  box.innerHTML = FRULE.tiers.map(function (t, i) {
    var prices = t.prices || {};
    return '<div class="fr-card">' +
      '<div class="fr-card-hd"><span>第 ' + (i + 1) + ' 档</span>' +
        '<button class="hr-btn" data-act="del" data-i="' + i + '">删除</button></div>' +
      '<div class="fr-row"><span class="fr-lab">商圈片</span>' +
        chips('districts', i, t.districts || [], dOpts) + '</div>' +
      '<div class="fr-row"><span class="fr-lab">骑手类型</span>' +
        chips('natures', i, t.natures || [], nOpts) + '</div>' +
      '<div class="daily-wrap"><table class="hr-tbl" style="margin-top:6px"><thead><tr>' +
        '<th>违规类型</th><th>单价（元 / 单）</th></tr></thead><tbody>' +
        FRULE.vios.map(function (v) {
          var p = prices[v.key];
          return '<tr><td>' + esc(v.label) + '</td><td>' +
            '<input class="lb-in fr-price" data-vio="' + v.key + '" inputmode="decimal" ' +
            'value="' + (p == null ? '' : p) + '" placeholder="0"></td></tr>';
        }).join('') +
        // ★ 2026-10-24（用户要求）：保险按【出勤天数】扣，不是按单
        '<tr><td>保险<span class="hint">（元 / 天）</span></td><td>' +
          '<input class="lb-in fr-price" data-vio="__insurance" inputmode="decimal" ' +
          'value="' + (t.insurance ? t.insurance : '') + '" placeholder="0"></td></tr>' +
        '</tbody></table></div>' +
      '</div>';
  }).join('');
}

function finRuleAdd() {
  finRuleCollect();
  FRULE.tiers.push({districts: [], natures: [], prices: {}, insurance: 0});
  finRuleRender();
}

function finRuleToggle(i, kind, val) {
  finRuleCollect();
  var t = FRULE.tiers[i];
  if (!t) return;
  var arr = t[kind] || (t[kind] = []);
  if (val === '') {
    t[kind] = [];                       // 「全部」= 清空
  } else {
    var at = arr.indexOf(val);
    if (at >= 0) arr.splice(at, 1); else arr.push(val);
  }
  finRuleRender();
}

function finRuleDel(i) {
  finRuleCollect();
  FRULE.tiers.splice(i, 1);
  finRuleRender();
}

function finRuleSave() {
  if (FRULE.busy) return;
  finRuleCollect();
  // 只提交有内容的档（价格全空且维度全空的不存）
  var tiers = FRULE.tiers.map(function (t) {
    return {districts: t.districts || [], natures: t.natures || [],
            prices: t.prices || {}, insurance: t.insurance || 0};
  }).filter(function (t) {
    var hasPrice = false;
    Object.keys(t.prices || {}).forEach(function (k) { if (t.prices[k] > 0) hasPrice = true; });
    return hasPrice || t.insurance > 0 ||
           (t.districts || []).length || (t.natures || []).length;
  });

  FRULE.busy = true;
  $('finRuleMeta').textContent = '保存中…';
  api('/api/fin/rules', {method: 'POST', headers: {'Content-Type': 'application/json'},
                         body: JSON.stringify({acct: ACCT || '', tiers: tiers})})
    .then(function (j) {
      FRULE.busy = false;
      if (!j || j.ok === false) {
        $('finRuleMeta').textContent = (j && j.error) || '保存失败';
        return;
      }
      $('finRuleMeta').textContent = '已保存 ' + (j.saved || 0) + ' 档，正在重算扣款…';
      FRULE.loaded = false;
      FIN.data = null;
      api('/api/fin?acct=' + encodeURIComponent(ACCT || ''))
        .then(function (d) {
          if (d && d.ok !== false) { FIN.data = d; finRender(); }
          $('finRuleMeta').textContent = '已保存 ' + (j.saved || 0) + ' 档。';
          finRuleLoad();
        });
    })
    .catch(function (e) {
      FRULE.busy = false;
      $('finRuleMeta').textContent = '保存失败：' + ((e && e.message) || e);
    });
}

/* ══ 薪资方案 ══════════════════════════════════════════════════════════
   ★ 2026-10-24（用户要求）：手动配 4 个单价，绑到骑手后按方案重算薪资。
     基础薪资 = 排班内单量 × 排班内单价 + 排班外单量 × 排班外单价
     一口价   = 取分离单量 × 取分离单价 + 送分离单量 × 送分离单价
     跑单奖励 / 长期激励 / 活动收入 → 0；推荐奖励不变；
     难度奖励 → 勾了「用系统难度奖励」就保留原值，否则 0。 */
var FPLAN = {plans: [], ym: '', busy: false, sel: {}, loaded: false, open: {}};

function finPlanOpen() {
  $('finPlanView').hidden = false;
  lockBody();
  if (!FIN.data || !FIN.data.ym) {
    $('finPlanMeta').textContent = '加载财务数据…';
    api('/api/fin?acct=' + encodeURIComponent(ACCT || '')).then(function (d) {
      if (d && d.ok !== false) FIN.data = d;
      finPlanLoad();
    }).catch(function () { finPlanLoad(); });
    return;
  }
  $('finPlanForm').onclick = function (ev) {
    var t = ev.target, b = (t && t.closest) ? t.closest('[data-pp]') : null;
    if (!b) return;
    var i = parseInt(b.getAttribute('data-i'), 10);
    var act = b.getAttribute('data-pp');
    if (act === 'del') {
      finPlanCollect();
      var t0 = FPLAN.plans[i];
      if (t0 && t0.bound) {
        var msg = '「' + (t0.name || ('方案 ' + (i + 1))) + '」已绑定 ' + t0.bound +
          ' 名骑手。\n\n删除后这些骑手的绑定会一并解除，薪资恢复成系统账单口径。\n\n确定删除？';
        if (!window.confirm(msg)) return;
      }
      FPLAN.plans.splice(i, 1);
      FPLAN.open = {};
      finPlanRender();
    } else if (act === 'toggle') {
      finPlanCollect();
      var key = finPlanKey(FPLAN.plans[i], i);
      if (FPLAN.open[key]) delete FPLAN.open[key]; else FPLAN.open[key] = 1;
      finPlanRender();
    }
  };
  $('finBindList').onchange = function (ev) {
    var cb = ev.target;
    if (cb && cb.getAttribute && cb.getAttribute('data-kid')) {
      var kid = cb.getAttribute('data-kid');
      if (cb.checked) FPLAN.sel[kid] = 1; else delete FPLAN.sel[kid];
      finBindMsg();
    }
  };
  finPlanLoad();
}

function finPlanClose() {
  $('finPlanView').hidden = true;
  unlockBody();
}

function finPlanLoad() {
  FPLAN.ym = (FIN.data && FIN.data.ym) || '';
  $('finPlanMeta').textContent = '加载中…';
  api('/api/fin/plans?acct=' + encodeURIComponent(ACCT || '') +
      '&ym=' + encodeURIComponent(FPLAN.ym))
    .then(function (j) {
      if (!j || j.ok === false) {
        $('finPlanMeta').textContent = (j && j.error) || '加载失败';
        return;
      }
      FPLAN.plans = (j.plans || []).map(function (x) { return x; });
      FPLAN.loaded = true;
      FPLAN.open = {};
      fn__bindFiltersOnce.done = 0;
      FPLAN.sel = {};
      $('finPlanMeta').textContent = '改完点右上角「保存」；绑定按账单月份生效（当前 ' +
        (FPLAN.ym || '未选') + '）。';
      finPlanRender();
      finBindRender();
    })
    .catch(function (e) {
      $('finPlanMeta').textContent = '加载失败：' + ((e && e.message) || e);
    });
}

function finPlanCollect() {
  var cards = document.querySelectorAll('#finPlanForm .fr-card');
  for (var i = 0; i < cards.length; i++) {
    // ★ 折叠的卡片没有输入框，跳过（否则会把已保存方案的名称/单价清空，
    //   保存时被 filter 掉 —— 这就是「只能保存一个方案」的根因）
    var nameEl = cards[i].querySelector('.fp-name');
    if (!nameEl) continue;
    var idx = cards[i].getAttribute('data-idx');
    var t = FPLAN.plans[idx == null ? i : parseInt(idx, 10)];
    if (!t) continue;
    t.name = nameEl.value || '';
    ['inPrice', 'outPrice', 'pickPrice', 'sendPrice'].forEach(function (k) {
      var el = cards[i].querySelector('[data-pk="' + k + '"]');
      if (el) {
        var v = parseFloat(el.value);
        t[k] = isNaN(v) ? 0 : v;
      }
    });
    var uh = cards[i].querySelector('[data-pk="useHard"]');
    if (uh) t.useHard = uh.checked;
  }
}

function finPlanKey(t, i) { return t.id ? 'p' + t.id : 'n' + i; }

function finPriceTxt(t) {
  return '排班内 ' + hrNum(t.inPrice || 0) + ' / 排班外 ' + hrNum(t.outPrice || 0) +
    ' / 取分离 ' + hrNum(t.pickPrice || 0) + ' / 送分离 ' + hrNum(t.sendPrice || 0);
}

function finPlanRender() {
  var box = $('finPlanForm');
  if (!FPLAN.plans.length) {
    box.innerHTML = '<div class="empty">还没有薪资方案。点右上角「+ 新增方案」，' +
      '填好 4 个单价保存后，再在下面把骑手绑上去。</div>';
    return;
  }
  box.innerHTML = FPLAN.plans.map(function (t, i) {
    var key = finPlanKey(t, i);
    // ★ 已保存的方案默认折叠（新增的展开编辑）
    var open = !!FPLAN.open[key] || !t.id;
    if (!open) {
      return '<div class="fr-card fp-fold" data-idx="' + i + '">' +
        '<div class="fr-card-hd">' +
          '<div class="fp-sum"><b>' + esc(t.name || ('方案 ' + (i + 1))) + '</b>' +
            '<span class="hint">' + finPriceTxt(t) + (t.useHard ? '' : ' · 难度归0') +
            (t.bound ? ' · 已绑 ' + hrNum(t.bound) + ' 人' : '') + '</span></div>' +
          '<div class="fp-acts">' +
            '<button class="hr-btn" data-pp="toggle" data-i="' + i + '">展开</button>' +
            '<button class="hr-btn" data-pp="del" data-i="' + i + '">删除</button>' +
          '</div>' +
        '</div></div>';
    }
    return '<div class="fr-card" data-idx="' + i + '">' +
      '<div class="fr-card-hd">' +
        '<span>方案 ' + (i + 1) + (t.id ? '（已保存）' : '（未保存）') + '</span>' +
        '<div class="fp-acts">' +
          (t.id ? '<button class="hr-btn" data-pp="toggle" data-i="' + i + '">收起</button>' : '') +
          '<button class="hr-btn" data-pp="del" data-i="' + i + '">删除</button>' +
        '</div></div>' +
      '<div class="fr-row"><span class="fr-lab">方案名称</span>' +
        '<input class="lb-in fp-name" value="' + esc(t.name || '') +
        '" placeholder="如：全职A档" style="min-width:180px"></div>' +
      '<div class="daily-wrap"><table class="hr-tbl"><thead><tr>' +
        '<th>项目</th><th>单价（元 / 单）</th></tr></thead><tbody>' +
        finPlanRow('排班内单价', 'inPrice', t.inPrice) +
        finPlanRow('排班外单价', 'outPrice', t.outPrice) +
        finPlanRow('取分离单价', 'pickPrice', t.pickPrice) +
        finPlanRow('送分离单价', 'sendPrice', t.sendPrice) +
        '</tbody></table></div>' +
      '<div class="fr-row" style="margin-top:10px">' +
        '<label class="hint" style="display:flex;gap:6px;align-items:center">' +
        '<input type="checkbox" data-pk="useHard"' + (t.useHard ? ' checked' : '') + '>' +
        '难度奖励用系统账单（不勾则难度奖励归 0）</label></div>' +
      (t.bound ? '<div class="hint">已绑定 ' + hrNum(t.bound) + ' 人</div>' : '') +
      '</div>';
  }).join('');
}

function finPlanRow(label, key, val) {
  return '<tr><td>' + label + '</td><td>' +
    '<input class="lb-in fr-price" data-pk="' + key + '" inputmode="decimal" ' +
    'value="' + (val == null || val === 0 ? '' : val) + '" placeholder="0"></td></tr>';
}

/* ── 绑定区 ───────────────────────────────────────────────────────── */
function finBindFilters() {
  // 保留当前选择，重建 option 后恢复
  var keep = {dist: '', nat: '', old: '', plan: ''};
  ['finBindDist', 'finBindNature', 'finBindOld', 'finBindPlan'].forEach(function (id, k) {
    var el = $(id);
    if (el) keep[['dist', 'nat', 'old', 'plan'][k]] = el.value;
  });
  var d = (FIN.data && FIN.data.districts) || [];
  $('finBindDist').innerHTML = '<option value="">全部商圈片</option>' +
    d.map(function (x) {
      return '<option value="' + esc(String(x.id || '')) + '">' + esc(x.name || '') + '</option>';
    }).join('');
  $('finBindNature').innerHTML = '<option value="">全部属性</option>' +
    '<option value="全职">全职</option><option value="兼职">兼职</option>' +
    '<option value="__none">未匹配</option>';
  $('finBindOld').innerHTML = '<option value="">全部方案</option>' +
    '<option value="__none">未绑定方案</option>' +
    FPLAN.plans.map(function (p_) {
      return '<option value="' + p_.id + '">' + esc(p_.name || ('方案' + p_.id)) + '</option>';
    }).join('');
  $('finBindPlan').innerHTML = FPLAN.plans.length
    ? FPLAN.plans.filter(function (p_) { return p_.id; }).map(function (p_) {
        return '<option value="' + p_.id + '">' + esc(p_.name || ('方案' + p_.id)) + '</option>';
      }).join('') || '<option value="">（先保存方案）</option>'
    : '<option value="">（先新增方案）</option>';
  // ★ 恢复选择 + 重绑事件（innerHTML 重建后原来的 onchange 会丢）
  [['finBindDist', keep.dist], ['finBindNature', keep.nat],
   ['finBindOld', keep.old], ['finBindPlan', keep.plan]].forEach(function (kv) {
    var el = $(kv[0]);
    if (!el) return;
    if (kv[1]) {
      var ok = false;
      for (var j = 0; j < el.options.length; j++) {
        if (el.options[j].value === kv[1]) { ok = true; break; }
      }
      if (ok) el.value = kv[1];
    }
    el.onchange = finBindRender;   // 每次重建都重绑
  });
}

function finBindRows() {
  var rs = (FIN.data && FIN.data.riders) || [];
  var dist = $('finBindDist').value;
  var nat = $('finBindNature').value;
  var old = $('finBindOld').value;
  var kw = ($('finBindKw').value || '').trim();
  return rs.filter(function (r) {
    if (dist && String(r.district_id || '') !== dist) return false;
    if (nat === '__none') { if (r.nature) return false; }
    else if (nat && r.nature !== nat) return false;
    if (old === '__none') { if (r.planId) return false; }
    else if (old && String(r.planId || '') !== old) return false;
    if (kw) {
      var hay = (r.knight_name || '') + ' ' + (r.knight_id || '') + ' ' + (r.team_name || '');
      if (hay.indexOf(kw) < 0) return false;
    }
    return true;
  });
}

function fn__bindFiltersOnce() {
  if (!fn__bindFiltersOnce.done) {
    fn__bindFiltersOnce.done = 1;
    finBindFilters();
  }
}

function finBindMsg() {
  var n = Object.keys(FPLAN.sel).length;
  $('finBindMsg').textContent = '已选 ' + n + ' 人';
  // 当前筛选结果是否已全选 → 决定按钮文案
  var rows = finBindRows();
  var allSel = rows.length > 0 && rows.every(function (r) {
    return FPLAN.sel[String(r.knight_id || '')];
  });
  var btn = $('finBindAll');
  if (btn) btn.textContent = allSel ? '取消全选' : '全选筛选结果';
}

function finBindRender() {
  fn__bindFiltersOnce();
  var rows = finBindRows();
  $('finBindList').innerHTML = rows.length
    ? '<div class="daily-wrap"><table class="hr-tbl"><thead><tr>' +
      '<th style="width:40px">选</th><th>骑手</th><th>站点</th><th>属性</th>' +
      '<th>账单中方案</th><th>现方案</th>' +
      '</tr></thead><tbody>' +
      rows.map(function (r) {
        var kid = String(r.knight_id || '');
        return '<tr><td><input type="checkbox" data-kid="' + esc(kid) + '"' +
          (FPLAN.sel[kid] ? ' checked' : '') + '></td>' +
          '<td>' + esc(r.knight_name || '') + '</td>' +
          '<td class="hr-dim">' + esc(r.team_name || '') + '</td>' +
          '<td>' + esc(r.nature || '—') + '</td>' +
          '<td>' + esc(r.baseRuleName || '—') +
            (r.baseRuleId ? '<span class="hr-dim" style="font-size:11px"> ·' + r.baseRuleId + '</span>' : '') +
          '</td>' +
          '<td>' + (r.planName ? esc(r.planName) : '<span class="hr-dim">未绑定</span>') + '</td></tr>';
      }).join('') + '</tbody></table></div>'
    : '<div class="empty">没有符合条件的骑手</div>';
  finBindMsg();
}

function finPlanSave() {
  if (FPLAN.busy) return;
  finPlanCollect();
  var plans = FPLAN.plans.filter(function (t) { return (t.name || '').trim(); });
  if (!plans.length) { $('finPlanMeta').textContent = '至少填一个方案名称'; return; }
  FPLAN.busy = true;
  $('finPlanMeta').textContent = '保存中…';
  api('/api/fin/plans', {method: 'POST', headers: {'Content-Type': 'application/json'},
                         body: JSON.stringify({acct: ACCT || '', plans: plans})})
    .then(function (j) {
      FPLAN.busy = false;
      if (!j || j.ok === false) {
        $('finPlanMeta').textContent = (j && j.error) || '保存失败';
        return;
      }
      $('finPlanMeta').textContent = '已保存 ' + (j.saved || 0) + ' 个方案';
      FIN.data = null;
      api('/api/fin?acct=' + encodeURIComponent(ACCT || '')).then(function (d) {
        if (d && d.ok !== false) { FIN.data = d; finRender(); }
        finPlanLoad();
      });
    })
    .catch(function (e) {
      FPLAN.busy = false;
      $('finPlanMeta').textContent = '保存失败：' + ((e && e.message) || e);
    });
}

function finBindDo(unbind) {
  if (FPLAN.busy) return;
  var ids = Object.keys(FPLAN.sel);
  if (!ids.length) { $('finBindMsg').textContent = '先勾选骑手'; return; }
  var planId = $('finBindPlan').value;
  if (!unbind && !planId) { $('finBindMsg').textContent = '先选方案'; return; }
  FPLAN.busy = true;
  $('finBindMsg').textContent = '提交中…';
  api('/api/fin/plans/bind', {method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({acct: ACCT || '', ym: FPLAN.ym, planId: planId,
                            knightIds: ids, unbind: !!unbind})})
    .then(function (j) {
      FPLAN.busy = false;
      if (!j || j.ok === false) {
        $('finBindMsg').textContent = (j && j.error) || '失败';
        return;
      }
      FPLAN.sel = {};
      FIN.data = null;
      api('/api/fin?acct=' + encodeURIComponent(ACCT || '')).then(function (d) {
        if (d && d.ok !== false) { FIN.data = d; finRender(); }
        finPlanLoad();
      });
    })
    .catch(function (e) {
      FPLAN.busy = false;
      $('finBindMsg').textContent = '失败：' + ((e && e.message) || e);
    });
}


/* ══ 看板账号管理（后台多账号）══════════════════════════════════════
   ★ 2026-11-01（用户要求）：后台能新增账号密码，多个账号都能登录看板。
   服务端 config.json 的 users 列表；只有管理员能增删。 */
function boardUsersRender(users, me) {
  var box = $('userList');
  if (!box) return;
  box.innerHTML = (users || []).map(function (u) {
    var isMe = u.user === me;
    return '<div class="acct-item">' +
      '<div class="acct-name">' + esc(u.user) +
        (u.admin ? ' <span class="tag">管理员</span>' : '') +
        (isMe ? ' <span class="tag">当前</span>' : '') + '</div>' +
      '<div class="acct-acts">' +
        (isMe ? '' : '<button class="mini" data-del="' + esc(u.user) + '">删除</button>') +
      '</div></div>';
  }).join('') || '<div class="sub">还没有账号</div>';
  box.onclick = function (ev) {
    var t = ev.target, b = t && t.closest ? t.closest('[data-del]') : null;
    if (!b) return;
    var name = b.getAttribute('data-del');
    if (!confirm('删除账号「' + name + '」后它就不能再登录了，确定？')) return;
    api('/api/auth/users', {method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({op: 'delete', username: name})})
      .then(function (j) {
        if (!j || j.ok === false) { $('userMsg').textContent = (j && j.error) || '删除失败'; return; }
        $('userMsg').textContent = '已删除';
        boardUsersRender(j.users, me);
      })
      .catch(function (e) { $('userMsg').textContent = '删除失败：' + ((e && e.message) || e); });
  };
}

function boardUsersLoad() {
  api('/api/auth/users', {method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({op: 'list'})})
    .then(function (j) {
      if (!j || j.ok === false) {
        var m0 = $('userMsg');
        if (m0) m0.textContent = (j && j.error) || '读取账号失败';
        return;
      }
      // ★ 2026-11-01（用户要求）：只有管理员能管理账号，子账号整块隐藏
      var sec = document.getElementById('userAdminSec');
      var isAdmin = (j.isAdmin === true) || (j.me === 'hubiqi');
      if (sec && !isAdmin) { sec.hidden = true; return; }
      if (sec) sec.hidden = false;
      boardUsersRender(j.users, j.me);
    })
    .catch(function (e) {
      var m = $('userMsg'); if (m) m.textContent = '读取账号失败：' + ((e && e.message) || e);
    });
}

function boardUserAdd() {
  var u = ($('newUserName').value || '').trim();
  var p = $('newUserPw').value || '';
  if (u.length < 3) { $('userMsg').textContent = '账号至少 3 位'; return; }
  if (p.length < 6) { $('userMsg').textContent = '密码至少 6 位'; return; }
  $('userMsg').textContent = '提交中…';
  api('/api/auth/users', {method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({op: 'add', username: u, password: p})})
    .then(function (j) {
      if (!j || j.ok === false) { $('userMsg').textContent = (j && j.error) || '新增失败'; return; }
      $('userMsg').textContent = '已新增 ' + u;
      $('newUserName').value = ''; $('newUserPw').value = '';
      boardUsersRender(j.users, USER);
    })
    .catch(function (e) { $('userMsg').textContent = '新增失败：' + ((e && e.message) || e); });
}


/* ══ 排班模块 ══════════════════════════════════════════════════════════
   ★ 2026-11-04（用户要求）：排班详情 + 出勤达成，都可选日期。
   数据来自 xtop.fs.special.schedule.listSchedule / listScheduleStatistics。 */
var SCHED = { tab: 'matrix', date: '', level: 'district', busy: false, data: null };

function schedOpen() {
  $('schedView').hidden = false;
  lockBody();
  if (!SCHED.date) {
    var t = new Date();
    SCHED.date = t.getFullYear() + '-' + ('0' + (t.getMonth() + 1)).slice(-2) + '-' +
      ('0' + t.getDate()).slice(-2);
  }
  $('schedDate').value = SCHED.date;
  schedLoad();
}

function schedClose() {
  $('schedView').hidden = true;
  unlockBody();
}

function schedLoad() {
  if (SCHED.busy) return;
  SCHED.busy = true;
  var t0 = Date.now();
  // ★ 2026-12-02：出勤达成已是独立数据源（出勤统计明细导出），不再借用矩阵
  var _ty = SCHED.tab;
  var uq = '/api/schedule?type=' + _ty + '&date=' + encodeURIComponent(SCHED.date) +
      '&acct=' + encodeURIComponent(ACCT || '');
  if (SCHED.tab === 'matrix' || SCHED.tab === 'attend') uq += '&level=' + SCHED.level;
  // ★ 2026-11-06：排班详情走 UB 考核口径（一次全公司，不用逐站）
  if (SCHED.tab === 'detail') uq += '&real=1';
  // ★ 2026-11-06（用户要求）：默认只读服务器缓存；只有点 ↻ 才重新拉平台
  if (SCHED.force) uq += '&refresh=1';
  var _ms = SCHED.force ? '正在从平台重新拉取…（可能要 1~2 分钟）' : '加载中（读缓存，通常 1 秒）…';
  $('schedBody').innerHTML = '<div class="empty">' + _ms + '</div>';
  // 排班要遍历所有站点，单站要 2~4 秒，矩阵还要再拉一次明细 → 给足 120 秒
  api(uq, { timeout: 180000 })
    .then(function (j) {
      SCHED.busy = false;
      SCHED.force = false;
      if (!j || j.ok === false) {
        $('schedBody').innerHTML = '<div class="empty">' + esc((j && j.error) || '加载失败') + '</div>';
        return;
      }
      SCHED.data = j;
      SCHED.lastMs = Date.now() - t0;
      if (SCHED.tab === 'detail') schedRenderDetail(j, Date.now() - t0);
      else if (SCHED.tab === 'matrix') schedRenderMatrix(j, Date.now() - t0);
      else schedRenderAttend(j, Date.now() - t0);
    })
    .catch(function (e) {
      SCHED.busy = false;
      SCHED.force = false;
      $('schedBody').innerHTML = '<div class="empty">加载失败：' + esc((e && e.message) || e) + '</div>';
    });
}

function schedRenderDetail(j, ms) {
  var c = j.count || {};
  var head = '<div class="card" style="margin-bottom:12px">' +
    '<div style="display:flex;gap:14px;flex-wrap:wrap">' +
      '<div style="flex:1 1 70px"><div class="hint">日期</div><b>' + esc(j.date) + '</b></div>' +
      '<div style="flex:1 1 70px"><div class="hint">已排班</div><b style="color:#1f6feb">' + (c.on || 0) + '</b></div>' +
      '<div style="flex:1 1 70px"><div class="hint">休息</div><b>' + (c.off || 0) + '</b></div>' +
      '<div style="flex:1 1 70px"><div class="hint">未排班</div><b style="color:#b3372c">' + (c.none || 0) + '</b></div>' +
      '<div style="flex:1 1 70px"><div class="hint">合计</div><b>' + (j.riders || []).length + ' 人</b></div>' +
      '<div style="flex:0 0 auto;align-self:flex-end" class="hint">' + (ms / 1000).toFixed(1) + 's</div>' +
    '</div></div>';

  var byTeam = {};
  (j.riders || []).forEach(function (r) {
    (byTeam[r.team] = byTeam[r.team] || []).push(r);
  });
  var body = Object.keys(byTeam).map(function (tm) {
    var list = byTeam[tm];
    var on = list.filter(function (x) { return x.status === 2; }).length;
    return '<div class="card" style="margin-bottom:12px">' +
      '<div class="card-head" style="margin-bottom:6px">' +
        '<b>' + esc(tm) + '</b>' +
        '<span class="hint">' + list.length + ' 人 · 已排 ' + on + '</span></div>' +
      '<div class="daily-wrap"><table class="hr-tbl"><thead><tr>' +
        '<th>骑手</th><th>状态</th><th>班次</th></tr></thead><tbody>' +
      list.map(function (r) {
        var cls = r.status === 2 ? '' : (r.status === 1 ? 'hr-dim' : '');
        var sh = (r.shifts || []).map(function (x) {
          return esc(x.name) + (x.start ? ' ' + x.start + '-' + x.end : '');
        }).join('、') || '—';
        return '<tr class="' + cls + '"><td>' + esc(r.name) + '</td>' +
          '<td>' + esc(r.statusName) + '</td><td class="hint">' + sh + '</td></tr>';
      }).join('') + '</tbody></table></div></div>';
  }).join('');
  var errTip = (j.errors && j.errors.length)
    ? '<div class="hint" style="color:#b3372c;padding:0 2px 8px">⚠ ' +
      j.errors.length + ' 个站点取数失败（' + esc(j.errors.slice(0, 2).join('；')) +
      '），表格里缺这些站</div>'
    : '';
  $('schedBody').innerHTML = head + errTip +
    (body || '<div class="empty">当天没有排班记录</div>');
}

function schedSfxCell(v, sub) {
  if (v === null || v === undefined) return '<td class="mx-c"><div class="mx-r mx-gray">—</div></td>';
  var c = v >= 100 ? 'mx-up' : (v >= 90 ? 'mx-mid' : 'mx-down');
  return '<td class="mx-c"><div class="mx-r ' + c + '">' + v.toFixed(1) + '%</div>' +
    (sub ? '<div class="mx-f">' + sub + '</div>' : '') + '</td>';
}

function schedToggleGap() {
  SCHED.onlyGap = !SCHED.onlyGap;
  if (SCHED.data) {
    var m = SCHED.tab === 'attend' ? 'attend' : undefined;
    schedRenderMatrix(SCHED.data, SCHED.lastMs || 0, m);
  }
}

function schedRenderMatrix(j, ms, mode) {
  var cols = j.cols || [];
  var rows = (j.rows || []).slice();
  var tot = j.total || null;
  if (!rows.length) {
    $('schedBody').innerHTML = '<div class="empty">这一天没有排班数据</div>';
    return;
  }

  var isAttend = (mode === 'attend');

  /* ★ 2026-12-10（用户「排班帮我优化下」）：
     矩阵原来按站点固定顺序排，哪站最缺人要靠眼睛一个个格子找。
     现在每行先算「全天缺口合计」，按缺口【从大到小】排，最缺人的站永远在第一行；
     再给一个「只看有缺口」的开关。缺口的定义与格子里的 +N 完全一致，不另起口径。 */
  rows.forEach(function (r) {
    var g = 0, plan = 0, act = 0, worst = null;
    (r.cells || []).forEach(function (c) {
      if (!c) return;
      g += (c.gap || 0);
      plan += (c.plan || 0);
      act += (c.actual || 0);
      if (c.rate != null && (worst === null || c.rate < worst)) worst = c.rate;
    });
    r._gap = g; r._plan = plan; r._act = act; r._worst = worst;
  });
  if (!isAttend) rows.sort(function (a, b) { return (b._gap || 0) - (a._gap || 0); });
  if (!isAttend && SCHED.onlyGap) {
    rows = rows.filter(function (r) { return (r._gap || 0) > 0.5; });
  }
  function cell(c) {
    if (!c) return '<td class="mx-c"><div class="mx-g mx-gray">—</div></td>';
    var g = c.gap || 0;
    var gc = g > 0 ? 'mx-up' : (g < 0 ? 'mx-down' : 'mx-zero');
    var gtxt = g > 0 ? ('+' + Math.round(g)) : (g < 0 ? String(Math.round(g)) : '0');
    var rc = '';
    if (c.rate === null || c.rate === undefined) rc = 'mx-gray';
    else if (c.rate >= 100) rc = 'mx-up';
    else if (c.rate >= 90) rc = 'mx-mid';
    else rc = 'mx-down';
    var rate = (c.rate === null || c.rate === undefined) ? '—' : (c.rate.toFixed(1) + '%');
    var frac = Math.round(c.actual || 0) + '/' + Math.round(c.plan || 0);
    if (isAttend) {
      // ★★ 2026-11-05（用户指出）：分子必须是【排班有效出勤的骑手】，
      //   不是已排班人数。有效出勤来自 listSchedule 的 effectiveType。
      var er = (c.effRate === undefined) ? null : c.effRate;
      var rc2 = (er === null) ? 'mx-gray' : (er >= 90 ? 'mx-up' : (er >= 70 ? 'mx-mid' : 'mx-down'));
      var rt2 = (er === null) ? '—' : (er.toFixed(1) + '%');
      // ★ 分母用 UB 考核自己的「排班人数」(realPlan)，不要混排班统计的 predictNum
      var _den = (c.realPlan != null) ? c.realPlan : c.plan;
      var f2 = Math.round(c.eff || 0) + '/' + Math.round(_den || 0);
      return '<td class="mx-c">' +
        '<div class="mx-r ' + rc2 + '" style="font-size:15px">' + rt2 + '</div>' +
        '<div class="mx-f">' + f2 + '</div></td>';
    }
    return '<td class="mx-c">' +
      '<div class="mx-g ' + gc + '">' + gtxt + '</div>' +
      '<div class="mx-r ' + rc + '">' + rate + '</div>' +
      '<div class="mx-f">' + frac + '</div></td>';
  }

  var head = '<tr><th class="mx-n">' + (isAttend ? '团队名称'
      : (SCHED.level === 'site' ? '站点' : '商圈片')) + '</th>' +
    cols.map(function (c) { return '<th>' + esc(c.name) + '</th>'; }).join('') +
    (isAttend ? '' : '<th>4排班占比</th><th>时段排班出勤率</th>') + '</tr>';

  var body = rows.map(function (r) {
    return '<tr><td class="mx-n">' + esc(r.name) + '</td>' +
      (r.cells || []).map(cell).join('') +
      (isAttend ? '' : schedSfxCell(r.fourRate, r.fourTot ? (r.fourNum + '/' + r.fourTot) : '') +
        schedSfxCell(r.attendRate)) + '</tr>';
  }).join('');

  if (tot) {
    body += '<tr class="mx-tot"><td class="mx-n">总计</td>' +
      (tot.cells || []).map(cell).join('') +
      (isAttend ? '' : schedSfxCell(tot.fourRate, tot.fourTot ? (tot.fourNum + '/' + tot.fourTot) : '') +
        schedSfxCell(tot.attendRate)) + '</tr>';
  }

  var attBtn = isAttend
    ? '<div class="sched-lvl" style="padding-bottom:0">' +
      '<button class="on">应排达成</button>' +
      '<button disabled title="实排达成 = 有效出勤 ÷ 已排班人数，暂未提供" ' +
      'style="opacity:.45;cursor:not-allowed">实排达成</button></div>'
    : '';
  var lvlBtn = attBtn + '<div class="sched-lvl">' +
    '<button data-lv="site" class="' + (SCHED.level === 'site' ? 'on' : '') + '">站点</button>' +
    '<button data-lv="district" class="' + (SCHED.level === 'district' ? 'on' : '') + '">商圈片</button>' +
    '</div>';

  var tip = '<div class="sched-tip">' +
    '<div class="hint">' + esc(j.date) + ' · ' +
    (isAttend ? '每格：达成率 / 已排÷应排' : '每格三行：缺口 / 达成率 / 已排÷应排') +
    '（' + (ms / 1000).toFixed(1) + 's）</div>' +
    (mode === 'attend'
      ? '<div class="hint" style="margin-top:2px">达成率 = <b>排班有效出勤骑手数</b> ÷ 应排人数；' +
        '有效出勤取 listSchedule 的 effectiveType</div>'
      : '<div class="hint" style="margin-top:2px">4排班占比 = 排满≥4班人数 ÷ 已排班人数；' +
        '时段排班出勤率 = Σ(min(实排/应排,100%) × 时段权重)，权重见官方口径</div>') +
    (j.errors && j.errors.length ? '<div class="hint" style="color:#b3372c">部分站点失败：' + esc(j.errors[0]) + '</div>' : '') +
    '</div>';

  /* 摘要条：一眼看出「今天到底缺不缺人」 */
  var sumHtml = '';
  if (!isAttend) {
    var allGap = 0, allPlan = 0, allAct = 0, lack = 0;
    (j.rows || []).forEach(function (r) {
      allGap += (r._gap || 0); allPlan += (r._plan || 0); allAct += (r._act || 0);
      if ((r._gap || 0) > 0.5) lack++;
    });
    var rate = allPlan > 0 ? (allAct * 100 / allPlan) : 0;
    sumHtml = '<div class="sched-sum">' +
      '<span>' + esc(j.date) + '</span>' +
      '<span>' + (SCHED.level === 'site' ? '站点' : '商圈片') + ' <b>' + (j.rows || []).length + '</b></span>' +
      '<span>已排 <b>' + Math.round(allAct) + '</b> / 应排 <b>' + Math.round(allPlan) + '</b></span>' +
      '<span>达成 <b class="' + (rate >= 95 ? 'ok' : (rate >= 85 ? '' : 'bad')) + '">' +
        (rate ? rate.toFixed(1) + '%' : '—') + '</b></span>' +
      '<span>缺口合计 <b class="' + (allGap > 0 ? 'bad' : 'ok') + '">' +
        (allGap > 0 ? '+' + Math.round(allGap) : Math.round(allGap)) + '</b></span>' +
      '<span>' + lack + ' 个' + (SCHED.level === 'site' ? '站点' : '商圈片') + '缺人</span>' +
      '<button class="mini" style="margin-left:auto" onclick="schedToggleGap()">' +
        (SCHED.onlyGap ? '显示全部' : '只看有缺口') + '</button></div>';
  }

  $('schedBody').innerHTML = sumHtml + lvlBtn + tip +
    '<div class="mx-wrap"><table class="mx-tbl"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>';

  Array.prototype.forEach.call($('schedBody').querySelectorAll('.sched-lvl button'), function (b) {
    b.onclick = function () {
      var v = b.getAttribute('data-lv');
      if (v === SCHED.level) return;
      SCHED.level = v;
      schedLoad();
    };
  });
}

/* 出勤达成的一格：达成率 + 达成人数/应排人数 */
function schedAttendCell(c) {
  if (!c) return '<td class="mx-c"><div class="mx-g mx-gray">—</div></td>';
  var has = (c.rate !== null && c.rate !== undefined);
  var rc = !has ? 'mx-gray' : (c.rate >= 95 ? 'mx-up' : (c.rate >= 85 ? 'mx-mid' : 'mx-down'));
  var rt = has ? (c.rate.toFixed(1) + '%') : '—';
  var frac = (c.done || 0) + '/' + (c.plan || 0);
  return '<td class="mx-c">' +
    '<div class="mx-r ' + rc + '" style="font-size:15px">' + rt + '</div>' +
    '<div class="mx-f">' + frac + '</div></td>';
}

function schedRenderAttend(j, ms) {
  // ★★ 2026-12-02（用户要求，按平台接口文档 §6.8）：
  //   出勤达成改成【云控考勤统计日表】：应排 = 该时段「排班」人数，
  //   实到 = 其中「达成」人数，达成率 = 实到 ÷ 应排。
  //   原来复用排班矩阵（listScheduleStatistics 的已排班人数 + UB 考核），
  //   平台当天/未来的 predictNum 恒为 0 → 默认打开今天就整片空白。
  var cols = j.cols || [];
  var rows = j.rows || [];
  var tot = j.total || null;
  if (!rows.length) {
    var em = (j.errors && j.errors[0]) || '这一天没有出勤统计（当天数据要 T+1 才完整）';
    $('schedBody').innerHTML = '<div class="empty">' + esc(em) + '</div>';
    return;
  }

  var head = '<tr><th class="mx-n">' + (SCHED.level === 'site' ? '站点' : '团队名称') + '</th>' +
    cols.map(function (c) { return '<th>' + esc(c.name) + '</th>'; }).join('') + '</tr>';
  var body = rows.map(function (r) {
    return '<tr><td class="mx-n">' + esc(r.name) + '</td>' +
      (r.cells || []).map(schedAttendCell).join('') + '</tr>';
  }).join('');
  if (tot) {
    body += '<tr class="mx-tot"><td class="mx-n">总计</td>' +
      (tot.cells || cols.map(function (c, i) {
        return null;
      })).map(schedAttendCell).join('') + '</tr>';
  }

  var lvlBtn = '<div class="sched-lvl">' +
    '<button data-lv="site" class="' + (SCHED.level === 'site' ? 'on' : '') + '">站点</button>' +
    '<button data-lv="district" class="' + (SCHED.level === 'district' ? 'on' : '') + '">商圈片</button>' +
    '</div>';

  var tip = '<div class="sched-tip">' +
    '<div class="hint">' + esc(j.date) + ' · 每格：<b>达成率</b> / 达成人数 ÷ 应排人数' +
    '（' + (ms / 1000).toFixed(1) + 's）</div>' +
    '<div class="hint" style="margin-top:2px">数据来自平台「出勤统计明细」（云控考勤统计日表）；' +
    '当天数据 T+1 才完整，默认显示昨天。点 ↻ 可重新拉取。</div>' +
    (j.errors && j.errors.length
      ? '<div class="hint" style="color:#b3372c">' + esc(j.errors[0]) + '</div>' : '') +
    '</div>';

  $('schedBody').innerHTML = lvlBtn + tip +
    '<div class="mx-wrap"><table class="mx-tbl"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>';

  Array.prototype.forEach.call($('schedBody').querySelectorAll('.sched-lvl button'), function (b) {
    b.onclick = function () {
      var v = b.getAttribute('data-lv');
      if (v === SCHED.level) return;
      SCHED.level = v;
      schedLoad();
    };
  });
}



function finSync() {
  if (FIN.busy) return;
  FIN.busy = true;
  $('finState').textContent = '已触发导出' +
    (FIN.ym ? '（' + FIN.ym + '）' : '') + '，正在从风神拉取账单（约 10~30 秒）…';
  api('/api/fin/sync', {method: 'POST', headers: {'Content-Type': 'application/json'},
                        body: JSON.stringify({acct: ACCT || '', ym: FIN.ym || ''})})
    .then(function () {
      setTimeout(function () {
        FIN.busy = false;
        $('finState').textContent = '';
        FIN.data = null;
        finLoad();
      }, 20000);
    })
    .catch(function (e) {
      FIN.busy = false;
      $('finState').textContent = '导出失败：' + ((e && e.message) || e);
    });
}

function finSwitch(tab) {
  FIN.tab = tab;
  Array.prototype.forEach.call($('finTabs').querySelectorAll('button'), function (b) {
    b.className = b.getAttribute('data-t') === tab ? 'on' : '';
  });
  finRender();
}

// 三个维度共用的明细列（用户 2026-10-22：商圈片与整商必须和骑手口径一致）
var FIN_COLS = [
  // ── 基础信息（group 为空 → 表头跨两行）────────────────────────────────
  ['账单中方案', 'baseRuleName', 's', '平台账单里骑手原本的薪资方案（手动绑定后也不变）', ''],
  ['薪资方案', 'planName', 's', '手动绑定的薪资方案（空=按系统账单）', ''],
  ['骑手', 'riders', 'n', '该行的骑手人数', ''],
  ['属性', 'nature', 's', 'HR 名册工作性质（风神 workType：0=全职 1=兼职）', ''],
  // ── 单量 ───────────────────────────────────────────────────────────────
  ['总单量', 'orders', 'n', '运单总单量', '单量'],
  ['本月出勤天数', 'workDays', 'n', '按【接单时间】统计的自然日数（汇总层为人天合计）', '单量'],
  ['排班内单量', 'inOrders', 'n', 'scheduleOrderCount', '单量'],
  ['排班外单量', 'outOrders', 'n', 'noScheduleOrderCount', '单量'],
  ['取分离单', 'pickOrders', 'n', 'specialOrderCountDetailList 里的「取分离」单量', '单量'],
  ['送分离单', 'sendOrders', 'n', 'specialOrderCountDetailList 里的「送分离」单量', '单量'],
  // ── 收入明细 ───────────────────────────────────────────────────────────
  ['基础薪资', 'base', 'm', '排班内阶梯薪资 + 排班外基础薪资', '收入明细'],
  ['一口价', 'fixed', 'm', 'fixedReward（取分离 / 送分离一口价合计）', '收入明细'],
  ['长期激励', 'longTerm', 'm', 'longPeriodBonus', '收入明细'],
  ['跑单奖励', 'runReward', 'm', '全勤 + 质保 + 出勤 + 时段', '收入明细'],
  ['难度奖励', 'hardReward', 'm', '难度补贴(starRating) + 重量 / 距离 / 跑单 / 1v1 / 接单 / 天气', '收入明细'],
  ['推荐奖励', 'recommend', 'm', 'recommendationReward', '收入明细'],
  ['活动收入', 'activity', 'm', 'activityBonus', '收入明细'],
  ['骑手总支出', 'totalIncome', 'm', '以上各项收入求和（对代理商来说是支出）', '收入明细'],
  // ── 违规单量 ───────────────────────────────────────────────────────────
  //   每类在【扣款方案】里配单价，单量 × 单价 = 违规扣款。
  //   口径：只算物流商(代理商)责任；统计全部运单（物流责取消单本来就没送达）。
  ['物流责取消单', 'vioCancel', 'n', '取消责任=物流商/配送商 的取消单', '违规单量'],
  ['投诉单', 'vioComplaint', 'n', '用户投诉 / 商户投诉，且判责为物流商', '违规单量'],
  ['差评单', 'vioBad', 'n', '评价等级「吐槽」且判责为物流商', '违规单量'],
  ['索赔单', 'vioClaim', 'n', '索赔成立（不含「配送超时」原因的索赔）', '违规单量'],
  ['提前点送达不满意单', 'vioEarly', 'n', '违规送达成立（isIllegalComplete）', '违规单量'],
  ['轻度超时单', 'vioOtLight', 'n', '超时类型=轻度超时', '违规单量'],
  ['普通超时单', 'vioOtNormal', 'n', '超时类型=普通超时', '违规单量'],
  ['严重超时单', 'vioOtHeavy', 'n', '超时类型=严重超时', '违规单量'],
  ['配送节点伪造单', 'vioForge', 'n', '配送节点伪造（风神该字段当前全为 0）', '违规单量'],
  // ── 扣款 ───────────────────────────────────────────────────────────────
  ['索赔', 'claim', 'm', '扣款项里的索赔金额', '扣款'],
  ['保险', 'insurance', 'm', '本月出勤天数 × 扣款方案里的保险单价', '扣款'],
  ['违规扣款', 'penalty', 'm', '各种违规单量 × 扣款方案里的对应单价', '扣款'],
  // ── 单均 ───────────────────────────────────────────────────────────────
  ['骑手支出单均', 'perOrder', 'm3', '骑手总支出 ÷ 总单量', '单均'],
  ['骑手到手单均', 'netPerOrder', 'm3', '（总收入 − 索赔 − 保险 − 违规扣款）÷ 总单量', '单均']
];

/* 二级表头：group 为空的列跨两行（基础信息），其余按 group 合并 colspan */
function finHeadHtml(nameHead, subHead) {
  var fixed = ['<th rowspan="2">' + esc(nameHead) + '</th>'];
  if (subHead) fixed.push('<th rowspan="2">' + esc(subHead) + '</th>');

  var spanCols = [], groups = [];
  FIN_COLS.forEach(function (c) {
    var g = c[4] || '';
    if (!g) {
      spanCols.push(c);
    } else {
      var last = groups[groups.length - 1];
      if (last && last.name === g) last.n += 1;
      else groups.push({name: g, n: 1});
    }
  });

  var r1 = fixed.join('') +
    spanCols.map(function (c) {
      return '<th rowspan="2" title="' + esc(c[3]) + '">' + c[0] + '</th>';
    }).join('') +
    groups.map(function (g, gi) {
      return '<th colspan="' + g.n + '" class="fin-grp g' + (gi % 4) + '">' +
        g.name + '</th>';
    }).join('');

  // ★ 第二行列名也按所属分组上色 —— 横向滚动后一级标题看不见时，
  //   靠列名底色就能判断哪几列属于同一组。
  var gi = -1, prev = null;
  var r2 = FIN_COLS.filter(function (c) { return c[4]; }).map(function (c) {
    if (c[4] !== prev) { gi += 1; prev = c[4]; }
    return '<th class="lg' + (gi % 4) + '" title="' + esc(c[3]) + '">' +
      c[0] + '</th>';
  }).join('');

  return '<thead class="fin-head"><tr>' + r1 + '</tr><tr>' + r2 + '</tr></thead>';
}

function finCell(c, v) {
  if (c[2] === 'n') return num(v);
  if (c[2] === 's') return esc(v || '—');
  if (c[2] === 'm3') {
    if (v == null || isNaN(v)) return '—';
    return Number(v).toLocaleString('zh-CN',
      {minimumFractionDigits: 3, maximumFractionDigits: 3});
  }
  return finMoney(v);
}

/* rows 每一行：{name, sub?, riders, orders, ...明细} */
function finTable(rows, nameHead, subHead) {
  return '<div class="daily-wrap"><table class="hr-tbl fin-tbl">' +
    finHeadHtml(nameHead, subHead) +
    '<tbody>' +
    rows.map(function (x) {
      return '<tr><td>' + esc(x.name) + '</td>' +
        (subHead ? '<td class="hr-dim">' + esc(x.sub || '') + '</td>' : '') +
        FIN_COLS.map(function (c) {
          return '<td>' + finCell(c, x[c[1]]) + '</td>';
        }).join('') + '</tr>';
    }).join('') + '</tbody></table></div>';
}

function finRender() {
  var d = FIN.data || {};
  var t = d.total || {};
  if (!d.ym) {
    $('finMeta').textContent = '';
    $('finCards').innerHTML = '';
    $('finBody').innerHTML = '<div class="empty">' +
      esc((FIN.ym || '该月')) + ' 还没有账单数据，点右上角「导出」从风神拉一次</div>';
    return;
  }
  $('finMeta').innerHTML = '账单月份 <b>' + esc(d.ym) + '</b> · ' +
    esc(String(t.riders || 0)) + ' 名骑手 · 口径：实发=骑手到手，应发=税前，扣款含预支/索赔/个税';

  // ★ 2026-10-24（用户要求）：卡片必须和下面的表格【同口径】——
  //   全部取 agency 汇总行，也就是整商表格第一行的那几个数，不再各算各的。
  var ag = d.agency || {};
  // ★ 2026-10-24（用户要求）：卡片只看【骑手总收入】—— 去掉实发总额和扣款合计
  //   （预支不提现，实发不必体现），保留骑手数 / 总单量 / 总收入 / 收入单均 四张。
  var cards = [
    ['骑手数', hrNum(ag.riders), '人', '有账单记录的骑手'],
    ['总单量', num(ag.orders), '单', '与下表「总单量」一致'],
    ['骑手总支出', finMoney(ag.totalIncome), '元', '各项收入求和（代理商口径是支出），与下表「骑手总支出」一致'],
    ['骑手支出单均', finMoney3(ag.perOrder), '元', '骑手总支出 ÷ 总单量']
  ];
  $('finCards').innerHTML = cards.map(function (c) {
    return '<div class="hr-card"><div class="hr-k">' + c[0] + '</div>' +
      '<div class="hr-v">' + c[1] + '<span class="hr-u">' + c[2] + '</span></div>' +
      '<div class="hr-s">' + c[3] + '</div></div>';
  }).join('');

  var body = '';
  if (FIN.tab === 'agency') {
    // 整商 = 一行「全公司（整商）」+ 各站点明细，列与骑手维度完全一致
    var ag = d.agency || {};
    var list = [{name: ag.name || '全公司（整商）', riders: ag.riders, orders: ag.orders}];
    FIN_COLS.forEach(function (c) { list[0][c[1]] = ag[c[1]]; });
    (d.sites || []).forEach(function (x) {
      var o = {name: x.team_name, riders: x.riders, orders: x.orders};
      FIN_COLS.forEach(function (c) { o[c[1]] = x[c[1]]; });
      list.push(o);
    });
    body = finTable(list, '站点');
  } else if (FIN.tab === 'district') {
    var ds = (d.districts || []).map(function (x) {
      var o = {name: x.name, sub: (x.sites || []).join('、'),
               riders: x.riders, orders: x.orders};
      FIN_COLS.forEach(function (c) { o[c[1]] = x[c[1]]; });
      return o;
    });
    body = finTable(ds, '商圈片', '下辖站点');
  } else {
    var rs = d.riders || [];
    var kw = (FIN.kw || '').trim();
    if (kw) {
      rs = rs.filter(function (r) {
        return (r.knight_name || '').indexOf(kw) >= 0 ||
               (r.team_name || '').indexOf(kw) >= 0 ||
               String(r.knight_id || '').indexOf(kw) >= 0;
      });
    }
    // ★ 2026-10-22：骑手维度按用户要求展开成明细宽表（横滑查看，首列姓名固定）
    var COLS = FIN_COLS;
    var _unused = [
      ['排班内单量', 'inOrders', 'n', 'scheduleOrderCount'],
      ['排班外单量', 'outOrders', 'n', 'noScheduleOrderCount'],
      ['取分离单', 'pickOrders', 'n', 'specialOrderCountDetailList 里的「取分离」单量'],
      ['送分离单', 'sendOrders', 'n', 'specialOrderCountDetailList 里的「送分离」单量'],
      ['基础薪资', 'base', 'm', '排班内阶梯薪资 + 排班外基础薪资'],
      ['一口价', 'fixed', 'm', 'fixedReward（取分离 / 送分离一口价合计）'],
      ['长期激励', 'longTerm', 'm', 'longPeriodBonus'],
      ['跑单奖励', 'runReward', 'm', '全勤 + 质保 + 段位(星级) + 时段 + 天气'],
      ['难度奖励', 'hardReward', 'm', '重量 / 距离 / 跑单 / 1v1 / 接单等'],
      ['推荐奖励', 'recommend', 'm', 'recommendationReward'],
      ['活动收入', 'activity', 'm', 'activityBonus'],
      ['总收入', 'totalIncome', 'm', '以上各项收入求和'],
      ['收入单均', 'perOrder', 'm', '总收入 ÷ 总单量']
    ];
    body = '<div class="hr-filter">' +
      '<input id="finKw" placeholder="姓名 / 站点 / 骑手ID" value="' + esc(FIN.kw) + '">' +
      '<span class="hint" id="finSMsg">显示 <b>' + rs.length + '</b> 人 · 左右滑动看全部字段</span></div>' +
      '<div class="daily-wrap"><table class="hr-tbl fin-tbl">' +
      finHeadHtml('骑手', '站点') +
      '<tbody>' +
      rs.map(function (x) {
        return '<tr><td>' + esc(x.knight_name) + '</td><td>' + esc(x.team_name) + '</td>' +
          COLS.map(function (c) {
            var v = x[c[1]];
            if (c[1] === 'orders') v = (x.orders != null ? x.orders : x.order_count);
            return '<td>' + finCell(c, v) + '</td>';
          }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';
  }
  $('finBody').innerHTML = body;

  var kwEl = $('finKw');
  if (kwEl) {
    kwEl.addEventListener('input', function () {
      FIN.kw = kwEl.value;
      var pos = kwEl.selectionStart;
      finRender();
      var el2 = $('finKw');
      if (el2) { el2.focus(); try { el2.setSelectionRange(pos, pos); } catch (e) {} }
    });
  }
}

/* ══════════════════════════════════════════════════════════════════════
   ★ 2026-12-19：运营工具（独立整屏页面，非弹窗）
     T0 今日履约质量 / 拍照送达率 / 物资租用 / 健康证 / 合规车电审核 /
     运力规模汇总 —— 顶部 tab 切换；本地 SWR 缓存秒开，后台静默更新。
   ══════════════════════════════════════════════════════════════════════ */
var TOOLS = {
  tab: 't0', data: {}, loading: {}, err: {}, at: {},
  t0limit: 80, rentCat: '', rentMore: false,
  healthF: '', tgt: {}, tgtLoaded: false,
  vhId: '', vhData: null, vhErr: '', vhLoading: false
};

/* ★ 2026-12-21：统一层级（弹窗/工具页/整屏页）+ Android 返回键支持。
   原来没有 history/popstate：打开详情后按手机返回会直接退出页面。 */
var UI_STACK = [];
function uiTop() { return UI_STACK.length ? UI_STACK[UI_STACK.length - 1] : ''; }
function uiPushLayer(kind) {
  if (uiTop() === kind) return;
  UI_STACK.push(kind);
  try { history.pushState({fs: 1, k: kind, n: UI_STACK.length}, ''); } catch (e) {}
}
function uiPopLayer(kind) {
  if (uiTop() !== kind) return;
  UI_STACK.pop();
  try { history.back(); } catch (e) {}
}
function uiCloseTop(fromPop) {
  var k = uiTop();
  if (!k) return false;
  if (fromPop) UI_STACK.pop();
  if (k === 'tools') { toolsClose({fromPop: fromPop}); return true; }
  if (k === 'hr') { hrClose({fromPop: fromPop}); return true; }
  if (k === 'fin') { finClose({fromPop: fromPop}); return true; }
  return false;
}
window.addEventListener('popstate', function () {
  // 弹窗未入 history 栈：系统返回时优先关弹窗，避免把背后的整屏页一起带走
  if ($('apModal')) { closeApplyModal(); return; }
  if (UI_STACK.length) uiCloseTop(true);
});
document.addEventListener('keydown', function (e) {
  if (e.key !== 'Escape') return;
  if ($('apModal')) { closeApplyModal(); e.preventDefault(); return; }
  var top = uiTop();
  if (top === 'tools') { toolsClose(); e.preventDefault(); return; }
  if (top === 'hr') { hrClose(); e.preventDefault(); return; }
  if (top === 'fin') { finClose(); e.preventDefault(); return; }
});
try { history.replaceState({fs: 1, root: 1}, ''); } catch (e) {}
var TOOLS_TITLES = {t0: '履约质量', rent: '物资租用', health: '健康证', vehicle: '车电审核', cap: '运力规模'};
var TOOLS_URLS = {
  t0: '/api/t0', rent: '/api/ops/rent', health: '/api/ops/health',
  vehicle: '/api/ops/vehicle', cap: '/api/ops/capacity'
};

function toolsAcctQ() { return ACCT ? '?acct=' + q(ACCT) : ''; }

function toolsOpen(tab) {
  tab = tab || 't0';
  var v = $('toolsView');
  if (!v) return;
  var already = !v.hidden;
  v.hidden = false;
  if (!already) lockBody();
  v.scrollTop = 0;
  TOOLS.tab = tab;
  TOOLS.vhId = '';
  toolsHydrate(tab);
  toolsPaint();
  if (!TOOLS.data[tab] || Date.now() - (TOOLS.at[tab] || 0) > 30000) toolsLoad(tab, false);
  if (!already) uiPushLayer('tools');
}
function toolsClose(opts) {
  opts = opts || {};
  var v = $('toolsView');
  if (!v || v.hidden) return;
  v.hidden = true;
  unlockBody();
  if (!opts.fromPop) uiPopLayer('tools');
}
function toolsTab(t) {
  if (TOOLS.tab === t && !TOOLS.vhId) return;
  TOOLS.tab = t;
  TOOLS.vhId = '';
  var v = $('toolsView');
  if (v) v.scrollTop = 0;
  toolsHydrate(t);
  toolsPaint();
  if (!TOOLS.data[t] || Date.now() - (TOOLS.at[t] || 0) > 30000) toolsLoad(t, false);
}
function toolsReload() {
  if (TOOLS.vhId) { toolsVehLoad(TOOLS.vhId, true); return; }
  toolsLoad(TOOLS.tab, true);
}
function toolsHydrate(t) {
  if (TOOLS.data[t]) return;
  var c = swrGet('tools_' + t);
  if (c) { TOOLS.data[t] = c.d; TOOLS.at[t] = c.at; }
}
function toolsLoad(t, force) {
  if (TOOLS.loading[t] && !force) return;
  TOOLS.loading[t] = true;
  TOOLS.err[t] = '';
  if (TOOLS.tab === t && !TOOLS.vhId) toolsPaint();
  var url = TOOLS_URLS[t] + toolsAcctQ();
  api(url).then(function (j) {
    TOOLS.loading[t] = false;
    if (!j || !j.ok) {
      TOOLS.err[t] = (j && j.error) || '取数失败';
    } else {
      TOOLS.data[t] = j;
      TOOLS.at[t] = Date.now();
      swrSet('tools_' + t, j);
    }
    if (TOOLS.tab === t && !TOOLS.vhId) toolsPaint();
  }).catch(function (e) {
    TOOLS.loading[t] = false;
    TOOLS.err[t] = String((e && e.message) || e);
    if (TOOLS.tab === t && !TOOLS.vhId) toolsPaint();
  });
}

/* ── 通用小组件 ──────────────────────────────────────────────────── */
function toolsKpi(k, v, u, sub, cls) {
  return '<div class="tkpi' + (cls ? ' ' + cls : '') + '">' +
    '<div class="tk-k">' + esc(k) + '</div>' +
    '<div class="tk-v">' + (v == null || v === '' ? '—' : esc(String(v))) +
      (u ? '<em>' + esc(u) + '</em>' : '') + '</div>' +
    (sub ? '<div class="tk-s">' + sub + '</div>' : '') + '</div>';
}
function toolsBar(pct, cls) {
  var w = Math.max(0, Math.min(100, Number(pct) || 0));
  return '<div class="tbar ' + (cls || '') + '"><i style="width:' + w + '%"></i></div>';
}
function opsDelta(cur, prev, dp, suf, lower) {
  if (cur == null || prev == null) return '';
  var d = cur - prev;
  if (Math.abs(d) < 0.005) return ' <i class="ops-vs">持平</i>';
  var good = lower ? d < 0 : d > 0;
  return ' <i class="ops-vs ' + (good ? 'g' : 'r') + '">' + (d > 0 ? '+' : '') +
    d.toFixed(dp) + (suf || '') + '</i>';
}
function toolsF1(v) { return v == null ? '—' : Number(v).toFixed(1); }
function toolsF2(v) { return v == null ? '—' : Number(v).toFixed(2); }
function toolsYmd(ms) {
  if (!ms) return '—';
  var d = new Date(ms);
  return ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
}
function toolsYmd2(ms) {
  if (!ms) return '—';
  var d = new Date(ms);
  return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
}
function toolsLoadingBox(txt) {
  return '<div class="tools-skel"><div class="sk-l"></div><div class="sk-c"></div>' +
    '<div class="sk-l"></div><div class="sk-c"></div>' +
    '<div class="tools-skel-txt">' + esc(txt || '加载中…') + '</div></div>';
}
function toolsEmpty(icon, title, desc) {
  return '<div class="tempty-card"><div class="te-ico">' + esc(icon) + '</div>' +
    '<div class="te-t">' + esc(title) + '</div>' +
    (desc ? '<div class="te-d">' + desc + '</div>' : '') + '</div>';
}
function toolsSub(title, right) {
  return '<div class="tsub"><b>' + esc(title) + '</b>' +
    (right ? '<span>' + right + '</span>' : '') + '</div>';
}
function toolsCell(k, v, cls) {
  return '<div class="tcell' + (cls ? ' ' + cls : '') + '"><em>' + esc(k) + '</em><b>' + v + '</b></div>';
}

/* ── 总绘制 ──────────────────────────────────────────────────────── */
function toolsPaint() {
  var t = TOOLS.tab, j = TOOLS.data[t];
  var tb = $('toolsBody');
  if (!tb) return;
  var title = $('toolsTitle');
  if (title) title.textContent = TOOLS.vhId ? '车电审核详情' : (TOOLS_TITLES[t] || '运营工具');
  Array.prototype.forEach.call(document.querySelectorAll('#toolsTabs button'), function (b) {
    b.className = b.getAttribute('data-t') === t ? 'on' : '';
  });
  var tabs = $('toolsTabs');
  if (tabs) tabs.style.display = TOOLS.vhId ? 'none' : '';
  if (TOOLS.vhId) {
    tb.innerHTML = toolsHtmlVehicleDetail();
    return;
  }
  var h = '';
  if (!j && !TOOLS.err[t]) {
    tb.innerHTML = toolsLoadingBox('加载中…');
    return;
  }
  if (TOOLS.loading[t] && j) h += '<div class="tools-sync">正在同步最新数据…</div>';
  if (TOOLS.err[t]) h += '<div class="tools-error">' + esc(TOOLS.err[t]) + '</div>';
  if (!j) {
    tb.innerHTML = h + toolsEmpty('⚠', '取数失败', esc(TOOLS.err[t] || '请稍后重试'));
    return;
  }
  var at = TOOLS.at[t] ? new Date(TOOLS.at[t]) : null;
  var stamp = at ? ('更新于 ' + ('0' + at.getHours()).slice(-2) + ':' + ('0' + at.getMinutes()).slice(-2)) : '';
  if (t === 't0') h += toolsHtmlT0(j, stamp);
  else if (t === 'rent') h += toolsHtmlRent(j, stamp);
  else if (t === 'health') h += toolsHtmlHealth(j, stamp);
  else if (t === 'vehicle') h += TOOLS.vhId ? toolsHtmlVehicleDetail() : toolsHtmlVehicle(j, stamp);
  else if (t === 'cap') h += toolsHtmlCap(j, stamp);
  tb.innerHTML = h;
  toolsBindUi();
}
function toolsBindUi() {
  Array.prototype.forEach.call(document.querySelectorAll('.tcap-inp'), function (inp) {
    inp.onchange = function () { toolsCapSet(inp.getAttribute('data-name'), inp.value); };
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-vh-go]'), function (b) {
    b.onclick = function () { toolsVehOpen(b.getAttribute('data-vh-go')); };
  });
}

/* ── T0 履约质量 ─────────────────────────────────────────────────── */
function toolsHtmlT0(j, stamp) {
  var t = j.total || {}, y = j.yday || {}, p = j.photo || {};
  var h = '';
  h += '<div class="tkpis">' +
    toolsKpi('完单', num(t.done), '单',
      '总单 ' + num(t.orders) + (y.done != null ? ' · 昨日 ' + num(y.done) + opsDelta(t.done, y.done, 0, ' 单') : ''), 'blue') +
    toolsKpi('准时率', toolsF2(t.t8), '%',
      (y.t8 != null ? '昨日 ' + toolsF2(y.t8) + '%' + opsDelta(t.t8, y.t8, 2, 'pp') : ''),
      t.t8 != null && t.t8 < 93 ? 'red' : (t.t8 != null && t.t8 < 96 ? 'amber' : 'green')) +
    toolsKpi('单均复合超时', toolsF1(t.ovt), '秒',
      (y.ovt != null ? '昨日 ' + toolsF1(y.ovt) + ' 秒' + opsDelta(t.ovt, y.ovt, 1, ' 秒', true) : '')) +
    toolsKpi('在跑骑手', num(t.riders), '人', '数据截至 ' + esc(j.at || '')) +
    '</div>';
  h += '<div class="tchips"><span>投诉 <b>' + num(t.complaint) + '</b></span>' +
    '<span>差评 <b>' + num(t.bad) + '</b></span>' +
    '<span>提前点 <b>' + num(t.early) + '</b></span>' +
    '<span>物流责 <b>' + num(t.lu) + '</b></span>' +
    '<span>索赔 <b>' + num(t.claim) + '</b></span>' +
    (stamp ? '<i>' + esc(stamp) + '</i>' : '') + '</div>';

  h += toolsSub('拍照送达率', '后台逐单扫描订单详情');
  var rate = p.rate;
  h += '<div class="tcard tphoto">' +
    '<div class="tph-top"><div><div class="tk-k">拍照率</div><div class="tk-v">' +
      (rate == null ? '—' : Number(rate).toFixed(1)) + '<em>%</em></div></div>' +
    '<div class="tph-nums">' +
      '<div><em>有拍照</em><b>' + num(p.photo) + '</b></div>' +
      '<div><em>未拍照</em><b>' + num(p.scanned - p.photo) + '</b></div>' +
      '<div><em>待扫描</em><b>' + num(p.pending) + '</b></div>' +
    '</div></div>' +
    toolsBar(rate || 0, rate != null && rate < 50 ? 'amber' : 'green') +
    '<div class="tph-foot">已扫描 <b>' + num(p.scanned) + '</b> / 完单 <b>' + num(p.done) + '</b> 单' +
      (p.complete ? ' · 今日已扫完' : ' · 后台每 2 秒扫 24 单') + '</div></div>';

  var psites = (p.sites || []).filter(function (s) { return s.scanned > 0; });
  if (psites.length) {
    psites.sort(function (a, b) { return (a.rate == null ? 999 : a.rate) - (b.rate == null ? 999 : b.rate); });
    h += '<div class="tlist tlist-pt">' + psites.map(function (s) {
      return '<div class="trow trow-mini"><div class="tr-main">' +
        '<div class="tr-name">' + esc(shortArea(s.site)) + '</div>' +
        '<div class="tr-sub">扫码 ' + num(s.scanned) + ' / ' + num(s.done) + ' · 拍照 ' + num(s.photo) + '</div></div>' +
        '<div class="tr-rate">' + (s.rate == null ? '—' : Number(s.rate).toFixed(0) + '%') + '</div>' +
        '<div class="tr-barline">' + toolsBar(s.rate || 0, (s.rate || 0) < 30 ? 'red' : ((s.rate || 0) < 50 ? 'amber' : 'green')) + '</div>' +
        '</div>';
    }).join('') + '</div>';
  }

  h += toolsSub('站点履约', num((j.sites || []).length) + ' 个站点');
  if (!(j.sites || []).length) {
    h += toolsEmpty('—', '今日暂无完单');
  } else {
    h += '<div class="tlist">' + (j.sites || []).map(function (s) {
      return '<div class="tcard tsite">' +
        '<div class="ts-head"><div class="ts-name">' + esc(shortArea(s.site)) + '</div>' +
        '<span class="ttag">' + num(s.done) + ' 单</span></div>' +
        '<div class="ts-grid">' +
          toolsCell('准时率', toolsF2(s.t8) + '%', s.t8 != null && s.t8 < 93 ? 'red' : '') +
          toolsCell('复合超时', toolsF1(s.ovt) + ' 秒') +
          toolsCell('投诉 / 差评', num(s.complaint) + ' / ' + num(s.bad)) +
          toolsCell('提前点 / 物流责', num(s.early) + ' / ' + num(s.lu)) +
        '</div>' +
        '<div class="ts-foot">在跑 ' + num(s.riders) + ' 人' +
          (num(s.claim) ? ' · 索赔 ' + num(s.claim) + ' 单' : '') +
          (num(s.orders - s.done) ? ' · 总单 ' + num(s.orders) : '') + '</div>' +
        '</div>';
    }).join('') + '</div>';
  }
  return h;
}

/* ── 物资租用 ────────────────────────────────────────────────────── */
function toolsHtmlRent(j, stamp) {
  var list = j.list || [];
  var byCat = j.byCat || {};
  var cats = Object.keys(byCat);
  var h = '<div class="tkpis">' +
    toolsKpi('租用记录', num(j.total), '条', stamp || '', 'blue') +
    toolsKpi('本月新增', j.thisMonth == null ? '—' : num(j.thisMonth), '条', '按开始日期') +
    toolsKpi('当前生效', j.activeCount == null ? '—' : num(j.activeCount), '条', '开始≤今天≤结束') +
    toolsKpi('电动车 / 住宿', num(byCat['电动车'] || 0) + ' / ' + num(byCat['住宿'] || 0), '条', '租用分类') +
    '</div>';
  var chips = '<div class="tfilters"><button class="' + (TOOLS.rentCat === '' ? 'on' : '') +
    '" onclick="toolsRentCat(\'\')">全部 ' + num(j.total) + '</button>';
  cats.forEach(function (c) {
    chips += '<button class="' + (TOOLS.rentCat === c ? 'on' : '') +
      '" onclick="toolsRentCat(\'' + esc(c) + '\')">' + esc(c) + ' ' + num(byCat[c]) + '</button>';
  });
  chips += '</div>';
  h += chips;
  var rows = TOOLS.rentCat ? list.filter(function (r) { return r.category === TOOLS.rentCat; }) : list;
  if (!rows.length) return h + toolsEmpty('—', '没有符合条件的租用记录');
  var shown = TOOLS.rentMore ? rows : rows.slice(0, 60);
  h += '<div class="tlist">' + shown.map(function (r) {
    var catCls = r.category === '电动车' ? 'ev' : (r.category === '住宿' ? 'room' : '');
    return '<div class="trow trow-card">' +
      '<div class="tr-main"><div class="tr-name">' + esc(r.knightName || '—') +
        '<span class="ttag cat ' + catCls + '">' + esc(r.category || '其它') + '</span></div>' +
      '<div class="tr-sub">' + esc(shortArea(r.site || '—')) + ' · 数量 ' + num(r.num) + '</div></div>' +
      '<div class="tr-right"><div class="tr-date">' + toolsYmd(r.startMs) + ' → ' + toolsYmd(r.endMs) + '</div>' +
        '<span class="tstate ' + (r.active ? 'on' : 'off') + '">' + (r.active ? '生效中' : '已结束') + '</span></div>' +
      '</div>';
  }).join('') + '</div>';
  if (rows.length > 60) {
    h += '<button class="tmore" onclick="toolsRentMore()">' +
      (TOOLS.rentMore ? '收起' : '展开全部 ' + rows.length + ' 条') + '</button>';
  }
  if (j.allCount > list.length) {
    h += '<div class="tnote">当前仅显示最近 ' + list.length + ' 条（共 ' + num(j.allCount) + ' 条）</div>';
  }
  return h;
}
function toolsRentCat(c) { TOOLS.rentCat = c || ''; TOOLS.rentMore = false; toolsPaint(); }
function toolsRentMore() { TOOLS.rentMore = !TOOLS.rentMore; toolsPaint(); }

/* ── 健康证 ──────────────────────────────────────────────────────── */
function toolsHtmlHealth(j, stamp) {
  var c = j.counts || {};
  var h = '<div class="tkpis">' +
    toolsKpi('待处理', num(j.total), '人', stamp || '', j.total ? 'amber' : 'green') +
    toolsKpi('未上传', num(c['未上传']), '人') +
    toolsKpi('即将过期', num(c['即将过期']), '人') +
    toolsKpi('已过期', num(c['已过期']), '人') +
    '</div>';
  var ff = TOOLS.healthF;
  var keys = ['未上传', '已过期', '即将过期'];
  var chips = '<div class="tfilters"><button class="' + (ff === '' ? 'on' : '') +
    '" onclick="toolsHealthF(\'\')">全部 ' + num(j.total) + '</button>';
  keys.forEach(function (k) {
    chips += '<button class="' + (ff === k ? 'on' : '') + '" onclick="toolsHealthF(\'' + esc(k) +
      '\')">' + esc(k) + ' ' + num(c[k] || 0) + '</button>';
  });
  chips += '</div>';
  h += chips;
  var rows = (j.list || []).filter(function (r) { return !ff || r.hcLabel === ff; });
  if (!rows.length) return h + toolsEmpty('✓', '没有需要处理的健康证');
  h += '<div class="tlist">' + rows.map(function (r) {
    var cls = r.hcCode === 0 || r.hcCode === 4 ? 'red' : 'amber';
    return '<div class="trow trow-card">' +
      '<div class="tr-main"><div class="tr-name">' + esc(r.name || '—') +
        '<span class="tstate ' + cls + '">' + esc(r.hcLabel) + '</span></div>' +
      '<div class="tr-sub">' + esc(shortArea(r.teamName || '')) + '</div></div>' +
      '<div class="tr-right"><div class="tr-date">' + esc(r.mobile || '') + '</div></div></div>';
  }).join('') + '</div>';
  if (j.err) h += '<div class="tnote">部分状态读取失败：' + esc(j.err) + '</div>';
  h += '<div class="tnote">数据来源：平台启用中骑手健康证状态（未上传 / 即将过期 / 已过期）</div>';
  return h;
}
function toolsHealthF(k) { TOOLS.healthF = k || ''; toolsPaint(); }

/* ── 车电审核 ────────────────────────────────────────────────────── */
function toolsHtmlVehicle(j, stamp) {
  if (j.noPermission) {
    return toolsEmpty('⚡', '当前账号暂无车电审核权限',
      esc(j.note || '权限开通后重新打开本页即可。') +
      '<div class="te-link"><a href="' + esc(j.url || 'https://aeolus.ele.me/?targetId=65700#/vehicle-audit?platform=aeolus') +
      '" target="_blank" rel="noopener">打开平台车电审核 ›</a></div>');
  }
  var list = j.list || [];
  var h = '<div class="tkpis">' +
    toolsKpi('本月抽查不通过', num(j.total), '条', stamp || '', j.total ? 'red' : 'green') +
    toolsKpi('授权站点', num(j.teams), '个') +
    '</div>';
  if (j.err) h += '<div class="tnote">部分站点读取失败：' + esc(j.err) + '</div>';
  if (!list.length) return h + toolsEmpty('✓', '本月没有抽查不通过的车电审核');
  h += '<div class="tlist">' + list.map(function (r) {
    var sub = [r.knightMobile, r.teamName ? shortArea(r.teamName) : ''].filter(Boolean).join(' · ');
    return '<button type="button" class="trow trow-btn" data-vh-go="' + esc(r.auditId) + '">' +
      '<div class="tr-main"><div class="tr-name">' + esc(r.knightName || '—') +
        '<span class="ttag plate">' + esc(r.plateNumber || '无车牌') + '</span></div>' +
      '<div class="tr-sub">' + esc(sub || (r.vehicleTypeText || '')) + '</div>' +
      '<div class="tr-fail">' + esc(r.failureReason || '抽查不通过') + '</div></div>' +
      '<div class="tr-right"><span class="tstate red">' + esc(r.auditStageName || '不通过') + '</span>' +
        '<div class="tr-date">' + esc(r.uploadTime ? r.uploadTime.slice(5) : '') + '</div>' +
        '<div class="tr-go">详情 ›</div></div></button>';
  }).join('') + '</div>';
  return h;
}
function toolsVehOpen(id) {
  TOOLS.vhId = String(id || '');
  TOOLS.vhData = null;
  TOOLS.vhErr = '';
  var v = $('toolsView');
  if (v) v.scrollTop = 0;
  toolsPaint();
  toolsVehLoad(TOOLS.vhId, true);
}
function toolsVehLoad(id, force) {
  if (TOOLS.vhLoading && !force) return;
  TOOLS.vhLoading = true;
  TOOLS.vhErr = '';
  toolsPaint();
  api('/api/ops/vehicle_detail?auditId=' + q(id) + (ACCT ? '&acct=' + q(ACCT) : '')).then(function (j) {
    if (TOOLS.vhId !== String(id)) return;
    TOOLS.vhLoading = false;
    if (!j || !j.ok) TOOLS.vhErr = (j && j.error) || '详情读取失败';
    else TOOLS.vhData = j;
    toolsPaint();
  }).catch(function (e) {
    if (TOOLS.vhId !== String(id)) return;
    TOOLS.vhLoading = false;
    TOOLS.vhErr = String((e && e.message) || e);
    toolsPaint();
  });
}
function toolsVehBack() {
  TOOLS.vhId = '';
  TOOLS.vhData = null;
  toolsPaint();
}
function toolsHtmlVehicleDetail() {
  var h = '<button type="button" class="tools-inner-back" onclick="toolsVehBack()">‹ 返回车电审核列表</button>';
  if (TOOLS.vhLoading && !TOOLS.vhData) return h + toolsLoadingBox('正在读取审核详情…');
  if (TOOLS.vhErr && !TOOLS.vhData) return h + toolsEmpty('⚠', '详情读取失败', esc(TOOLS.vhErr));
  var d = TOOLS.vhData;
  if (!d) return h;
  var resTxt = d.auditResult === 1 ? '通过' : (d.auditResult === 2 ? '不通过' : '—');
  h += '<div class="tcard tdetail-head"><div class="tdh-top">' +
    '<div class="tdh-name">' + esc(d.knightName || '—') + '</div>' +
    '<span class="tstate ' + (d.auditResult === 1 ? 'on' : 'red') + '">' +
      esc((d.auditStageName || '审核') + ' · ' + resTxt) + '</span></div>' +
    '<div class="tinfo">' +
      toolsCell('骑手ID', esc(d.knightId || '—')) +
      toolsCell('车牌号', esc(d.plateNumber || '—')) +
      toolsCell('车辆类型', esc(d.vehicleTypeText || '—')) +
      toolsCell('审核时间', esc(d.auditTimeText || '—')) +
      toolsCell('上传时间', esc(d.uploadTimeText || '—')) +
      toolsCell('定位城市', esc(d.cityName || '—')) +
    '</div></div>';
  if (d.failureReason) {
    h += '<div class="tfailbox"><b>不通过原因</b><span>' + esc(d.failureReason) + '</span></div>';
  }
  (d.groups || []).forEach(function (g) {
    h += toolsSub(g.groupName || '车辆信息', '');
    if (g.fields && g.fields.length) {
      h += '<div class="tcard tinfo tinfo2">' + g.fields.map(function (it) {
        var v = it.value === '' || it.value == null ? '—' : String(it.value);
        return toolsCell(it.title || '—', esc(v));
      }).join('') + '</div>';
    }
    if (g.pics && g.pics.length) {
      h += '<div class="tphotos">' + g.pics.map(function (p) {
        return '<figure><a href="' + esc(p.url) + '" target="_blank" rel="noopener">' +
          '<img src="' + esc(p.url) + '" loading="lazy" alt="' + esc(p.title || '照片') + '"></a>' +
          '<figcaption>' + esc(p.title || '照片') + '</figcaption></figure>';
      }).join('') + '</div>';
    }
  });
  if (d.flow && d.flow.length) {
    var names = {FIRST_AUDIT: '初审', SECOND_AUDIT: '二审', MINGJING_QC: '明镜质检'};
    h += toolsSub('审核流程', d.flow.length + ' 个环节');
    h += '<div class="tcard tflow">' + d.flow.map(function (st) {
      var ok = st.auditResult === 1 ? '通过' : (st.auditResult === 2 ? '不通过' : '—');
      return '<div class="tfl-row"><div class="tfl-l"><b>' + esc(names[st.stage] || st.stage || '环节') + '</b>' +
        '<em>' + esc(st.auditTimeText || '—') + (st.operator ? ' · ' + esc(st.operator) : '') + '</em></div>' +
        '<span class="tstate ' + (st.auditResult === 1 ? 'on' : 'red') + '">' + esc(ok) + '</span>' +
        (st.failureReason ? '<div class="tfl-fail">' + esc(st.failureReason) + '</div>' : '') +
        '</div>';
    }).join('') + '</div>';
  }
  h += '<div class="tnote">数据取「物流安全 → 合规车电审核」同一套接口；照片点开可看大图。</div>';
  return h;
}

/* ── 运力规模 ────────────────────────────────────────────────────── */
function toolsTgtLoad() {
  if (TOOLS.tgtLoaded) return;
  TOOLS.tgtLoaded = true;
  try { TOOLS.tgt = JSON.parse(localStorage.getItem('fs_tools_tgt_' + (ACCT || '_')) || '{}') || {}; }
  catch (e) { TOOLS.tgt = {}; }
}
function toolsCapSet(name, v) {
  var n = Number(v);
  if (!isFinite(n) || n < 0) n = 0;
  if (n) TOOLS.tgt[name] = Math.round(n); else delete TOOLS.tgt[name];
  try { localStorage.setItem('fs_tools_tgt_' + (ACCT || '_'), JSON.stringify(TOOLS.tgt)); } catch (e) {}
  toolsPaint();
}
function toolsHtmlCap(j, stamp) {
  toolsTgtLoad();
  var t = j.total || {};
  var tgSum = 0;
  (j.districts || []).forEach(function (r) { tgSum += Number(TOOLS.tgt[r.name] || 0); });
  var h = '<div class="tkpis">' +
    toolsKpi('在职规模', num(t.active7), '人', '近 7 天有完单' + (stamp ? ' · ' + stamp : ''), 'blue') +
    toolsKpi('5 天有效出勤', num(t.valid5), '人') +
    toolsKpi('今日在跑', num(t.today), '人', '入职 ' + num(t.entry) + ' · 离职 ' + num(t.leave)) +
    toolsKpi('今日首跑', num(t.firstRun), '人', '入职 ' + num(t.entry) + ' 人') +
    '</div>';
  if (tgSum) {
    var gap = num(t.active7) - tgSum;
    var pct = tgSum ? num(t.active7) * 100 / tgSum : 0;
    h += '<div class="tcard tgoal-total"><div class="tgt-head"><span>汇总目标</span>' +
      '<b>' + num(t.active7) + ' / ' + tgSum + ' 人</b></div>' +
      toolsBar(pct, pct >= 100 ? 'green' : 'amber') +
      '<div class="tgt-foot">达成率 <b class="' + (pct >= 100 ? 'g' : 'r') + '">' + pct.toFixed(1) + '%</b>' +
      ' · ' + (gap >= 0 ? '<b class="g">富余 +' + gap + '</b>' : '<b class="r">缺口 ' + (-gap) + '</b>') + '</div></div>';
  }
  h += toolsSub('按商圈片', '目标可手填（存在本机）');
  h += '<div class="tlist">' + (j.districts || []).map(function (r) {
    var tg = Number(TOOLS.tgt[r.name] || 0);
    var gap = tg ? r.active7 - tg : null;
    var rate = tg ? (r.active7 * 100 / tg) : null;
    return '<div class="tcard tcap">' +
      '<div class="tc-head"><div class="tc-name">' + esc(shortArea(r.name)) + '</div>' +
        '<div class="tc-main">' + num(r.active7) + '<em>人在职规模</em></div></div>' +
      '<div class="tc-grid">' +
        toolsCell('5天有效', num(r.valid5)) +
        toolsCell('今日在跑', num(r.today)) +
        toolsCell('今日入职', num(r.entry)) +
        toolsCell('今日首跑', num(r.firstRun)) +
        toolsCell('今日离职', num(r.leave)) +
      '</div>' +
      '<div class="tc-goalbar"><label>规模目标</label>' +
        '<input class="tcap-inp" type="number" inputmode="numeric" min="0" placeholder="填写" data-name="' +
        esc(r.name) + '" value="' + (tg || '') + '">' +
        (tg ? '<span class="tgt-res ' + (gap >= 0 ? 'g' : 'r') + '">' + (gap >= 0 ? '达标 +' + gap : '缺 ' + (-gap)) +
          ' · ' + rate.toFixed(0) + '%</span>' : '<span class="tgt-res dim">未设目标</span>') +
      '</div>' +
      (tg ? toolsBar(rate, rate >= 100 ? 'green' : (rate >= 90 ? 'amber' : 'red')) : '') +
    '</div>';
  }).join('') + '</div>';
  h += '<div class="tnote">' + esc(j.note || '') + '</div>';
  return h;
}


/* ── 管理页入口（打开独立整屏工具页） ──────────────────────────── */
function openT0() { toolsOpen('t0'); }
function openRent() { toolsOpen('rent'); }
function openHealth() { toolsOpen('health'); }
function openVehicle() { toolsOpen('vehicle'); }
function openCap() { toolsOpen('cap'); }
