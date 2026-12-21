/* 三芝國小 五年級「拒絕菸檳毒」問答挑戰 前端（GitHub Pages）
 * 題目、座號和成績都在學校的 Google 試算表；網頁只用 ?k=部署ID 的網址連過去。 */
(function () {
  'use strict';

  // ---------- API ----------
  var params = new URLSearchParams(location.search);
  var k = params.get('k');
  if (k && /^[A-Za-z0-9_-]{20,}$/.test(k)) localStorage.setItem('quizApiKey', k);
  var API_KEY = localStorage.getItem('quizApiKey') || '';
  var API = API_KEY ? 'https://script.google.com/macros/s/' + API_KEY + '/exec' : '';

  function api(action, data) {
    var body = Object.assign({ action: action }, data || {});
    return fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow'
    }).then(function (r) {
      if (!r.ok) throw new Error('連線失敗（' + r.status + '）');
      return r.json();
    });
  }

  // ---------- 小工具 ----------
  var view = document.getElementById('view');
  var topRight = document.getElementById('topRight');
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function $(sel) { return view.querySelector(sel); }
  function shuffle(a) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function fmtTime(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    var m = Math.floor(sec / 60), s = sec % 60;
    return m + ' 分 ' + (s < 10 ? '0' : '') + s + ' 秒';
  }
  function fmtClock(sec) {
    sec = Math.max(0, Math.ceil(sec));
    var m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  var toastTimer = null;
  function toast(msg, bad) {
    var t = document.getElementById('toast');
    t.textContent = msg; t.className = bad ? 'bad' : '';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'hidden'; }, 3200);
  }
  function modal(html, buttons) {
    var m = document.getElementById('modal');
    document.getElementById('modalBody').innerHTML = html;
    var box = document.getElementById('modalBtns');
    box.innerHTML = '';
    buttons.forEach(function (b) {
      var el = document.createElement('button');
      el.className = 'btn ' + (b.cls || '');
      el.textContent = b.label;
      el.onclick = function () { if (b.keep !== true) closeModal(); if (b.fn) b.fn(); };
      box.appendChild(el);
    });
    m.classList.remove('hidden');
  }
  function closeModal() { document.getElementById('modal').classList.add('hidden'); }

  // ---------- 狀態 ----------
  var S = {
    boot: null,
    quiz: null,      // 作答中的資料（也存在 localStorage）
    timer: null,
    busy: false,
    admin: { pw: sessionStorage.getItem('quizAdminPw') || '', cls: null, data: null, timer: null, big: false }
  };
  var SAVE_KEY = 'quizState';
  function saveQuiz() { if (S.quiz) localStorage.setItem(SAVE_KEY, JSON.stringify(S.quiz)); }
  function loadQuiz() {
    try {
      var q = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
      if (q && q.day === new Date().toDateString()) return q;
    } catch (e) {}
    return null;
  }
  function clearQuiz() { localStorage.removeItem(SAVE_KEY); S.quiz = null; }
  function stopTimers() {
    clearInterval(S.timer); S.timer = null;
    clearInterval(S.admin.timer); S.admin.timer = null;
  }

  // ---------- 開始 ----------
  function init() {
    if (!API) {
      view.innerHTML = '<div class="panel center"><h2>網址不完整</h2><p>請使用學務處提供的完整連結開啟（網址後面有 ?k=…）。</p></div>';
      return;
    }
    if (location.hash === '#teacher') return showAdminLogin();
    var saved = loadQuiz();
    if (saved && saved.phase === 'done') { S.quiz = saved; return showResult(); }
    if (saved && saved.token) { S.quiz = saved; return resumeQuiz(); }
    showHome();
  }
  window.addEventListener('hashchange', function () { stopTimers(); init(); });

  function setTop(html) { topRight.innerHTML = html || ''; }

  function loading(msg) { view.innerHTML = '<div class="panel center"><p class="loading">' + esc(msg || '載入中…') + '</p></div>'; }

  // ---------- 學生首頁 ----------
  function showHome() {
    stopTimers();
    setTop('<button class="btn ghost small" id="toTeacher">老師</button>');
    document.getElementById('toTeacher').onclick = function () { location.hash = '#teacher'; };
    loading();
    api('boot').then(function (b) {
      if (!b.ok) throw new Error(b.error);
      S.boot = b;
      var opts = b.classes.map(function (c) { return '<option value="' + esc(c.cls) + '">' + esc(c.cls) + '</option>'; }).join('');
      view.innerHTML =
        '<div class="panel homePanel">' +
        '<h1>五年級問答挑戰</h1>' +
        '<p class="rules">共 <b>15 題</b>，限時 <b>' + Math.round(b.limit / 60) + ' 分鐘</b>。每題答對得 10 分；同一題答錯會扣分（第 1 次扣 1 分、第 2 次扣 2 分…），要答對才能到下一題。</p>' +
        '<div class="field"><label>班級</label><select id="cls"><option value="">請選擇</option>' + opts + '</select></div>' +
        '<div class="field"><label>座號</label><select id="seat" disabled><option value="">先選班級</option></select></div>' +
        '<div class="field"><label>暱稱</label><input type="text" id="nick" maxlength="8" placeholder="最多 8 個字" autocomplete="off"></div>' +
        '<div class="err" id="err"></div>' +
        '<button class="btn primary big" id="go">開始作答</button>' +
        '</div>';
      $('#cls').onchange = function () {
        var c = b.classes.filter(function (x) { return x.cls === $('#cls').value; })[0];
        var s = $('#seat');
        if (!c) { s.innerHTML = '<option value="">先選班級</option>'; s.disabled = true; return; }
        s.innerHTML = '<option value="">請選擇</option>' + c.seats.map(function (n) { return '<option value="' + n + '">' + n + ' 號</option>'; }).join('');
        s.disabled = false;
      };
      $('#go').onclick = startQuiz;
      $('#nick').onkeydown = function (e) { if (e.key === 'Enter') startQuiz(); };
    }).catch(function (e) {
      view.innerHTML = '<div class="panel center"><h2>連不上</h2><p>' + esc(e.message) + '</p><button class="btn primary" id="retry">再試一次</button></div>';
      $('#retry').onclick = function () { showHome(); };
    });
  }

  function newToken() {
    var a = new Uint8Array(12); (window.crypto || window.msCrypto).getRandomValues(a);
    return Array.prototype.map.call(a, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
  }

  function startQuiz() {
    if (S.busy) return;
    var cls = $('#cls').value, seat = $('#seat').value, nick = $('#nick').value.trim();
    var err = $('#err');
    if (!cls) { err.textContent = '請選班級'; return; }
    if (!seat) { err.textContent = '請選座號'; return; }
    if (!nick) { err.textContent = '請輸入暱稱'; return; }
    if (Array.from(nick).length > 8) { err.textContent = '暱稱最多 8 個字'; return; }
    err.textContent = '';
    var token = newToken();
    S.busy = true; $('#go').disabled = true; $('#go').textContent = '連線中…';
    api('start', { cls: cls, seat: Number(seat), nick: nick, token: token }).then(function (r) {
      S.busy = false;
      if (!r.ok) { err.textContent = r.error; $('#go').disabled = false; $('#go').textContent = '開始作答'; return; }
      if (r.done) {
        S.quiz = { day: new Date().toDateString(), cls: cls, seat: Number(seat), phase: 'done', result: r.result, questions: r.questions };
        saveQuiz();
        return showResult();
      }
      setupQuiz(r, cls, Number(seat), token);
    }).catch(function (e) {
      S.busy = false; err.textContent = '連線失敗，請再按一次（' + e.message + '）';
      $('#go').disabled = false; $('#go').textContent = '開始作答';
    });
  }

  function setupQuiz(r, cls, seat, token) {
    var qs = r.questions;
    var order = shuffle(qs.map(function (q) { return q.id; }));
    var opt = {};
    qs.forEach(function (q) { opt[q.id] = q.type === 'tf' ? q.options.slice() : shuffle(q.options); });
    S.quiz = {
      day: new Date().toDateString(), cls: cls, seat: seat, token: token, nick: r.nick,
      questions: qs, order: order, opt: opt, idx: 0,
      wrongs: {},           // 已答對題目：答錯次數
      cur: { tried: [] },    // 目前這題點錯過的選項
      startMs: r.startMs, offset: r.nowMs - Date.now(), limit: r.limit,
      phase: 'doing'
    };
    saveQuiz();
    showQuestion();
    startClock();
  }

  function resumeQuiz() {
    var q = S.quiz;
    q.phase = 'doing';
    loading('接著作答…');
    api('start', { cls: q.cls, seat: q.seat, token: q.token, nick: q.nick }).then(function (r) {
      if (!r.ok) {
        clearQuiz();
        modal('<p>' + esc(r.error) + '</p>', [{ label: '回首頁', cls: 'primary', fn: function () { showHome(); } }]);
        return;
      }
      if (r.done) { finishWith(r.result); return; }
      q.startMs = r.startMs; q.offset = r.nowMs - Date.now(); q.limit = r.limit;
      // 以答得比較多的那一份為準
      if (Object.keys(r.wrongs || {}).length > Object.keys(q.wrongs).length) {
        q.wrongs = r.wrongs;
        var answered = q.order.filter(function (id) { return id in q.wrongs; });
        q.order = answered.concat(q.order.filter(function (id) { return !(id in q.wrongs); }));
        q.idx = answered.length; q.cur = { tried: [] };
      }
      saveQuiz();
      if (q.idx >= q.order.length) return submitQuiz();
      showQuestion();
      startClock();
    }).catch(function () {
      // 連不上也先讓學生繼續，交卷時再送
      showQuestion();
      startClock();
    });
  }

  function remaining() {
    var q = S.quiz;
    return q.limit - ((Date.now() + q.offset) - q.startMs) / 1000;
  }

  function startClock() {
    clearInterval(S.timer);
    tick();
    S.timer = setInterval(tick, 250);
  }
  function tick() {
    var q = S.quiz;
    if (!q || q.phase !== 'doing') return;
    var left = remaining();
    var el = document.getElementById('clock');
    if (el) {
      el.textContent = fmtClock(left);
      el.className = 'clock' + (left <= 60 ? ' warn' : '');
    }
    if (left <= 0) { clearInterval(S.timer); submitQuiz(true); }
  }

  function currentScore() {
    var q = S.quiz, total = 0;
    Object.keys(q.wrongs).forEach(function (id) { var w = q.wrongs[id]; total += 10 - w * (w + 1) / 2; });
    return total;
  }
  function qById(id) { return S.quiz.questions.filter(function (x) { return x.id === id; })[0]; }

  function showQuestion() {
    var q = S.quiz;
    if (q.idx >= q.order.length) return submitQuiz();
    var item = qById(q.order[q.idx]);
    setTop('<span class="who">' + esc(q.cls) + ' 班 ' + q.seat + ' 號 ' + esc(q.nick || '') + '</span>');
    var opts = q.opt[item.id].map(function (o, i) {
      var tried = q.cur.tried.indexOf(o) >= 0;
      var label = item.type === 'tf' ? (o === '對' ? '○ 對' : '✕ 錯') : (String.fromCharCode(65 + i) + '. ' + o);
      return '<button class="opt' + (item.type === 'tf' ? ' tf' : '') + (tried ? ' wrong' : '') + '" data-o="' + esc(o) + '"' + (tried ? ' disabled' : '') + '>' + esc(label) + '</button>';
    }).join('');
    view.innerHTML =
      '<div class="quizBar">' +
      '<div class="prog">第 <b>' + (q.idx + 1) + '</b> / ' + q.order.length + ' 題</div>' +
      '<div class="clock" id="clock">' + fmtClock(remaining()) + '</div>' +
      '<div class="score">目前 <b id="scoreNow">' + currentScore() + '</b> 分</div>' +
      '</div>' +
      '<div class="progLine"><div style="width:' + (q.idx / q.order.length * 100) + '%"></div></div>' +
      '<div class="qCard">' +
      '<div class="qType">' + (item.type === 'tf' ? '是非題' : '選擇題') + '</div>' +
      '<div class="qText">' + esc(item.text) + '</div>' +
      '<div class="opts' + (item.type === 'tf' ? ' tfRow' : '') + '">' + opts + '</div>' +
      '<div class="feedback" id="fb"></div>' +
      '</div>';
    view.querySelectorAll('.opt').forEach(function (b) {
      b.onclick = function () { choose(item, b.getAttribute('data-o'), b); };
    });
  }

  var locked = false;
  function choose(item, o, btn) {
    var q = S.quiz;
    if (locked || q.phase !== 'doing') return;
    var fb = document.getElementById('fb');
    if (o === item.answer) {
      locked = true;
      var w = q.cur.tried.length;
      q.wrongs[item.id] = w;
      q.idx++; q.cur = { tried: [] };
      saveQuiz();
      btn.classList.add('right');
      view.querySelectorAll('.opt').forEach(function (b) { b.disabled = true; });
      fb.innerHTML = '<span class="good">答對了！這題得 ' + (10 - w * (w + 1) / 2) + ' 分</span>';
      document.getElementById('scoreNow').textContent = currentScore();
      sendProgress();
      setTimeout(function () {
        locked = false;
        if (q.phase !== 'doing') return;
        if (q.idx >= q.order.length) submitQuiz(); else showQuestion();
      }, 900);
    } else {
      q.cur.tried.push(o);
      saveQuiz();
      btn.classList.add('wrong'); btn.disabled = true;
      var n = q.cur.tried.length;
      fb.innerHTML = '<span class="bad">答錯了，扣 ' + n + ' 分，再想想看！</span>';
      fb.classList.remove('shake'); void fb.offsetWidth; fb.classList.add('shake');
    }
  }

  var progressPending = false, progressAgain = false;
  function sendProgress() {
    var q = S.quiz;
    if (progressPending) { progressAgain = true; return; }
    progressPending = true;
    api('progress', { cls: q.cls, seat: q.seat, token: q.token, wrongs: q.wrongs }).then(function (r) {
      progressPending = false;
      if (r.ok && r.done && q.phase === 'doing') { finishWith(r.result); return; }
      if (!r.ok && q.phase === 'doing') {
        q.phase = 'stopped'; clearInterval(S.timer); clearQuiz();
        modal('<p>' + esc(r.error) + '</p>', [{ label: '回首頁', cls: 'primary', fn: function () { showHome(); } }]);
        return;
      }
      if (progressAgain) { progressAgain = false; sendProgress(); }
    }).catch(function () { progressPending = false; });
  }

  function submitQuiz(timeUp) {
    var q = S.quiz;
    if (!q || q.phase === 'submitting' || q.phase === 'done') return;
    q.phase = 'submitting'; saveQuiz();
    clearInterval(S.timer);
    view.innerHTML = '<div class="panel center"><h2>' + (timeUp ? '時間到！' : '全部完成！') + '</h2><p class="loading">交卷中…</p></div>';
    var tries = 0;
    (function send() {
      tries++;
      api('submit', { cls: q.cls, seat: q.seat, token: q.token, wrongs: q.wrongs }).then(function (r) {
        if (!r.ok) {
          clearQuiz();
          modal('<p>' + esc(r.error) + '</p>', [{ label: '回首頁', cls: 'primary', fn: function () { showHome(); } }]);
          return;
        }
        finishWith(r.result);
      }).catch(function () {
        var p = view.querySelector('.loading');
        if (p) p.textContent = '網路不穩，正在重新交卷（第 ' + tries + ' 次）… 請不要關掉網頁';
        setTimeout(send, 3000);
      });
    })();
  }

  function finishWith(result) {
    var q = S.quiz;
    clearInterval(S.timer);
    q.phase = 'done'; q.result = result;
    saveQuiz();
    showResult();
  }

  function showResult() {
    var q = S.quiz, r = q.result;
    setTop('<span class="who">' + esc(q.cls) + ' 班 ' + q.seat + ' 號 ' + esc(r.nick || q.nick || '') + '</span>');
    var list = (q.questions || []).map(function (item) {
      var answered = r.wrongs && (item.id in r.wrongs);
      var w = answered ? r.wrongs[item.id] : null;
      var tag = !answered ? '<span class="tag gray">沒有作答</span>'
        : (w === 0 ? '<span class="tag ok">一次答對</span>' : '<span class="tag warn">答錯 ' + w + ' 次</span>');
      return '<li><div class="rq">' + esc(item.text) + ' ' + tag + '</div><div class="rn">' + esc(item.note || ('答案：' + item.answer)) + '</div></li>';
    }).join('');
    view.innerHTML =
      '<div class="resultTop">' +
      '<div class="bigScore">' + r.score + '<small> 分</small></div>' +
      '<div class="resultMeta">完成 ' + r.answered + ' / ' + r.total + ' 題　用時 ' + fmtTime(r.time) + '</div>' +
      '<div class="resultMsg">交卷完成！請等老師公布排名。</div>' +
      '</div>' +
      '<div class="panel review"><h2>重點複習</h2><ol>' + list + '</ol></div>' +
      '<div class="nextWrap"><button class="btn ghost small" id="next">換下一位同學</button></div>';
    $('#next').onclick = function () {
      modal('<p>確定要換下一位？這一頁的成績已經交出去了，不會不見。</p>', [
        { label: '取消', cls: 'ghost' },
        { label: '換下一位', cls: 'primary', fn: function () { clearQuiz(); showHome(); } }
      ]);
    };
  }

  // ======================= 老師 =======================
  function showAdminLogin() {
    stopTimers();
    setTop('<button class="btn ghost small" id="toStudent">學生作答頁</button>');
    document.getElementById('toStudent').onclick = function () { location.hash = ''; };
    if (S.admin.pw) return adminEnter(S.admin.pw, true);
    view.innerHTML =
      '<div class="panel homePanel"><h1>老師頁</h1>' +
      '<div class="field"><label>管理密碼</label><input type="password" id="pw" autocomplete="off"></div>' +
      '<div class="err" id="err"></div>' +
      '<button class="btn primary big" id="login">進入</button></div>';
    $('#login').onclick = function () { adminEnter($('#pw').value.trim()); };
    $('#pw').onkeydown = function (e) { if (e.key === 'Enter') adminEnter($('#pw').value.trim()); };
    $('#pw').focus();
  }

  function adminEnter(pw, silent) {
    loading();
    api('adminLogin', { pw: pw }).then(function (r) {
      if (!r.ok) {
        S.admin.pw = ''; sessionStorage.removeItem('quizAdminPw');
        showAdminLogin();
        if (!silent) $('#err').textContent = r.error;
        return;
      }
      S.admin.pw = pw; sessionStorage.setItem('quizAdminPw', pw);
      S.admin.classes = r.classes;
      if (!S.admin.cls) S.admin.cls = r.classes[0] && r.classes[0].cls;
      adminLoad();
    }).catch(function (e) {
      view.innerHTML = '<div class="panel center"><h2>連不上</h2><p>' + esc(e.message) + '</p><button class="btn primary" id="retry">再試一次</button></div>';
      $('#retry').onclick = function () { adminEnter(pw, silent); };
    });
  }

  function adminCall(action, data) {
    return api(action, Object.assign({ pw: S.admin.pw, cls: S.admin.cls }, data || {})).then(function (r) {
      if (!r.ok) throw new Error(r.error);
      S.admin.data = r;
      return r;
    });
  }

  function adminLoad() {
    clearInterval(S.admin.timer);
    adminCall('adminClass').then(renderAdmin).catch(function (e) { toast(e.message, true); });
    S.admin.timer = setInterval(function () {
      if (!document.getElementById('modal').classList.contains('hidden')) return;
      adminCall('adminClass').then(renderAdmin).catch(function () {});
    }, 5000);
  }

  function renderAdmin() {
    if (S.admin.big) return renderBig();
    var d = S.admin.data;
    setTop('<button class="btn ghost small" id="toStudent">學生作答頁</button><button class="btn ghost small" id="logout">登出</button>');
    document.getElementById('toStudent').onclick = function () { location.hash = ''; };
    document.getElementById('logout').onclick = function () {
      S.admin.pw = ''; sessionStorage.removeItem('quizAdminPw'); stopTimers(); showAdminLogin();
    };
    var cnt = { none: 0, doing: 0, done: 0 };
    d.seats.forEach(function (s) { if (s.status === '已交卷') cnt.done++; else if (s.status === '作答中') cnt.doing++; else cnt.none++; });
    var tabs = S.admin.classes.map(function (c) {
      return '<button class="tab' + (c.cls === d.cls ? ' on' : '') + '" data-c="' + esc(c.cls) + '">' + esc(c.cls) + '</button>';
    }).join('');
    var grid = d.seats.map(function (s) {
      var st = s.status === '已交卷' ? 'done' : (s.status === '作答中' ? 'doing' : 'none');
      var line = st === 'done' ? (s.score + ' 分・' + fmtTime(s.time))
        : st === 'doing' ? ('第 ' + Math.min(s.answered + 1, d.total) + ' / ' + d.total + ' 題')
          : '未開始';
      return '<button class="seat ' + st + '" data-s="' + s.seat + '">' +
        '<div class="sn">' + s.seat + ' 號</div>' +
        '<div class="nk">' + (s.nick ? esc(s.nick) + (s.hidden ? '（已隱藏）' : '') : '&nbsp;') + '</div>' +
        '<div class="sl">' + line + '</div></button>';
    }).join('');
    view.innerHTML =
      '<div class="tabs">' + tabs + '</div>' +
      '<div class="adminHead">' +
      '<div class="openState ' + (d.open ? 'on' : 'off') + '">' + esc(d.cls) + (d.open ? ' 開放作答中' : ' 尚未開放') + '</div>' +
      (d.open ? '<button class="btn danger big" id="close">結束作答</button>' : '<button class="btn primary big" id="open">開放作答</button>') +
      '<div class="counts">未開始 <b>' + cnt.none + '</b>　作答中 <b>' + cnt.doing + '</b>　已交卷 <b>' + cnt.done + '</b></div>' +
      '</div>' +
      '<div class="adminBtns">' +
      '<button class="btn primary" id="big">顯示排名（大螢幕）</button>' +
      '<button class="btn" id="csv">下載成績</button>' +
      '<button class="btn ghost" id="clear">清空本班成績</button>' +
      '<span class="hint">點座號可以重做、改暱稱或隱藏暱稱</span>' +
      '</div>' +
      '<div class="seatGrid">' + grid + '</div>';
    view.querySelectorAll('.tab').forEach(function (b) {
      b.onclick = function () { S.admin.cls = b.getAttribute('data-c'); loading(); adminLoad(); };
    });
    if ($('#open')) $('#open').onclick = function () {
      adminCall('adminOpen', { open: true }).then(function () { renderAdmin(); toast(d.cls + ' 已開放，學生可以開始作答'); }).catch(function (e) { toast(e.message, true); });
    };
    if ($('#close')) $('#close').onclick = function () {
      modal('<p>確定結束 ' + esc(d.cls) + ' 的作答？<br>還在作答的學生會依目前進度自動交卷。</p>', [
        { label: '取消', cls: 'ghost' },
        { label: '結束作答', cls: 'danger', fn: function () { adminCall('adminOpen', { open: false }).then(renderAdmin).catch(function (e) { toast(e.message, true); }); } }
      ]);
    };
    $('#big').onclick = function () { S.admin.big = true; renderBig(); };
    $('#csv').onclick = downloadCsv;
    $('#clear').onclick = function () {
      modal('<p>確定清空 ' + esc(d.cls) + ' 全部的作答紀錄？<br>清空後不能復原，也會改回「尚未開放」。</p>', [
        { label: '取消', cls: 'ghost' },
        { label: '清空', cls: 'danger', fn: function () { adminCall('adminClear').then(function () { renderAdmin(); toast('已清空'); }).catch(function (e) { toast(e.message, true); }); } }
      ]);
    };
    view.querySelectorAll('.seat').forEach(function (b) {
      b.onclick = function () { seatMenu(Number(b.getAttribute('data-s'))); };
    });
  }

  function seatMenu(seat) {
    var d = S.admin.data;
    var s = d.seats.filter(function (x) { return x.seat === seat; })[0];
    if (!s) return;
    modal(
      '<h3>' + esc(d.cls) + ' 班 ' + seat + ' 號</h3>' +
      '<p>狀態：' + esc(s.status) + (s.status === '已交卷' ? '（' + s.score + ' 分）' : '') + '</p>' +
      '<div class="field"><label>暱稱</label><input type="text" id="mNick" maxlength="8" value="' + esc(s.nick) + '"></div>' +
      '<label class="chk"><input type="checkbox" id="mHide"' + (s.hidden ? ' checked' : '') + '> 排名上隱藏暱稱（只顯示座號）</label>',
      [
        { label: '取消', cls: 'ghost' },
        { label: '重做這個座號', cls: 'danger', fn: function () {
          modal('<p>確定讓 ' + seat + ' 號重做？他的分數會清掉，要重新開始作答。</p>', [
            { label: '取消', cls: 'ghost' },
            { label: '重做', cls: 'danger', fn: function () { adminCall('adminReset', { seat: seat }).then(function () { renderAdmin(); toast(seat + ' 號可以重新作答了'); }).catch(function (e) { toast(e.message, true); }); } }
          ]);
        } },
        { label: '儲存暱稱', cls: 'primary', fn: function () {
          var nick = document.getElementById('mNick').value, hide = document.getElementById('mHide').checked;
          adminCall('adminNick', { seat: seat, nick: nick, hidden: hide }).then(renderAdmin).catch(function (e) { toast(e.message, true); });
        } }
      ]);
  }

  function nickShown(s) { return (s.hidden || !s.nick) ? '' : s.nick; }

  function renderBig() {
    var d = S.admin.data;
    document.body.classList.add('bigMode');
    var doing = d.seats.filter(function (s) { return s.status === '作答中'; }).length;
    var rows = d.ranking.map(function (s) {
      var medal = s.rank <= 3 ? ' top' + s.rank : '';
      return '<div class="rRow' + medal + '"><div class="rk">' + s.rank + '</div>' +
        '<div class="rn">' + s.seat + ' 號 <span>' + esc(nickShown(s)) + '</span></div>' +
        '<div class="rs">' + s.score + ' 分</div><div class="rt">' + fmtTime(s.time) + '</div></div>';
    }).join('');
    view.innerHTML =
      '<div class="bigWrap">' +
      '<div class="bigTitle">' + esc(d.cls) + ' 班 問答挑戰排名</div>' +
      '<div class="bigSub">已交卷 ' + d.ranking.length + ' 人' + (doing ? '　還有 ' + doing + ' 人作答中' : '') + '　（同分比用時）</div>' +
      (rows ? '<div class="rankGrid' + (d.ranking.length > 13 ? ' two' : '') + '">' + rows + '</div>' : '<div class="empty">還沒有人交卷</div>') +
      '</div><button class="btn ghost small backFloat" id="back">回老師頁</button>';
    $('#back').onclick = function () { S.admin.big = false; document.body.classList.remove('bigMode'); renderAdmin(); };
  }

  function downloadCsv() {
    var d = S.admin.data;
    var lines = [['名次', '座號', '暱稱', '分數', '用時(秒)', '完成題數', '總答錯次數', '狀態']];
    var ranked = {};
    d.ranking.forEach(function (s) { ranked[s.seat] = s.rank; });
    d.seats.slice().sort(function (a, b) {
      var ra = ranked[a.seat] || 999, rb = ranked[b.seat] || 999;
      return (ra - rb) || (a.seat - b.seat);
    }).forEach(function (s) {
      lines.push([ranked[s.seat] || '', s.seat, s.nick, s.score == null ? '' : s.score, s.time == null ? '' : s.time, s.answered, s.wrongTotal, s.status]);
    });
    var csv = '\ufeff' + lines.map(function (r) {
      return r.map(function (v) { v = String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(',');
    }).join('\r\n');
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = d.cls + '_問答成績.csv';
    document.body.appendChild(a); a.click(); a.remove();
  }

  init();
})();
