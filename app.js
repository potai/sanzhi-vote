/* 三芝國小 模範生校代表投票 前端（GitHub Pages）
 * 學校的資料都在 Google 試算表；這個網頁只用 ?k=部署ID 的網址連過去，程式碼裡沒有任何學生資料。 */
(function () {
  'use strict';

  // ---------- API 位址 ----------
  var params = new URLSearchParams(location.search);
  var k = params.get('k');
  if (k && /^[A-Za-z0-9_-]{20,}$/.test(k)) {
    localStorage.setItem('voteApiKey', k);
  }
  var API_KEY = localStorage.getItem('voteApiKey') || '';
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

  // ---------- 狀態 ----------
  var S = {
    boot: null,           // 候選人、班級
    cls: null, code: null,
    cs: null,             // 班級狀態
    queue: [],            // 還沒投的座號（依序）
    phase: 'wait',        // wait | sending | done
    paused: false,
    msg: '', msgBad: false,
    view: 'home',
    adminPw: null, admin: null, adminTimer: null
  };

  var $view = document.getElementById('view');
  var $top = document.getElementById('topRight');

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function cand(no) { return S.boot.candidates[no - 1]; }
  function toast(t) {
    var el = document.getElementById('toast');
    el.textContent = t; el.classList.remove('hidden');
    clearTimeout(toast._t); toast._t = setTimeout(function () { el.classList.add('hidden'); }, 2600);
  }
  function confirmBox(html) {
    return new Promise(function (resolve) {
      var m = document.getElementById('modal');
      document.getElementById('modalText').innerHTML = html;
      m.classList.remove('hidden');
      function done(v) {
        m.classList.add('hidden');
        document.getElementById('modalYes').onclick = null;
        document.getElementById('modalNo').onclick = null;
        resolve(v);
      }
      document.getElementById('modalYes').onclick = function () { done(true); };
      document.getElementById('modalNo').onclick = function () { done(false); };
    });
  }
  function beep() {
    try {
      var C = window.AudioContext || window.webkitAudioContext;
      if (!C) return;
      beep.ctx = beep.ctx || new C();
      var ctx = beep.ctx, t = ctx.currentTime;
      [880, 1320].forEach(function (f, i) {
        var o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = f; o.type = 'sine';
        g.gain.setValueAtTime(0.0001, t + i * 0.14);
        g.gain.exponentialRampToValueAtTime(0.3, t + i * 0.14 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.14 + 0.25);
        o.connect(g); g.connect(ctx.destination);
        o.start(t + i * 0.14); o.stop(t + i * 0.14 + 0.3);
      });
    } catch (e) { /* 沒聲音也沒關係 */ }
  }
  function saveSession() {
    localStorage.setItem('voteSession', JSON.stringify({ cls: S.cls, code: S.code, day: new Date().toDateString() }));
  }
  function loadSession() {
    try {
      var s = JSON.parse(localStorage.getItem('voteSession') || 'null');
      if (s && s.day === new Date().toDateString()) return s;
    } catch (e) {}
    return null;
  }
  function clearSession() { localStorage.removeItem('voteSession'); S.cls = S.code = null; S.cs = null; }

  // ---------- 頂端按鈕 ----------
  function setTop(html) { $top.innerHTML = html || ''; }
  document.getElementById('brandHome').onclick = function () { go('home'); };

  function go(view) {
    S.view = view;
    if (view !== 'admin' && S.adminTimer) { clearInterval(S.adminTimer); S.adminTimer = null; }
    render();
  }

  function render() {
    removeOverlays();
    var v = S.view;
    if (v === 'home') return renderHome();
    if (v === 'enter') return renderEnter();
    if (v === 'mode') return renderMode();
    if (v === 'vote') return renderVote();
    if (v === 'tally') return renderTally();
    if (v === 'status') return renderStatus();
    if (v === 'adminLogin') return renderAdminLogin();
    if (v === 'staff') return renderStaff();
    if (v === 'admin') return renderAdmin();
  }

  function removeOverlays() {
    document.querySelectorAll('.fullDone, .fullBusy').forEach(function (n) { n.remove(); });
  }

  // ---------- 首頁 ----------
  function renderHome() {
    setTop('<button class="btn" id="goStaff">教職員投票（不含導師）</button><button class="btn primary" id="goVote">進入投票</button>');
    document.getElementById('goStaff').onclick = function () { S.staff = null; go('staff'); };
    document.getElementById('goVote').onclick = function () {
      var s = loadSession();
      if (s) { S.cls = s.cls; S.code = s.code; return enter(true); }
      go('enter');
    };
    var b = S.boot;
    var html = '';
    if (!b.open) html += '<div class="banner">投票已結束</div>';
    html += '<div class="homeHead"><h1>認識五位模範生</h1>' +
      '<button class="btn big primary" id="playAll">▶ 播放全部介紹</button></div><div class="cards">';
    b.candidates.forEach(function (c) {
      html += '<div class="card">' +
        '<div class="photo"><img src="' + esc(c.photo) + '" alt=""></div>' +
        '<div class="info" style="background:' + esc(c.color) + '">' +
        '<div class="nameRow"><div class="no" style="color:' + esc(c.color) + '">' + c.no + '</div>' +
        '<div class="name">' + esc(c.cls) + ' ' + esc(c.name) + '</div></div>' +
        '<div class="slogan">' + esc(c.slogan) + '</div>' +
        '<button class="btn play" data-video="' + esc(c.video) + '">▶ 播放介紹</button></div></div>';
    });
    html += '</div><div style="text-align:right;margin-top:0.8em"><button class="btn small ghost" id="goAdmin">後台</button></div>';
    $view.innerHTML = html;
    document.getElementById('playAll').onclick = function () { playVideo(b.allVideo); };
    $view.querySelectorAll('[data-video]').forEach(function (btn) {
      btn.onclick = function () { playVideo(btn.getAttribute('data-video')); };
    });
    document.getElementById('goAdmin').onclick = function () { go(S.adminPw ? 'admin' : 'adminLogin'); };
  }

  function playVideo(id) {
    var f = document.getElementById('videoFrame');
    f.src = 'https://drive.google.com/file/d/' + encodeURIComponent(id) + '/preview';
    document.getElementById('videoLayer').classList.remove('hidden');
  }
  function closeVideo() {
    document.getElementById('videoFrame').src = 'about:blank';
    document.getElementById('videoLayer').classList.add('hidden');
  }
  document.getElementById('videoClose').onclick = closeVideo;

  // ---------- 進入投票 ----------
  function renderEnter() {
    setTop('<button class="btn ghost" id="back">回首頁</button>');
    document.getElementById('back').onclick = function () { go('home'); };
    var opts = '<option value="">請選擇班級</option>' + S.boot.classes.map(function (c) {
      return '<option value="' + esc(c) + '">' + esc(c) + (/^\d{3}$/.test(c) ? ' 班' : '') + '</option>';
    }).join('');
    $view.innerHTML = '<div class="panel"><h2>進入投票</h2>' +
      '<div class="field"><label>班級</label><select id="selCls">' + opts + '</select></div>' +
      '<div class="field"><label>班級代碼</label><input type="password" id="inCode" inputmode="numeric" maxlength="8" autocomplete="off"></div>' +
      '<div class="err" id="enterErr"></div>' +
      '<button class="btn big primary" id="btnEnter">進入</button></div>';
    var go1 = function () {
      S.cls = document.getElementById('selCls').value;
      S.code = document.getElementById('inCode').value.trim();
      if (!S.cls) return (document.getElementById('enterErr').textContent = '請先選班級');
      if (!S.code) return (document.getElementById('enterErr').textContent = '請輸入班級代碼');
      enter(false);
    };
    document.getElementById('btnEnter').onclick = go1;
    document.getElementById('inCode').onkeydown = function (e) { if (e.key === 'Enter') go1(); };
  }

  function enter(fromSaved) {
    var btn = document.getElementById('btnEnter');
    if (btn) { btn.disabled = true; btn.textContent = '確認中…'; }
    api('enter', { cls: S.cls, code: S.code }).then(function (r) {
      if (!r.ok) {
        if (fromSaved) { clearSession(); go('enter'); return; }
        document.getElementById('enterErr').textContent = r.error;
        if (btn) { btn.disabled = false; btn.textContent = '進入'; }
        return;
      }
      saveSession();
      applyState(r);
      go('mode');
    }).catch(function (e) {
      if (fromSaved) { go('enter'); }
      var el = document.getElementById('enterErr');
      if (el) el.textContent = '連不上伺服器，請再試一次（' + e.message + '）';
      if (btn) { btn.disabled = false; btn.textContent = '進入'; }
    });
  }

  function applyState(r) {
    S.cs = r;
    // 保留「跳過」排到後面的順序
    var pending = r.seats.filter(function (s) { return s.st === ''; }).map(function (s) { return s.seat; });
    var keep = S.queue.filter(function (x) { return pending.indexOf(x) >= 0; });
    pending.forEach(function (x) { if (keep.indexOf(x) < 0) keep.push(x); });
    // 沒被跳過的照座號排前面
    var skipped = S.skipped || [];
    var normal = keep.filter(function (x) { return skipped.indexOf(x) < 0; }).sort(function (a, b) { return a - b; });
    var later = keep.filter(function (x) { return skipped.indexOf(x) >= 0; });
    S.queue = normal.concat(later);
  }

  function classTitle() { return S.cls === '測試' ? '測試班' : (/^\d{3}$/.test(S.cls) ? S.cls + ' 班' : S.cls); }
  function lab(si, no) { return si ? (si.label || (no + ' 號 ' + si.name)) : no + ' 號'; }

  // ---------- 選擇方式 ----------
  function renderMode() {
    setTop('<span class="muted">' + esc(classTitle()) + '</span><button class="btn ghost" id="leave">離開</button>');
    document.getElementById('leave').onclick = leaveClass;
    var cur = S.cs && S.cs.mode;
    var curTag = '<span class="cur">目前使用</span>';
    var note = '';
    if (cur === '投票') note = '本班目前用學生按鍵投票（已完成 ' + (S.cs.voted + S.cs.absent) + ' / ' + S.cs.total + '）。點同一個方式就繼續；換另一個方式會清掉已經投的票。';
    else if (cur === '輸入') note = '本班目前用直接輸入總票數' + (S.cs.tally ? '（已送出）' : '') + '。點同一個方式就繼續或修改；換另一個方式會清掉已經填的票數。';
    $view.innerHTML = '<div class="panel"><h2>' + esc(classTitle()) + '：選擇投票方式</h2>' +
      (note ? '<div class="note">' + esc(note) + '</div>' : '') +
      '<div class="modes">' +
      '<button class="modeCard' + (cur === '投票' ? ' current' : '') + '" id="mVote"><h3>學生按鍵投票' + (cur === '投票' ? curTag : '') + '</h3><div>學生依座號輪流到電腦按數字鍵 1–5。畫面只顯示「幾號 投票完成」，不會顯示投給誰。</div></button>' +
      '<button class="modeCard' + (cur === '輸入' ? ' current' : '') + '" id="mTally"><h3>直接輸入總票數' + (cur === '輸入' ? curTag : '') + '</h3><div>班上已經用舉手或紙本投完，老師把各候選人的票數填進來。</div></button>' +
      '</div><div class="err" id="modeErr"></div></div>';
    document.getElementById('mVote').onclick = function () { chooseMode('投票'); };
    document.getElementById('mTally').onclick = function () { chooseMode('輸入'); };
  }

  function chooseMode(mode, confirmed) {
    if (S.cs && S.cs.mode === mode) {
      if (mode === '輸入') return go('tally');
      return go(S.cs.done ? 'status' : 'vote');
    }
    api('setMode', { cls: S.cls, code: S.code, mode: mode, confirm: !!confirmed }).then(function (r) {
      if (r.needConfirm) {
        return confirmBox('切換投票方式會<b>清掉本班已經投的票</b>，確定要切換嗎？').then(function (ok) {
          if (ok) chooseMode(mode, true);
        });
      }
      if (!r.ok) { var el = document.getElementById('modeErr'); if (el) el.textContent = r.error; else toast(r.error); return; }
      S.skipped = []; S.queue = [];
      applyState(r);
      go(mode === '輸入' ? 'tally' : 'vote');
    }).catch(function (e) { toast('連不上伺服器：' + e.message); });
  }

  function leaveClass() {
    clearSession();
    S.queue = []; S.skipped = [];
    go('home');
  }

  // ---------- 按鍵投票 ----------
  function current() { return S.queue[0]; }
  function seatInfo(no) {
    var arr = S.cs ? S.cs.seats : [];
    for (var i = 0; i < arr.length; i++) if (arr[i].seat === no) return arr[i];
    return null;
  }
  function doneCount() { return S.cs.seats.filter(function (s) { return s.st !== ''; }).length; }

  function renderVote() {
    S.phase = 'wait';
    setTop('<span class="muted">' + esc(classTitle()) + '</span>');
    if (!S.cs.open) {
      $view.innerHTML = '<div class="pausedNote">投票已結束</div>';
      return;
    }
    if (!current()) { return refreshAndFinish(); }
    var c = current(), si = seatInfo(c);
    var mini = S.boot.candidates.map(function (x) {
      return '<div class="miniCard" style="background:' + esc(x.color) + '"><img src="' + esc(x.photo) + '" alt="">' +
        '<div class="key">' + x.no + '</div><div class="nm">' + esc(x.name) + '</div></div>';
    }).join('');
    $view.innerHTML = '<div class="voteWrap">' +
      '<div class="voteTop"><div class="progress">' + esc(classTitle()) + '　已完成 ' + doneCount() + ' / ' + S.cs.total + '</div>' +
      '<div class="teacherBtns">' +
      '<button class="btn small" id="tSkip" title="這一號暫時不在，排到最後">跳過</button>' +
      '<button class="btn small" id="tAbsent">缺席</button>' +
      '<button class="btn small" id="tPause">' + (S.paused ? '繼續' : '暫停') + '</button>' +
      '<button class="btn small" id="tStatus">管理投票</button>' +
      '</div></div>' +
      (S.paused
        ? '<div class="pausedNote">暫停中，老師按「繼續」再開始</div>'
        : '<div class="callout"><div class="who">請 ' + esc(lab(si, c)) + ' 投票</div>' +
          '<div class="hint">按鍵盤數字 1 到 5 選你支持的候選人</div></div>') +
      '<div class="mini">' + mini + '</div>' +
      '<div class="stateMsg' + (S.msgBad ? ' bad' : '') + '" id="stateMsg">' + esc(S.msg) + '</div></div>';
    document.getElementById('tSkip').onclick = function (e) { e.currentTarget.blur(); skipCurrent(); };
    document.getElementById('tAbsent').onclick = function (e) { e.currentTarget.blur(); absentCurrent(); };
    document.getElementById('tPause').onclick = function (e) { e.currentTarget.blur(); S.paused = !S.paused; S.msg = ''; renderVote(); };
    document.getElementById('tStatus').onclick = function () { loadStatus(); };
  }

  function setMsg(t, bad) {
    S.msg = t; S.msgBad = !!bad;
    var el = document.getElementById('stateMsg');
    if (el) { el.textContent = t; el.className = 'stateMsg' + (bad ? ' bad' : ''); }
  }

  function skipCurrent() {
    if (S.phase !== 'wait' || S.queue.length < 2) { toast(S.queue.length < 2 ? '只剩這一號了' : '請等一下'); return; }
    var c = S.queue.shift();
    S.queue.push(c);
    S.skipped = (S.skipped || []).filter(function (x) { return x !== c; }).concat([c]);
    S.msg = lab(seatInfo(c), c) + ' 排到最後';
    S.msgBad = false;
    renderVote();
  }

  function absentCurrent() {
    if (S.phase !== 'wait') return;
    var c = current();
    var si = seatInfo(c);
    confirmBox('把 <b>' + esc(lab(si, c)) + '</b> 標成缺席？缺席的人不會再被叫到。').then(function (ok) {
      if (!ok) return;
      S.phase = 'sending';
      api('absent', { cls: S.cls, code: S.code, seat: c }).then(function (r) {
        S.phase = 'wait';
        if (!r.ok) { setMsg(r.error, true); return; }
        applyState(r); S.msg = lab(si, c) + ' 已標缺席'; S.msgBad = false;
        renderVote();
      }).catch(function (e) { S.phase = 'wait'; setMsg('沒有送出，請再按一次（' + e.message + '）', true); });
    });
  }

  function onKey(e) {
    if (e.key === 'Escape' && !document.getElementById('videoLayer').classList.contains('hidden')) { closeVideo(); return; }
    if (S.view !== 'vote' || S.paused || S.phase !== 'wait') return;
    if (!document.getElementById('modal').classList.contains('hidden')) return;
    var t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
    var m = /^(?:Digit|Numpad)([1-5])$/.exec(e.code || '');
    var n = m ? Number(m[1]) : (/^[1-5]$/.test(e.key) ? Number(e.key) : 0);
    if (!n) return;
    e.preventDefault();
    cast(n);
  }
  document.addEventListener('keydown', onKey);

  function cast(choice) {
    var seat = current();
    if (!seat) return;
    var si = seatInfo(seat);
    S.phase = 'sending';
    var busy = document.createElement('div');
    busy.className = 'fullBusy'; busy.textContent = '處理中…';
    document.body.appendChild(busy);
    api('vote', { cls: S.cls, code: S.code, seat: seat, choice: choice }).then(function (r) {
      busy.remove();
      if (!r.ok) {
        S.phase = 'wait';
        if (/已經/.test(r.error)) {
          // 這一號其實已經投過，重新讀取狀態
          return refreshState().then(function () { S.msg = r.error; S.msgBad = true; renderVote(); });
        }
        setMsg('沒有送出：' + r.error + '，請再按一次', true);
        return;
      }
      // 成功：全螢幕綠色「投票完成」2 秒，這 2 秒按鍵不算
      S.phase = 'done';
      if (si) si.st = 'v';
      S.queue.shift();
      S.skipped = (S.skipped || []).filter(function (x) { return x !== seat; });
      beep();
      var d = document.createElement('div');
      d.className = 'fullDone';
      d.innerHTML = '<div class="big1">' + esc(r.label || lab(si, seat)) + '</div><div class="big2">投票完成 ✓</div>';
      document.body.appendChild(d);
      setTimeout(function () {
        d.remove();
        S.msg = ''; S.msgBad = false;
        if (S.view === 'vote') renderVote(); else S.phase = 'wait';
      }, 2000);
    }).catch(function (e) {
      busy.remove();
      S.phase = 'wait';
      setMsg('沒有送出，請再按一次（網路：' + e.message + '）', true);
    });
  }

  function refreshState() {
    return api('status', { cls: S.cls, code: S.code }).then(function (r) {
      if (r.ok) applyState(r);
      return r;
    });
  }

  function refreshAndFinish() {
    $view.innerHTML = '<div class="pausedNote">確認中…</div>';
    refreshState().then(function (r) {
      if (!r.ok) { $view.innerHTML = '<div class="pausedNote">' + esc(r.error) + '</div>'; return; }
      if (S.queue.length) return renderVote();
      setTop('<span class="muted">' + esc(classTitle()) + '</span>');
      $view.innerHTML = '<div class="callout"><div class="who" style="color:#2e9e57">本班投票完成 ✓</div>' +
        '<div class="hint">已投 ' + r.voted + ' 人、缺席 ' + r.absent + ' 人</div></div>' +
        '<div style="text-align:center"><button class="btn big primary" id="seeStatus">看本班結果</button> ' +
        '<button class="btn big ghost" id="toHome">回首頁</button></div>';
      document.getElementById('seeStatus').onclick = function () { go('status'); };
      document.getElementById('toHome').onclick = function () { go('home'); };
    }).catch(function (e) { $view.innerHTML = '<div class="pausedNote">連不上伺服器：' + esc(e.message) + '</div>'; });
  }

  // ---------- 管理投票 ----------
  function loadStatus() {
    refreshState().then(function (r) {
      if (!r.ok) return toast(r.error);
      go('status');
    }).catch(function (e) { toast('連不上伺服器：' + e.message); });
  }

  function countBoxes(counts) {
    return '<div class="countRow">' + S.boot.candidates.map(function (c, i) {
      return '<div class="countBox" style="background:' + esc(c.color) + '"><div>' + c.no + ' 號 ' + esc(c.name) + '</div><div class="c">' + counts[i] + '</div></div>';
    }).join('') + '</div>';
  }

  function renderStatus() {
    var r = S.cs;
    setTop('<span class="muted">' + esc(classTitle()) + '</span><button class="btn ghost" id="leave">離開</button>');
    document.getElementById('leave').onclick = leaveClass;
    var html = '<div class="panel" style="max-width:none"><h2>' + esc(classTitle()) + ' 管理投票</h2>';
    if (!r.open) html += '<div class="banner">投票已結束</div>';
    if (r.mode === '投票') {
      html += '<div class="note big">名冊 ' + r.total + ' 人：已投 ' + r.voted + '、缺席 ' + r.absent + '、未投 ' + (r.total - r.voted - r.absent) + '</div>';
      html += r.counts ? countBoxes(r.counts) : '<div class="note">全班投完才會顯示各候選人票數。</div>';
      html += '<div class="note">點座號可以標缺席或清除重投。</div><div class="seatGrid">' + r.seats.map(function (s) {
        var stl = s.st === 'v' ? '已投' : s.st === 'a' ? '缺席' : '未投';
        return '<button class="seat ' + s.st + '" data-seat="' + s.seat + '">' +
          (s.title ? '<div class="sn">' + esc(s.label) + '</div>' : '<div class="sn">' + s.seat + ' 號</div><div>' + esc(s.name) + '</div>') +
          '<div>' + stl + '</div></button>';
      }).join('') + '</div><div class="rowBtns">' +
        (r.open && !r.done ? '<button class="btn primary big" id="backVote">回投票畫面</button>' : '') +
        '<button class="btn" id="refresh">重新整理</button>' +
        (r.open ? '<button class="btn ghost" id="switchMode">改成直接輸入總票數</button>' : '') + '</div>';
    } else if (r.mode === '輸入') {
      html += r.tally ? '<div class="note big">已送出的統計（缺席 ' + r.tally.absent + ' 人）</div>' + countBoxes(r.tally.counts) : '<div class="note big">還沒送出統計。</div>';
      html += '<div class="rowBtns">' + (r.open ? '<button class="btn primary big" id="editTally">' + (r.tally ? '修改統計' : '填寫統計') + '</button>' +
        '<button class="btn ghost" id="switchMode">改成學生按鍵投票</button>' : '') + '</div>';
    }
    html += '</div>';
    $view.innerHTML = html;
    var bv = document.getElementById('backVote'); if (bv) bv.onclick = function () { S.msg = ''; go('vote'); };
    var rf = document.getElementById('refresh'); if (rf) rf.onclick = loadStatus;
    var et = document.getElementById('editTally'); if (et) et.onclick = function () { go('tally'); };
    var sm = document.getElementById('switchMode'); if (sm) sm.onclick = function () { chooseMode(r.mode === '投票' ? '輸入' : '投票'); };
    $view.querySelectorAll('[data-seat]').forEach(function (b) {
      b.onclick = function () { seatAction(Number(b.getAttribute('data-seat'))); };
    });
  }

  function seatAction(no) {
    if (!S.cs.open) return toast('投票已結束');
    var si = seatInfo(no);
    if (!si) return;
    if (si.st === '') {
      confirmBox('把 <b>' + esc(lab(si, no)) + '</b> 標成缺席？').then(function (ok) {
        if (ok) seatCall('absent', no, lab(si, no) + ' 已標缺席');
      });
    } else {
      confirmBox('清除 <b>' + esc(lab(si, no)) + '</b> 的' + (si.st === 'a' ? '缺席' : '投票') + '紀錄，讓他重新投票？').then(function (ok) {
        if (ok) seatCall('clear', no, lab(si, no) + ' 已清除，可以重投');
      });
    }
  }
  function seatCall(action, no, okMsg) {
    api(action, { cls: S.cls, code: S.code, seat: no }).then(function (r) {
      if (!r.ok) return toast(r.error);
      if (action === 'clear') {
        // 清除的人排在最前面，回到投票畫面就先叫他
        S.skipped = (S.skipped || []).filter(function (x) { return x !== no; });
      }
      applyState(r);
      if (action === 'clear') { S.queue = [no].concat(S.queue.filter(function (x) { return x !== no; })); }
      toast(okMsg);
      renderStatus();
    }).catch(function (e) { toast('連不上伺服器：' + e.message); });
  }

  // ---------- 直接輸入總票數 ----------
  function renderTally() {
    var r = S.cs;
    setTop('<span class="muted">' + esc(classTitle()) + '</span><button class="btn ghost" id="leave">離開</button>');
    document.getElementById('leave').onclick = leaveClass;
    if (!r.open) { S.view = 'status'; return renderStatus(); }
    var prev = r.tally || { counts: ['', '', '', '', ''], absent: '' };
    var cells = S.boot.candidates.map(function (c, i) {
      return '<div class="miniCard" style="background:' + esc(c.color) + '"><img src="' + esc(c.photo) + '" alt="">' +
        '<div class="key">' + c.no + '</div><div class="nm">' + esc(c.name) + '</div>' +
        '<div class="tin"><input type="number" min="0" step="1" class="tIn" data-i="' + i + '" value="' + esc(prev.counts[i]) + '"> 票</div></div>';
    }).join('');
    $view.innerHTML = '<div class="panel" style="max-width:none"><h2>' + esc(classTitle()) + '：輸入總票數</h2>' +
      '<div class="note big">本班名冊 <b>' + r.total + '</b> 人</div><div class="mini tallyMini">' + cells + '</div>' +
      '<div class="field"><label>缺席人數</label><input type="number" min="0" step="1" id="tAbs" value="' + esc(prev.absent) + '"> 人</div>' +
      '<div id="tSum" class="note"></div><div class="err" id="tErr"></div>' +
      '<div class="rowBtns"><button class="btn big primary" id="tSend">送出</button>' +
      (r.tally ? '<button class="btn ghost" id="tCancel">取消修改</button>' : '') +
      '<button class="btn ghost" id="tSwitch">改成學生按鍵投票</button></div></div>';
    var inputs = Array.prototype.slice.call($view.querySelectorAll('.tIn')).concat([document.getElementById('tAbs')]);
    inputs.forEach(function (el) { el.oninput = check; });
    var tc = document.getElementById('tCancel'); if (tc) tc.onclick = function () { go('status'); };
    document.getElementById('tSwitch').onclick = function () { chooseMode('投票'); };
    document.getElementById('tSend').onclick = send;
    check();

    function read() {
      var counts = [], bad = false;
      $view.querySelectorAll('.tIn').forEach(function (el) {
        var v = el.value.trim();
        var n = v === '' ? 0 : Number(v);
        if (!(n >= 0) || Math.floor(n) !== n) bad = true;
        counts.push(n);
      });
      var av = document.getElementById('tAbs').value.trim();
      var a = av === '' ? 0 : Number(av);
      if (!(a >= 0) || Math.floor(a) !== a) bad = true;
      var sum = counts.reduce(function (x, y) { return x + y; }, 0);
      return { counts: counts, absent: a, sum: sum, bad: bad };
    }
    function check() {
      var d = read(), btn = document.getElementById('tSend'), err = document.getElementById('tErr');
      document.getElementById('tSum').textContent = '票數合計 ' + d.sum + ' 票，加缺席 ' + d.absent + ' 人，共 ' + (d.sum + d.absent) + ' / ' + r.total + ' 人';
      err.className = 'err'; err.textContent = '';
      btn.disabled = false; btn.textContent = '送出';
      if (d.bad) { err.textContent = '請填 0 或正整數'; btn.disabled = true; return d; }
      if (d.sum + d.absent > r.total) { err.textContent = '超過本班名冊人數，請檢查'; btn.disabled = true; return d; }
      if (d.sum + d.absent < r.total) {
        err.className = 'warn';
        err.textContent = '還有 ' + (r.total - d.sum - d.absent) + ' 人沒算到';
        btn.textContent = '確定送出（還有 ' + (r.total - d.sum - d.absent) + ' 人沒算到）';
      }
      return d;
    }
    function send() {
      var d = check();
      if (d.bad || d.sum + d.absent > r.total) return;
      var btn = document.getElementById('tSend');
      btn.disabled = true; btn.textContent = '送出中…';
      api('tally', { cls: S.cls, code: S.code, counts: d.counts, absent: d.absent }).then(function (res) {
        if (!res.ok) { document.getElementById('tErr').textContent = res.error; btn.disabled = false; btn.textContent = '送出'; return; }
        applyState(res);
        go('status');
        toast('本班統計已送出 ✓');
      }).catch(function (e) {
        document.getElementById('tErr').textContent = '沒有送出，請再按一次（' + e.message + '）';
        btn.disabled = false; btn.textContent = '送出';
      });
    }
  }

  // ---------- 教職員投票：先選人，再輸入處室代碼（手機也能用） ----------
  function renderStaff() {
    setTop('<button class="btn ghost" id="back">回首頁</button>');
    document.getElementById('back').onclick = function () { S.staff = null; go('home'); };
    var st = S.staff || (S.staff = {});
    if (st.done) {
      $view.innerHTML = '<div class="callout"><div class="who" style="color:#2e9e57">投票完成 ✓</div>' +
        '<div class="hint">謝謝你！' + esc(st.unit) + '已投 ' + st.used + ' / ' + st.total + ' 票</div></div>' +
        '<div style="text-align:center"><button class="btn big ghost" id="toHome">回首頁</button></div>';
      document.getElementById('toHome').onclick = function () { S.staff = null; go('home'); };
      return;
    }
    if (st.choice) {
      var c = cand(st.choice);
      $view.innerHTML = '<div class="panel staffPanel"><h2>教職員投票（不含導師）</h2>' +
        '<div class="chosen"><div class="miniCard" style="background:' + esc(c.color) + '"><img src="' + esc(c.photo) + '" alt="">' +
        '<div class="key">' + c.no + '</div><div class="nm">' + esc(c.cls) + ' ' + esc(c.name) + '</div></div></div>' +
        '<div class="note big">你選的是 ' + c.no + ' 號 ' + esc(c.cls) + ' ' + esc(c.name) + '</div>' +
        '<div class="field"><label>處室代碼</label><input type="password" id="ucode" inputmode="numeric" maxlength="8" autocomplete="off"></div>' +
        '<div class="err" id="uErr"></div>' +
        '<div class="rowBtns"><button class="btn big primary" id="uSend">送出</button><button class="btn big ghost" id="uBack">重新選</button></div></div>';
      document.getElementById('uBack').onclick = function () { st.choice = null; renderStaff(); };
      var send = function () {
        var code = document.getElementById('ucode').value.trim();
        if (!code) return (document.getElementById('uErr').textContent = '請輸入處室代碼');
        var b = document.getElementById('uSend'); b.disabled = true; b.textContent = '送出中…';
        api('staffVote', { code: code, choice: st.choice }).then(function (r) {
          if (!r.ok) { b.disabled = false; b.textContent = '送出'; document.getElementById('uErr').textContent = r.error; return; }
          st.done = true; st.unit = r.unit; st.used = r.used; st.total = r.total; beep(); renderStaff();
        }).catch(function (e) { b.disabled = false; b.textContent = '送出'; document.getElementById('uErr').textContent = '沒有送出，請再按一次（' + e.message + '）'; });
      };
      document.getElementById('uSend').onclick = send;
      document.getElementById('ucode').onkeydown = function (e) { if (e.key === 'Enter') send(); };
      return;
    }
    var cards = S.boot.candidates.map(function (c) {
      return '<button class="miniCard pick" data-no="' + c.no + '" style="background:' + esc(c.color) + '"><img src="' + esc(c.photo) + '" alt="">' +
        '<div class="key">' + c.no + '</div><div class="nm">' + esc(c.cls) + ' ' + esc(c.name) + '</div></button>';
    }).join('');
    $view.innerHTML = '<div class="staffWrap"><div class="note big" style="text-align:center">教職員投票（不含導師）：請點選你支持的候選人<br><span class="note">導師請在班級投票畫面投票</span></div>' +
      (S.boot.open ? '' : '<div class="banner">投票已結束</div>') +
      '<div class="mini staffMini">' + cards + '</div></div>';
    $view.querySelectorAll('.pick').forEach(function (b) {
      b.onclick = function () { st.choice = Number(b.getAttribute('data-no')); renderStaff(); };
    });
  }

  // ---------- 後台 ----------
  function renderAdminLogin() {
    setTop('<button class="btn ghost" id="back">回首頁</button>');
    document.getElementById('back').onclick = function () { go('home'); };
    $view.innerHTML = '<div class="panel"><h2>後台</h2><div class="field"><label>管理密碼</label>' +
      '<input type="password" id="pw" autocomplete="off"></div><div class="err" id="pwErr"></div>' +
      '<button class="btn big primary" id="pwGo">進入後台</button></div>';
    var f = function () {
      var pw = document.getElementById('pw').value.trim();
      api('adminGet', { pw: pw }).then(function (r) {
        if (!r.ok) return (document.getElementById('pwErr').textContent = r.error);
        S.adminPw = pw; S.admin = r; go('admin');
      }).catch(function (e) { document.getElementById('pwErr').textContent = '連不上伺服器：' + e.message; });
    };
    document.getElementById('pwGo').onclick = f;
    document.getElementById('pw').onkeydown = function (e) { if (e.key === 'Enter') f(); };
  }

  function adminCall(action, data) {
    return api(action, Object.assign({ pw: S.adminPw }, data || {})).then(function (r) {
      if (!r.ok) { toast(r.error); return; }
      S.admin = r; renderAdmin();
    }).catch(function (e) { toast('連不上伺服器：' + e.message); });
  }

  function renderAdmin() {
    var a = S.admin;
    setTop('<button class="btn ghost" id="back">回首頁</button>');
    document.getElementById('back').onclick = function () { go('home'); };
    if (!S.adminTimer) S.adminTimer = setInterval(function () { if (S.view === 'admin') adminCall('adminGet'); }, 15000);
    var real = a.classes.filter(function (c) { return c.group === 'student'; });
    var staff = a.classes.filter(function (c) { return c.group === 'staff'; });
    var isDone = function (c) { return /已完成|已送出|已封存/.test(c.status); };
    var doneN = real.filter(isDone).length;
    var staffDone = staff.filter(isDone).length;
    var staffT = a.staffTotals || [0, 0, 0, 0, 0];
    var allT = a.allTotals || a.totals;
    var max = Math.max.apply(null, allT.concat([1]));
    var barsFor = function (arr) {
      return a.candidates.map(function (c, i) {
        return '<div class="bar"><div class="lbl">' + c.no + ' 號 ' + esc(c.cls) + ' ' + esc(c.name) + '</div>' +
          '<div class="track"><div class="fill" style="width:' + (arr[i] / max * 100) + '%;background:' + esc(c.color) + '"></div></div>' +
          '<div class="val">' + arr[i] + '</div></div>';
      }).join('');
    };
    var bars = barsFor(allT);
    var sumRow = function (name, arr) { return '<tr><td>' + name + '</td>' + arr.map(function (n) { return '<td>' + n + '</td>'; }).join('') + '<td><b>' + arr.reduce(function (x, y) { return x + y; }, 0) + '</b></td></tr>'; };
    var grades = Object.keys(a.byGrade).sort().map(function (g) {
      return '<tr><td>' + esc(g) + ' 年級</td>' + a.byGrade[g].map(function (n) { return '<td>' + n + '</td>'; }).join('') + '</tr>';
    }).join('');
    var rows = a.classes.map(function (c) {
      var cl = /已完成|已送出|已封存/.test(c.status) ? 'st-done' : (c.status === '未開始' ? '' : 'st-mid');
      return '<tr><td>' + esc(c.cls) + '</td><td>' + esc(c.mode || '－') + '</td><td class="' + cl + '">' + esc(c.status) + '</td>' +
        '<td>' + (c.voted + c.absent) + ' / ' + c.total + '</td><td>' + c.absent + '</td>' +
        c.counts.map(function (n) { return '<td>' + n + '</td>'; }).join('') +
        '<td>' + esc(c.updated) + '</td><td>' + (a.archived ? '' : '<button class="btn small ghost" data-reset="' + esc(c.cls) + '">重設</button>') + '</td></tr>';
    }).join('');
    var head = a.candidates.map(function (c) { return '<th>' + c.no + '號</th>'; }).join('');
    $view.innerHTML = '<div class="panel" style="max-width:none">' +
      '<h2>後台　<span class="' + (a.open ? 'st-done' : 'st-mid') + '">' + (a.open ? '投票進行中' : (a.archived ? '已結束並封存' : '投票已結束')) + '</span></h2>' +
      '<div class="note">完成班級 <b>' + doneN + ' / ' + real.length + '</b>' + (staff.length ? '，教職員組別 <b>' + staffDone + ' / ' + staff.length + '</b>' : '') + '（不含測試班），每 15 秒自動更新</div>' +
      '<h3>全部票數（學生＋教職員）</h3><div class="bars">' + bars + '</div>' +
      '<table class="adm"><tr><th></th>' + head + '<th>合計</th></tr>' + sumRow('學生合計', a.totals) + sumRow('教職員合計', staffT) + sumRow('全部合計', allT) + '</table>' +
      '<details><summary>學生依年級</summary><table class="adm"><tr><th>年級</th>' + head + '</tr>' + grades + '</table></details>' +
      '<div class="rowBtns">' +
      (a.open ? '<button class="btn danger" id="aEnd">結束投票</button>' : (a.archived ? '' : '<button class="btn" id="aOpen">重新開放投票</button><button class="btn ghost" id="aArchive">封存結果並刪掉座號紀錄</button>')) +
      '<button class="btn ghost" id="aCodes">班級代碼表</button><button class="btn ghost" id="aRefresh">重新整理</button></div>' +
      '<h3>各班狀況</h3><div style="max-height:46vh;overflow:auto"><table class="adm"><tr><th>班級</th><th>方式</th><th>狀態</th><th>已投＋缺席 / 名冊</th><th>缺席</th>' + head + '<th>更新</th><th></th></tr>' + rows + '</table></div>' +
      '<div id="printArea" class="hidden"></div></div>';
    var e1 = document.getElementById('aEnd');
    if (e1) e1.onclick = function () { confirmBox('確定<b>結束投票</b>？所有班級都不能再投。').then(function (ok) { if (ok) adminCall('adminSetOpen', { open: false }); }); };
    var e2 = document.getElementById('aOpen');
    if (e2) e2.onclick = function () { adminCall('adminSetOpen', { open: true }); };
    var e3 = document.getElementById('aArchive');
    if (e3) e3.onclick = function () {
      confirmBox('把各班票數存到「結果」分頁，並<b>刪掉每個座號投給誰的紀錄</b>。封存後不能再開放投票，確定嗎？').then(function (ok) { if (ok) adminCall('adminArchive'); });
    };
    document.getElementById('aRefresh').onclick = function () { adminCall('adminGet'); };
    document.getElementById('aCodes').onclick = showCodes;
    $view.querySelectorAll('[data-reset]').forEach(function (b) {
      b.onclick = function () {
        var cls = b.getAttribute('data-reset');
        confirmBox('清空 <b>' + esc(cls) + '</b> 的所有投票資料，讓這班重新來過？').then(function (ok) { if (ok) adminCall('adminReset', { cls: cls }); });
      };
    });
  }

  function showCodes() {
    var a = S.admin;
    var p = document.getElementById('printArea');
    p.innerHTML = '<h2>模範生校代表投票　班級代碼</h2><div class="codes">' + a.classes.map(function (c) {
      return '<div><b>' + esc(c.cls) + '</b>　代碼 ' + esc(c.code) + '</div>';
    }).join('') + '</div><p>網址：' + esc(location.origin + location.pathname) + '?k=' + esc(API_KEY) + '</p>';
    p.classList.remove('hidden');
    setTimeout(function () { window.print(); }, 100);
  }

  // ---------- 啟動 ----------
  function start() {
    if (!API) {
      $view.innerHTML = '<div class="panel"><h2>請用學務處提供的連結開啟</h2><div>這個網址少了連線資料，請用完整的投票連結開啟一次，之後這台電腦就會記住。</div></div>';
      return;
    }
    $view.innerHTML = '<div class="pausedNote">載入中…</div>';
    api('boot').then(function (b) {
      if (b.ok === false) throw new Error(b.error);
      S.boot = b;
      go('home');
    }).catch(function (e) {
      $view.innerHTML = '<div class="panel"><h2>連不上投票系統</h2><div>' + esc(e.message) + '</div><button class="btn primary" onclick="location.reload()">重新載入</button></div>';
    });
  }
  start();
})();
