/* Listening helpers, loaded on every tab (from miniplayer.js).
   1. Keep playing through bad signal. When the connection drops (driving through a dead zone) and the recording
      stalls or breaks, it is reopened where it stopped and retried until it plays. A pause is never undone: not one
      the listener pressed, and not one the phone made because another app (YouTube, a call, Siri) started playing
      (Aaron, 28 Nov: the Psalter must not take the sound back from another app).
   2. My list (the top page only): pick readings from any collection, put them in order, and play them one after
      another from a single player in the top page, which is the part of the app a phone keeps alive longest. The
      list and the place in it are remembered, so it carries on from the same spot if the phone closes the app. The
      whole list can be saved to the phone before a drive (this uses the Offline storage, sw.js).
   3. A "+" on every reading in every tab adds it to the list (and shows a tick when it is already there). */
(() => {
  if (window.__listenJs) return; window.__listenJs = true;
  // typing in a note (or any text box) must not reach the page's keyboard shortcuts (space = play/pause)
  addEventListener('keydown', e => {
    const t = e.target;
    if (t && (t.isContentEditable || /^(TEXTAREA|SELECT)$/.test(t.tagName) || (t.tagName === 'INPUT' && !/^(range|checkbox|radio|button|submit)$/i.test(t.type)))) e.stopImmediatePropagation();
  }, true);
  const TOP = (() => { try { return window.top && window.top.document && window.top; } catch (e) { return null; } })();
  const isTop = window === window.top;

  // ------------------------------------------------------------------ 1. keep playing
  const MP = HTMLMediaElement.prototype, origPlay = MP.play, origPause = MP.pause;
  const guarded = new WeakSet();
  let lastMedia = null;   // this page's own player, once it has played
  MP.pause = function () { this.__byUser = true; return origPause.apply(this, arguments); };
  MP.play = function () {
    this.__byUser = false; this.__sysPaused = false; this.__started = true; this.__tries = 0; guard(this);
    if (!this.__queue) lastMedia = this;
    try { if (!this.__queue && TOP && TOP.PsalterQueue) TOP.PsalterQueue.otherStarted(window); } catch (e) {}
    return origPlay.apply(this, arguments);
  };
  const wanted = el => el.__started && !el.__byUser && !el.__sysPaused && !el.ended && !!el.getAttribute('src');
  function retryLater(el, why) {
    clearTimeout(el.__retryT);
    const n = el.__tries = (el.__tries || 0) + 1;
    const wait = Math.min(30000, [700, 1500, 3000, 5000, 8000, 12000, 20000][n - 1] || 30000);
    el.__retryT = setTimeout(() => recover(el, why), wait);
  }
  function recover(el, why) {
    if (!wanted(el)) return;
    if (!el.paused && el.readyState >= 3 && why !== 'stuck') { el.__tries = 0; return; }
    const at = el.__lastT || el.currentTime || 0;
    el.__recovering = true; setTimeout(() => { el.__recovering = false; }, 1500);
    if (why === 'error' || why === 'stuck' || el.error) {           // the stream broke: open it again at the same place
      const s = el.getAttribute('src');
      el.addEventListener('loadedmetadata', () => { try { el.currentTime = at; } catch (e) {} }, { once: true });
      el.src = s;
    }
    const p = origPlay.call(el);
    if (p && p.then) p.then(() => { el.__tries = 0; }, () => retryLater(el, why));
  }
  function guard(el) {
    if (guarded.has(el)) return; guarded.add(el);
    el.addEventListener('timeupdate', () => { if (!el.seeking && el.currentTime > 0) el.__lastT = el.currentTime; el.__moved = Date.now(); });
    el.addEventListener('pause', () => { if (!el.__byUser && !el.ended && !el.__recovering) { el.__sysPaused = true; clearTimeout(el.__retryT); clearTimeout(el.__stallT);
      if (!el.__queue && el === lastMedia) setTimeout(() => { try { if (el.paused && typeof window.pause === 'function') window.pause(); } catch (e) {} }, 0); } });   // and show it as paused, so one tap on play starts it again   // the phone (another app) paused it: leave it paused
    el.addEventListener('error', () => { if (wanted(el)) retryLater(el, 'error'); });
    el.addEventListener('playing', () => { el.__tries = 0; clearTimeout(el.__retryT); });
    const watchStall = () => {                         // stuck loading for 15 s: the connection has gone; reopen it
      clearTimeout(el.__stallT);
      el.__stallT = setTimeout(() => { if (wanted(el) && Date.now() - (el.__moved || 0) > 14000) recover(el, 'stuck'); }, 15000);
    };
    el.addEventListener('waiting', watchStall); el.addEventListener('stalled', watchStall);
    all.add(el);
  }
  const all = new Set();
  const nudge = () => { for (const el of all) if (wanted(el) && el.paused && el.error) { el.__tries = 0; recover(el, 'error'); } };   // only a broken stream
  addEventListener('online', nudge);
  addEventListener('pageshow', nudge);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) nudge(); });

  // ------------------------------------------------------------------ 3. "+" on every reading
  const pageKey = (location.pathname.match(/\/(revelation|judges|prayers|matthew|proverbs|prophets|mighty)\//) || [])[1] || 'psalter';
  function addButtons() {
    const Q = TOP && TOP.PsalterQueue; if (!Q) return;
    let T; try { T = (0, eval)('TRACKS'); } catch (e) { return; }
    if (!Array.isArray(T)) return;
    T.forEach((t, i) => {
      const row = document.getElementById('track-' + i); if (!row || !row.parentElement) return;
      const url = new URL(t.file, location.href).href;
      let b = row.parentElement.querySelector(':scope > .q-add');
      if (!b) {
        b = document.createElement('button'); b.type = 'button'; b.className = 'q-add';
        b.addEventListener('click', e => { e.stopPropagation(); Q.toggle({ u: url, t: t.title, k: pageKey, d: t.dur || 0 }); });
        row.after(b);
      }
      const on = Q.has(url);
      b.classList.toggle('on', on);
      b.setAttribute('aria-label', (on ? 'Remove from my list: ' : 'Add to my list: ') + t.title);
      b.innerHTML = on ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7"/></svg>'
                       : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
    });
  }
  const css = document.createElement('style');
  css.textContent = `
li:has(> .q-add) { display: flex; align-items: stretch; }
li:has(> .q-add) > .track { flex: 1; min-width: 0; }
.q-add { flex: none; width: 48px; border: 0; background: none; color: var(--muted); cursor: pointer; display: grid; place-items: center; border-radius: 10px; }
.q-add svg { width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.q-add.on { color: var(--accent); }
.q-add:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }`;
  document.head.appendChild(css);
  const startButtons = () => {
    addButtons();
    const list = document.getElementById('list');
    if (list && 'MutationObserver' in window) new MutationObserver(() => { clearTimeout(startButtons.t); startButtons.t = setTimeout(addButtons, 50); }).observe(list, { childList: true });
    addEventListener('psalter-queue', addButtons);
  };


  // ------------------------------------------------------------------ 4. repeat a reading, or one verse, n times or forever
  const ROOT = new URL(/\/(revelation|judges|prayers|matthew|proverbs|prophets|mighty)\/[^/]*$/.test(location.pathname) ? '../' : './', location.href).href;
  let CLIPS = null, clipsP = null;
  const clips = () => clipsP || (clipsP = fetch(ROOT + 'clip/clips.json').then(r => r.json()).then(d => (CLIPS = d)).catch(() => { clipsP = null; return null; }));
  function spansOf(src) {      // verses (or lines) of a recording, with a verse's pieces joined into one span
    if (!CLIPS || !src) return null;
    const key = decodeURI(src.replace(ROOT, '').split('?')[0]), c = CLIPS[key]; if (!c || !c.segs) return null;
    const out = [];
    for (const [a, b, lab, text] of c.segs) {
      const last = out[out.length - 1];
      if (c.unit === 'verse' && last && last.lab === lab) { last.b = b; last.text += ' ' + text; }
      else out.push({ a, b, lab, text, unit: c.unit });
    }
    return out;
  }
  const one = (sp, k) => sp.unit === 'verse' ? (sp.lab === 'title' ? 'heading' : sp.lab) : String(k + 1);
  const spanName = sp => sp.unit === 'verse' ? (sp.lab === 'title' ? 'The heading' : 'Verse ' + sp.lab) : 'Line';
  function rangeName(spans, i, j) {     // "Verse 4", "Verses 3–6", "Lines 2–5"
    const u = spans[i].unit === 'verse' ? 'Verse' : 'Line', a = one(spans[i], i), b = one(spans[j], j);
    if (i === j || a === b) return spans[i].lab === 'title' ? 'The heading' : u + ' ' + a;
    return u + 's ' + a + '\u2013' + b;
  }
  const R = new Map();   // element -> { mode, left, src, a, b, name }
  function tickRepeat(el) {
    const r = R.get(el); if (!r) return;
    if (el.currentSrc !== r.src) { stopRepeat(el); return; }           // moved to another reading
    const t = el.currentTime, d = el.duration || 0;
    if (r.mode === 'chapter') {
      if (r.prevT > d - 2 && t < 2 && d && r.left > 0) { r.left--; paintRepeat(); }
      el.loop = r.left > 0; r.prevT = t; return;
    }
    if (!r.jumping && (t < r.a - 1.5 || t > r.b + 2)) { stopRepeat(el); return; }   // the listener moved away
    if (t >= r.b - 0.12) {
      if (r.left > 0) { r.left--; r.jumping = true; try { el.currentTime = Math.max(0, r.a - 0.15); } catch (e) {} setTimeout(() => { r.jumping = false; }, 600); paintRepeat(); }
      else stopRepeat(el, true);
    }
  }
  function stopRepeat(el, done) { const r = R.get(el); if (!r) return; R.delete(el); if (r.mode === 'chapter') el.loop = false; paintRepeat(); if (done) note(r.name + ': finished repeating.'); }
  function startRepeat(el, mode, times, span) {
    stopRepeat(el);
    const left = times === Infinity ? Infinity : times - 1;
    if (mode === 'chapter') R.set(el, { mode, left, src: el.currentSrc, name: 'This reading', prevT: el.currentTime });
    else R.set(el, { mode, left: times === Infinity ? Infinity : times - 1, src: el.currentSrc, a: span.a, b: span.b, name: span.name });
    if (mode === 'chapter') el.loop = left > 0;
    else if (el.currentTime < span.a - 0.5 || el.currentTime > span.b) { try { el.currentTime = Math.max(0, span.a - 0.15); } catch (e) {} }
    if (!el.__repWired) { el.__repWired = true; el.addEventListener('timeupdate', () => tickRepeat(el)); el.addEventListener('emptied', () => stopRepeat(el)); el.addEventListener('ended', () => stopRepeat(el, true)); }
    paintRepeat();
  }
  setInterval(() => { for (const el of R.keys()) if (!el.paused) tickRepeat(el); }, 100);
  const left = r => r.left === Infinity ? 'continuous' : r.left === 0 ? 'last time' : r.left + (r.left === 1 ? ' more time' : ' more times');
  const LOOP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 2.5l3 3-3 3"/><path d="M4 11.5v-1a5 5 0 0 1 5-5h11"/><path d="M7 21.5l-3-3 3-3"/><path d="M20 12.5v1a5 5 0 0 1-5 5H4"/></svg>';
  const rcss = document.createElement('style');
  rcss.textContent = `
.repbtn { align-self: flex-start; display: inline-flex; align-items: center; gap: 8px; font-family: var(--ui); font-size: 16px; font-weight: 500;
  min-height: 44px; padding: 10px 18px; border-radius: 999px; border: 1px solid var(--line); background: transparent; color: var(--fg); cursor: pointer; }
.repbtn svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.fs-top .fs-rep { margin-left: auto; }
.fs-top .fs-rep svg { fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.fs-top .fs-rep.on { background: var(--accent); color: var(--accent-ink); border-color: var(--accent); }
.rep-dlg { z-index: 60 !important; }
.repbtn.on { border-color: var(--accent); background: var(--accent); color: var(--accent-ink); }
.repbtn:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
.rep-dlg { position: fixed; inset: 0; z-index: 50; display: none; align-items: flex-end; justify-content: center; background: rgba(0,0,0,.35); }
.rep-dlg.on { display: flex; }
.rep-card { width: min(560px, 100%); box-sizing: border-box; background: var(--bg); color: var(--fg); border-radius: 20px 20px 0 0; border: 1px solid var(--line);
  padding: 20px 16px calc(20px + env(safe-area-inset-bottom)); display: flex; flex-direction: column; gap: 14px; max-height: 90dvh; overflow-y: auto; }
.rep-card h2 { font-family: var(--display); font-weight: 400; font-size: 26px; margin: 0; }
.rep-card p { margin: 0; font-family: var(--ui); font-size: 15px; color: var(--muted); }
.rep-card .rep-k { font-family: var(--ui); font-size: 13px; letter-spacing: .12em; text-transform: uppercase; color: var(--muted); margin-top: 4px; }
.rep-opts { display: flex; flex-wrap: wrap; gap: 8px; }
.rep-opts button { font-family: var(--ui); font-size: 16px; min-height: 46px; padding: 8px 16px; border-radius: 999px; border: 1px solid var(--line);
  background: var(--surface); color: var(--fg); cursor: pointer; text-align: left; }
.rep-opts button[aria-pressed="true"] { border-color: var(--accent); background: var(--accent); color: var(--accent-ink); }
.rep-opts button small { display: block; font-size: 13px; opacity: .8; max-width: 30ch; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rep-opts button:disabled { opacity: .45; cursor: default; }
.rep-range { display: flex; flex-wrap: wrap; gap: 10px; }
.rep-range label { display: flex; align-items: center; gap: 8px; font-family: var(--ui); font-size: 16px; flex: 1 1 200px; min-width: 0; }
.rep-range select { flex: 1; min-width: 0; font: inherit; font-size: 16px; min-height: 46px; padding: 6px 10px; border-radius: 12px; border: 1px solid var(--line); background: var(--surface); color: var(--fg); }
.rep-times { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.rc-lead { font-family: var(--ui); font-size: 16px; }
.rep-count { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 8px; font-family: var(--ui); }
.rep-count > button { min-width: 46px; height: 46px; border-radius: 999px; border: 1px solid var(--line); background: var(--surface); color: var(--fg); font: 500 20px var(--ui); cursor: pointer; }
.rep-count > .rc-c { font-size: 16px; padding: 0 16px; }
.rep-count > .rc-c[aria-pressed="true"] { border-color: var(--accent); background: var(--accent); color: var(--accent-ink); }
.rep-count input { width: 4.2em; height: 46px; box-sizing: border-box; text-align: center; font: 600 19px var(--ui); border-radius: 12px; border: 1px solid var(--line); background: var(--surface); color: var(--fg); -moz-appearance: textfield; }
.rep-count input::-webkit-inner-spin-button, .rep-count input::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
.rep-count.inf input { color: var(--muted); }
.rep-count .rc-u { font-size: 16px; min-width: 2.6em; }
.rep-count button:focus-visible, .rep-count input:focus-visible, .rep-range select:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.rep-row { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 4px; }
.rep-row button { font-family: var(--ui); font-size: 17px; font-weight: 500; min-height: 50px; padding: 12px 22px; border-radius: 999px; cursor: pointer; border: 1px solid var(--line); background: transparent; color: var(--fg); }
.rep-row button.done { border-color: var(--accent); color: var(--accent); font-weight: 600; opacity: 1; }
.rep-row button.go { border: 0; background: var(--accent); color: var(--accent-ink); }
.rep-opts button:focus-visible, .rep-row button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.rep-note { position: fixed; left: 50%; bottom: calc(110px + env(safe-area-inset-bottom)); transform: translateX(-50%); z-index: 70; max-width: calc(100% - 32px);
  font-family: var(--ui); font-size: 15px; padding: 10px 16px; border-radius: 999px; background: var(--fg); color: var(--bg); opacity: 0; transition: opacity .25s; pointer-events: none; }
.rep-note.on { opacity: 1; }`;
  document.head.appendChild(rcss);
  let noteEl = null, noteT = 0;
  function note(m) {
    if (!noteEl) { noteEl = document.createElement('div'); noteEl.className = 'rep-note'; noteEl.setAttribute('role', 'status'); document.body.appendChild(noteEl); }
    noteEl.textContent = m; noteEl.classList.add('on'); clearTimeout(noteT); noteT = setTimeout(() => noteEl.classList.remove('on'), 2200);
  }
  const repButtons = [];   // [{ btn, getEl }]
  function paintRepeat() {
    for (const { btn, getEl } of repButtons) {
      const el = getEl(), r = el && R.get(el), lab = btn.querySelector('span');
      btn.classList.toggle('on', !!r);
      if (lab) lab.textContent = r ? 'Repeat: ' + (r.mode === 'chapter' ? 'reading' : r.name.toLowerCase()) + ', ' + left(r) : 'Repeat';
      btn.setAttribute('aria-label', r ? 'Repeating ' + r.name.toLowerCase() + ', ' + left(r) + '. Change or stop' : 'Repeat this reading or one verse');
    }
  }
  // the chooser
  const dlg = document.createElement('div'); dlg.className = 'rep-dlg';
  dlg.innerHTML = `<div class="rep-card" role="dialog" aria-modal="true" aria-labelledby="rep-h">
    <h2 id="rep-h">Repeat</h2><p class="rep-what"></p>
    <div class="rep-k">What to repeat</div><div class="rep-opts rep-mode"></div>
    <div class="rep-range" hidden><label>From <select class="rep-from"></select></label><label>to <select class="rep-to"></select></label></div>
    <div class="rep-k">How many times</div><div class="rep-times"></div>
    <div class="rep-row"><button class="go rep-go" type="button">Start</button><button class="rep-stop" type="button">Stop repeating</button><button class="rep-x" type="button">Cancel</button></div>
  </div>`;
  let dlgEl = null, dlgMode = 'chapter', dlgTimes = 3, dlgSpans = null, dlgFrom = 0, dlgTo = 0;
  // a number box with - and + and a Continuous switch; value: a whole number of plays, or Infinity
  function counter(get, set, unit) {
    const w = document.createElement('div'); w.className = 'rep-count';
    w.innerHTML = `<button type="button" class="rc-m" aria-label="One fewer">\u2212</button><input type="number" inputmode="numeric" min="1" max="999" step="1" aria-label="Number of times">
      <button type="button" class="rc-p" aria-label="One more">+</button><span class="rc-u"></span><button type="button" class="rc-c">Continuous</button>`;
    const inp = w.querySelector('input'), cont = w.querySelector('.rc-c');
    const draw = () => { const v = get(), inf = v === Infinity; inp.value = inf ? '' : v; inp.placeholder = inf ? '\u221e' : ''; inp.disabled = false;
      w.querySelector('.rc-u').textContent = unit(inf ? 0 : v); cont.setAttribute('aria-pressed', String(inf)); w.classList.toggle('inf', inf); };
    const put = v => { set(v); draw(); };
    w.querySelector('.rc-m').addEventListener('click', () => { const v = get(); put(v === Infinity ? 10 : Math.max(1, v - 1)); });
    w.querySelector('.rc-p').addEventListener('click', () => { const v = get(); put(v === Infinity ? Infinity : Math.min(999, v + 1)); });
    inp.addEventListener('input', () => { const n = Math.round(+inp.value); if (n >= 1) { set(Math.min(999, n)); cont.setAttribute('aria-pressed', 'false'); w.classList.remove('inf'); w.querySelector('.rc-u').textContent = unit(n); } });
    inp.addEventListener('change', draw);
    cont.addEventListener('click', () => { const v = get(); put(v === Infinity ? (w.__last || 3) : (w.__last = v, Infinity)); });
    draw(); w.redraw = draw; return w;
  }
  const timesWord = n => n === 0 ? '' : n === 1 ? 'time' : 'times';
  function drawDlg() {
    const m = dlg.querySelector('.rep-mode'); m.innerHTML = '';
    const opt = (box, on, html, f) => { const b = document.createElement('button'); b.type = 'button'; b.innerHTML = html; b.setAttribute('aria-pressed', String(on)); b.addEventListener('click', f); box.appendChild(b); };
    opt(m, dlgMode === 'chapter', 'The whole reading', () => { dlgMode = 'chapter'; drawDlg(); });
    if (dlgSpans) opt(m, dlgMode === 'verse', dlgSpans[0].unit === 'verse' ? 'Chosen verses' : 'Chosen lines', () => { dlgMode = 'verse'; drawDlg(); });
    const rg = dlg.querySelector('.rep-range'); rg.hidden = dlgMode !== 'verse' || !dlgSpans;
    if (!rg.hidden) {
      const fill = (sel, val, lo) => { sel.innerHTML = '';
        dlgSpans.forEach((sp, k) => { if (k < lo) return; const o = document.createElement('option'); o.value = k;
          const w = sp.text.split(' ').slice(0, 6).join(' ');
          o.textContent = (sp.unit === 'verse' ? (sp.lab === 'title' ? 'Heading' : sp.lab) : (k + 1)) + ' \u00b7 ' + w + (sp.text.split(' ').length > 6 ? '\u2026' : ''); sel.appendChild(o); });
        sel.value = val; };
      fill(dlg.querySelector('.rep-from'), dlgFrom, 0); fill(dlg.querySelector('.rep-to'), dlgTo, dlgFrom);
    }
    const t = dlg.querySelector('.rep-times'); t.innerHTML = '';
    const lab = document.createElement('span'); lab.className = 'rc-lead'; lab.textContent = 'Play it'; t.appendChild(lab);
    t.appendChild(counter(() => dlgTimes, v => { dlgTimes = v; }, timesWord));
    dlg.querySelector('.rep-stop').hidden = !R.get(dlgEl);
  }
  const esc2 = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  async function openRepeat(getEl, title) {
    const el = getEl();
    if (!el || !el.currentSrc) {
      let webaudio = false; try { webaudio = (0, eval)('engine') === 'webaudio'; } catch (e) {}
      note(webaudio ? 'Repeat works in your web browser or the home-screen app.' : 'Start a reading first, then tap Repeat.'); return;
    }
    dlgEl = el; await clips();
    dlgSpans = spansOf(el.currentSrc);
    const t = el.currentTime, r = R.get(el);
    if (dlgSpans) { const now = Math.max(0, dlgSpans.findLastIndex ? dlgSpans.findLastIndex(s => s.a <= t + 0.2) : dlgSpans.filter(s => s.a <= t + 0.2).length - 1); dlgFrom = dlgTo = now; }
    if (r && r.mode === 'verse' && dlgSpans) { const i = dlgSpans.findIndex(s => s.a === r.a), j = dlgSpans.findIndex(s => s.b === r.b); if (i >= 0) dlgFrom = i; if (j >= i) dlgTo = j; }
    dlgMode = r ? r.mode : 'chapter'; dlgTimes = r ? (r.left === Infinity ? Infinity : r.total || dlgTimes) : dlgTimes;
    dlg.querySelector('.rep-what').textContent = title() || '';
    drawDlg(); if (!dlg.parentNode) document.body.appendChild(dlg);
    dlg.classList.add('on'); dlg.querySelector('.rep-go').focus();
  }
  const closeDlg = () => dlg.classList.remove('on');
  dlg.addEventListener('click', e => { if (e.target === dlg) closeDlg(); });
  dlg.addEventListener('keydown', e => { if (e.key === 'Escape') closeDlg(); });
  dlg.querySelector('.rep-x').addEventListener('click', closeDlg);
  dlg.querySelector('.rep-stop').addEventListener('click', () => { stopRepeat(dlgEl); closeDlg(); note('Repeat off.'); });
  dlg.querySelector('.rep-from').addEventListener('change', e => { dlgFrom = +e.target.value; if (dlgTo < dlgFrom) dlgTo = dlgFrom; drawDlg(); });
  dlg.querySelector('.rep-to').addEventListener('change', e => { dlgTo = Math.max(dlgFrom, +e.target.value); });
  dlg.querySelector('.rep-go').addEventListener('click', () => {
    if (dlgMode === 'verse' && !dlgSpans) dlgMode = 'chapter';
    const span = dlgMode === 'verse' ? { a: dlgSpans[dlgFrom].a, b: dlgSpans[dlgTo].b, name: rangeName(dlgSpans, dlgFrom, dlgTo) } : null;
    startRepeat(dlgEl, dlgMode, dlgTimes, span); const r = R.get(dlgEl); if (r) r.total = dlgTimes; closeDlg();
    if (dlgEl.paused) { const p = dlgEl.play(); if (p && p.catch) p.catch(() => {}); }
  });
  function addRepeatButton(anchor, getEl, title, cls) {
    const b = document.createElement('button'); b.type = 'button'; b.className = cls || 'repbtn';
    b.innerHTML = LOOP + (cls ? '' : '<span>Repeat</span>');
    b.addEventListener('click', () => openRepeat(getEl, title));
    anchor(b); repButtons.push({ btn: b, getEl }); paintRepeat(); return b;
  }
  // the page's own big player
  (() => {
    const fsb = document.querySelector('.player .fsbtn'), pl = document.querySelector('.player');
    if (!pl) return;
    const pageEl = () => lastMedia;
    const title = () => (document.getElementById('now-title') || {}).textContent || '';
    addRepeatButton(b => { if (fsb) fsb.after(b); else pl.appendChild(b); }, pageEl, title);
    const fsTop = document.querySelector('.fs .fs-top');      // the full-screen player (miniplayer.js) gets one too
    if (fsTop) addRepeatButton(b => fsTop.appendChild(b), pageEl, title, 'fs-x fs-rep');
  })();


  // ------------------------------------------------------------------ 5. highlights and notes on verses
  // Tap a verse in the full-screen (book) view to highlight it in a colour and/or write a note on it. Kept on this phone
  // (localStorage 'psalter-marks'), shared by every tab; listed under "Highlights and notes" in My list.
  const MKEY = 'psalter-marks';
  const getMarks = () => { try { return JSON.parse(localStorage.getItem(MKEY) || '{}') || {}; } catch (e) { return {}; } };
  const putMarks = m => { try { localStorage.setItem(MKEY, JSON.stringify(m)); } catch (e) {} try { (TOP || window).dispatchEvent(new Event('psalter-marks')); } catch (e) {} };
  const COLORS = [['gold', 'Gold', '#e2b54a'], ['green', 'Green', '#7fbf6a'], ['blue', 'Blue', '#6fa6e0'], ['rose', 'Rose', '#e58a9a']];
  const mcss = document.createElement('style');
  mcss.textContent = COLORS.map(([k, , c]) => `.bk-v.hl-${k} { background: linear-gradient(transparent 12%, ${c}66 12%, ${c}66 92%, transparent 92%); border-radius: 3px; -webkit-box-decoration-break: clone; box-decoration-break: clone; }`).join('\n') + `
.bk-v { cursor: pointer; }
.bk-v.has-note::after { content: "\\270E"; font-size: .7em; margin-left: .15em; color: var(--accent, #9b6b1e); vertical-align: super; }
.mk-sw { display: flex; flex-wrap: wrap; gap: 10px; }
.mk-sw button { width: 46px; height: 46px; border-radius: 50%; border: 2px solid var(--line); cursor: pointer; }
.mk-sw button[aria-pressed="true"] { outline: 3px solid var(--fg); outline-offset: 2px; }
.mk-sw button.none { background: var(--surface); color: var(--muted); font: 600 13px var(--ui); width: auto; padding: 0 14px; border-radius: 999px; }
.mk-range[hidden] { display: none; }
.mk-txt { font-family: var(--body, Georgia, serif); font-size: 18px; line-height: 1.45; margin: 0; color: var(--fg); max-height: 30dvh; overflow-y: auto; }
.mk-note { width: 100%; box-sizing: border-box; min-height: 110px; font: 17px/1.4 var(--ui); padding: 10px 12px; border-radius: 12px; border: 1px solid var(--line); background: var(--surface); color: var(--fg); resize: vertical; }
.mk-note:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }`;
  document.head.appendChild(mcss);
  const DIRK = (location.pathname.match(/\/(revelation|judges|prayers|matthew|proverbs|prophets|mighty)\/[^/]*$/) || [])[1] || '';
  const KEYS = { revelation: 'revelation', judges: 'judges', prayers: 'prayers', matthew: 'matthew', proverbs: 'proverbs', prophets: 'prophets', mighty: 'mighty', '': 'psalter' };
  function curTrack() { try { const T = (0, eval)('TRACKS'), c = (0, eval)('cur'); return T[c()]; } catch (e) { return null; } }
  const markKey = (url, lab) => url + '#' + lab;
  function marksByVerse(url) {   // verse label -> { key, m, last } for this reading (a mark may cover several verses)
    const M = getMarks(), out = {};
    for (const [key, m] of Object.entries(M)) {
      if (!key.startsWith(url + '#')) continue;
      const labs = m.labs || [key.slice(url.length + 1)];
      labs.forEach((l, j) => { out[l] = { key, m, last: j === labs.length - 1 }; });
    }
    return out;
  }
  function paintMarks(root) {
    const t = curTrack(); if (!t) return;
    const url = new URL(t.file, location.href).href, by = marksByVerse(url);
    const all = [...(root || document).querySelectorAll('.bk-v[data-v]')];
    all.forEach((v, i) => {
      const hit = by[v.dataset.v], m = hit && hit.m;
      for (const [k] of COLORS) v.classList.toggle('hl-' + k, !!m && m.c === k);
      const lastOfMark = !!m && !!m.n && hit.last && (!all[i + 1] || all[i + 1].dataset.v !== v.dataset.v || all[i + 1].parentNode !== v.parentNode);
      v.classList.toggle('has-note', lastOfMark);
    });
  }
  // the chooser for one verse
  const mdlg = document.createElement('div'); mdlg.className = 'rep-dlg';
  mdlg.innerHTML = `<div class="rep-card" role="dialog" aria-modal="true" aria-labelledby="mk-h">
    <h2 id="mk-h"></h2>
    <div class="rep-range mk-range"><label>From <select class="mk-from"></select></label><label>to <select class="mk-to"></select></label></div>
    <p class="mk-txt"></p>
    <div class="rep-k">Highlight</div><div class="mk-sw"></div>
    <div class="rep-k">Note</div><textarea class="mk-note" rows="4" placeholder="Write a note on these verses"></textarea>
    <div class="rep-row"><button class="go mk-save" type="button">Save</button><button class="mk-add" type="button">Add to my list</button><button class="mk-x" type="button">Close</button></div>
  </div>`;
  let mk = null;   // { key, url, lab, title, text, a, b, k, color }
  function drawSw() {
    const sw = mdlg.querySelector('.mk-sw'); sw.innerHTML = '';
    for (const [k, name, c] of COLORS) { const b = document.createElement('button'); b.type = 'button'; b.style.background = c; b.setAttribute('aria-label', name); b.setAttribute('aria-pressed', String(mk.color === k)); b.addEventListener('click', () => { mk.color = k; drawSw(); }); sw.appendChild(b); }
    const n = document.createElement('button'); n.type = 'button'; n.className = 'none'; n.textContent = 'None'; n.setAttribute('aria-pressed', String(!mk.color)); n.addEventListener('click', () => { mk.color = ''; drawSw(); }); sw.appendChild(n);
  }
  let mkSpans = [];
  function setRangeMk(fi, ti) {      // the verses the highlight covers: from fi to ti (indexes into mkSpans)
    const sp = mkSpans; if (!sp.length) return;
    fi = Math.max(0, Math.min(sp.length - 1, fi)); ti = Math.max(fi, Math.min(sp.length - 1, ti));
    mk.fi = fi; mk.ti = ti; mk.a = sp[fi].a; mk.b = sp[ti].b; mk.labs = sp.slice(fi, ti + 1).map(x => x.lab);
    mk.name = rangeName(sp, fi, ti); mk.text = sp.slice(fi, ti + 1).map(x => x.text).join(' ');
    mdlg.querySelector('#mk-h').textContent = mk.title + ' \u00b7 ' + mk.name;
    mdlg.querySelector('.mk-txt').textContent = mk.text;
    const fill = (sel, val, lo) => { sel.innerHTML = ''; sp.forEach((x, k) => { if (k < lo) return; const o = document.createElement('option'); o.value = k;
      const w = x.text.split(' '); o.textContent = (x.unit === 'verse' ? (x.lab === 'title' ? 'Heading' : x.lab.replace(/^\d+:/, '')) : k + 1) + ' \u00b7 ' + w.slice(0, 6).join(' ') + (w.length > 6 ? '\u2026' : ''); sel.appendChild(o); }); sel.value = val; };
    fill(mdlg.querySelector('.mk-from'), fi, 0); fill(mdlg.querySelector('.mk-to'), ti, fi);
  }
  async function openMark(span) {
    const t = curTrack(); if (!t) return;
    const lab = span.dataset.v, url = new URL(t.file, location.href).href;
    await clips(); const sp = mkSpans = spansOf(url) || [];
    const hit = marksByVerse(url)[lab], old = hit ? hit.m : {};
    mk = { key: hit ? hit.key : markKey(url, lab), url, lab, title: t.title, k: KEYS[DIRK] || 'psalter', color: old.c || (old.n ? '' : 'gold') };
    mdlg.querySelector('.mk-range').hidden = !sp.length;
    if (sp.length) {
      const i = Math.max(0, sp.findIndex(x => x.lab === lab));
      const fi = hit && old.labs ? sp.findIndex(x => x.lab === old.labs[0]) : i, ti = hit && old.labs ? sp.findIndex(x => x.lab === old.labs[old.labs.length - 1]) : i;
      setRangeMk(fi < 0 ? i : fi, ti < 0 ? i : ti);
    } else {
      Object.assign(mk, { name: 'Verse ' + lab, text: span.textContent.trim(), a: 0, b: 0, labs: [lab], fi: 0, ti: 0 });
      mdlg.querySelector('#mk-h').textContent = t.title + ' \u00b7 ' + mk.name; mdlg.querySelector('.mk-txt').textContent = mk.text;
    }
    mdlg.querySelector('.mk-note').value = old.n || '';
    mdlg.querySelector('.mk-add').hidden = !(TOP && TOP.PsalterQueue && TOP.PsalterQueue.addPart);
    drawSw(); if (!mdlg.parentNode) document.body.appendChild(mdlg);
    mdlg.classList.add('on');
  }
  function saveMark() {
    const M = getMarks(), n = mdlg.querySelector('.mk-note').value.trim();
    delete M[mk.key];
    // a new range takes over any other highlight on the same verses
    const by = marksByVerse(mk.url); for (const l of mk.labs) if (by[l]) delete M[by[l].key];
    const key = markKey(mk.url, mk.labs[0]);
    if (mk.color || n) M[key] = { c: mk.color || '', n, t: mk.title, v: mk.name, x: mk.text, u: mk.url, k: mk.k, a: mk.a, b: mk.b, fi: mk.fi, ti: mk.ti, labs: mk.labs, at: new Date().toISOString() };
    putMarks(M); paintMarks(); mdlg.classList.remove('on');
    note(!mk.color && !n ? 'Highlight removed.' : 'Saved.');
  }
  mdlg.querySelector('.mk-save').addEventListener('click', saveMark);
  mdlg.querySelector('.mk-from').addEventListener('change', e => { const f = +e.target.value; setRangeMk(f, Math.max(f, mk.ti)); });
  mdlg.querySelector('.mk-to').addEventListener('change', e => setRangeMk(mk.fi, +e.target.value));
  mdlg.querySelector('.mk-x').addEventListener('click', () => mdlg.classList.remove('on'));
  mdlg.addEventListener('click', e => { if (e.target === mdlg) mdlg.classList.remove('on'); });
  mdlg.addEventListener('keydown', e => { if (e.key === 'Escape') mdlg.classList.remove('on'); });
  mdlg.querySelector('.mk-add').addEventListener('click', () => {
    const btn = mdlg.querySelector('.mk-add');
    try { TOP.PsalterQueue.addPart({ u: mk.url, t: mk.title, k: mk.k, d: 0, va: mk.a || 0.001, vb: mk.b, vl: mk.name, fi: mk.fi, ti: mk.ti });
      btn.textContent = '\u2713 Added to my list'; btn.disabled = true; btn.classList.add('done');
      note('Added to your list: ' + mk.title + ', ' + mk.name.toLowerCase());
      setTimeout(() => { btn.textContent = 'Add to my list'; btn.disabled = false; btn.classList.remove('done'); }, 2600);
    } catch (e) { note('Couldn\u2019t add it. Open the Psalter from its main page and try again.'); }
  });
  document.addEventListener('click', e => {
    const v = e.target.closest && e.target.closest('.fs .bk-v[data-v]'); if (!v) return;
    e.preventDefault(); e.stopPropagation(); openMark(v);
  }, true);
  if ('MutationObserver' in window) new MutationObserver(ms => { if (ms.some(m => [...m.addedNodes].some(n => n.nodeType === 1 && (n.matches('.bk-v, .bk-face, .bk-tx') || n.querySelector && n.querySelector('.bk-v'))))) paintMarks(); })
    .observe(document.documentElement, { childList: true, subtree: true });
  addEventListener('storage', e => { if (e.key === MKEY) paintMarks(); });
  (TOP || window).addEventListener('psalter-marks', () => paintMarks());

  if (!isTop) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(startButtons, 0)); else setTimeout(startButtons, 0);
    return;
  }

  // ------------------------------------------------------------------ 2. my list (top page only)
  const $ = id => document.getElementById(id);
  const KEY = 'psalter-list';
  const NAMES = { psalter: 'The Psalter', rev: 'Revelation', revelation: 'Revelation', judges: 'Judges', mighty: 'Mighty Men', prayers: 'Prayers',
    matthew: 'Matthew', proverbs: 'Proverbs', prophets: 'The Prophets' };
  const COLS = [['psalter', 'The Psalter', 'index.html'], ['revelation', 'Revelation', 'revelation/index.html'], ['judges', 'Judges by the Fire', 'judges/index.html'],
    ['mighty', 'The Mighty Men of David', 'mighty/index.html'], ['prayers', 'Prayers', 'prayers/index.html'], ['matthew', 'Matthew', 'matthew/index.html'],
    ['proverbs', 'Proverbs', 'proverbs/index.html'], ['prophets', 'The Prophets', 'prophets/index.html']];
  let S = { items: [], i: 0, t: 0, lr: 1, ip: 0, pass: 0 };
  try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); if (v && Array.isArray(v.items)) S = { items: v.items, i: +v.i || 0, t: +v.t || 0, lr: +v.lr || 1, ip: +v.ip || 0, pass: +v.pass || 0 }; } catch (e) {}
  const plays = it => (it && it.r) || 1;   // how many times each reading plays in a row (-1: forever); S.lr: times through the whole list
  if (S.i >= S.items.length) { S.i = 0; S.t = 0; }
  let savedAt = 0;
  const save = (now) => { if (!now && Date.now() - savedAt < 3000) return; savedAt = Date.now(); try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} };
  const fmt = s => { s = Math.max(0, Math.round(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
    return h ? h + ':' + String(m).padStart(2, '0') + ':' + String(x).padStart(2, '0') : m + ':' + String(x).padStart(2, '0'); };
  const long = s => { const m = Math.round(s / 60); return m >= 60 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : m + ' min'; };

  const qa = new Audio(); qa.preload = 'auto'; qa.__queue = true;
  let loadedIdx = -1, engaged = false, lastOther = null;

  function frames() { return [...document.querySelectorAll('iframe')]; }
  function tellAll() {
    try { dispatchEvent(new Event('psalter-queue')); } catch (e) {}
    for (const f of frames()) { try { f.contentWindow.dispatchEvent(new Event('psalter-queue')); } catch (e) {} }
  }
  function pauseOthers() {
    try { if (typeof window.pause === 'function') window.pause(); } catch (e) {}
    for (const f of frames()) { try { const w = f.contentWindow; if (w && typeof w.pause === 'function') w.pause(); } catch (e) {} }
  }
  function lighten() {   // free the memory of tabs that aren't on screen, so the phone is less likely to close the app
    for (const f of frames()) {
      if (!f.getAttribute('src') || f.offsetParent !== null || getComputedStyle(f).display !== 'none') continue;
      try { f.src = 'about:blank'; f.removeAttribute('src'); } catch (e) {}
    }
  }

  async function qplay(i, at) {
    if (!S.items.length) return;
    if (i != null) { const ni = Math.max(0, Math.min(S.items.length - 1, i)); if (ni !== S.i || !at) S.ip = 0; S.i = ni; S.t = at || 0; }
    pauseOthers(); engaged = true;
    const it = S.items[S.i];
    if (!S.t && it.va) S.t = Math.max(0, it.va - 0.15);     // a reading set to chosen verses starts at the first of them
    if (loadedIdx !== S.i || qa.getAttribute('src') !== it.u) {
      qa.src = it.u; loadedIdx = S.i;
      const t0 = S.t; if (t0 > 0) qa.addEventListener('loadedmetadata', () => { try { qa.currentTime = t0; } catch (e) {} }, { once: true });
    } else if (Math.abs(qa.currentTime - S.t) > 1 && S.t > 0) { try { qa.currentTime = S.t; } catch (e) {} }
    session(); paint(); save(true);
    try { await qa.play(); } catch (e) { if (e && e.name === 'NotAllowedError') status('Press play to start.'); }
    paint(); setTimeout(lighten, 4000);
  }
  function qpause() { qa.pause(); S.t = qa.currentTime || S.t; save(true); paint(); }
  function qnext() { if (S.i + 1 < S.items.length) qplay(S.i + 1, 0); }
  function qprev() { if ((qa.currentTime || 0) > 5) { qa.currentTime = 0; S.t = 0; paint(); } else if (S.i > 0) qplay(S.i - 1, 0); }
  let finishing = false;
  function itemDone() {        // the reading (or its chosen verses) has finished
    if (finishing) return; finishing = true; setTimeout(() => { finishing = false; }, 800);
    const it = S.items[S.i];
    S.ip = (S.ip || 0) + 1;
    if (plays(it) === -1 || S.ip < plays(it)) { const a = it.va ? Math.max(0, it.va - 0.15) : 0; S.t = a; try { qa.currentTime = a; } catch (e) {}
      if (qa.paused) { const p = qa.play(); if (p && p.catch) p.catch(() => {}); } save(true); paint(); return; }
    S.ip = 0;
    if (S.i + 1 < S.items.length) { qplay(S.i + 1, 0); return; }
    S.pass = (S.pass || 0) + 1;
    if (S.lr === -1 || S.pass < (S.lr || 1)) { qplay(0, 0); return; }
    // the whole list has played: clear it, so the next list starts fresh
    qa.pause(); qa.removeAttribute('src'); try { qa.load(); } catch (e) {} loadedIdx = -1; engaged = false;
    S = { items: [], i: 0, t: 0, lr: S.lr || 1, ip: 0, pass: 0 }; save(true); changed(); toast('Finished your list.');
  }
  qa.addEventListener('ended', itemDone);
  const atEnd = () => { const it = S.items[S.i]; if (engaged && it && it.vb && loadedIdx === S.i && !qa.paused && !qa.seeking && qa.currentTime >= it.vb - 0.1) itemDone(); };
  qa.addEventListener('timeupdate', atEnd); setInterval(atEnd, 100);
  qa.addEventListener('timeupdate', () => { if (!qa.seeking && loadedIdx === S.i) { S.t = qa.currentTime; save(); } tick(); });
  for (const ev of ['play', 'pause', 'playing', 'waiting']) qa.addEventListener(ev, paint);

  // the lock screen and car controls belong to the top page; send them to whatever is playing
  function other() { try { return lastOther && lastOther.document ? lastOther : window; } catch (e) { return window; } }
  function session() {
    if (!('mediaSession' in navigator)) return;
    try {
      const it = engaged && S.items[S.i];
      if (it) navigator.mediaSession.metadata = new MediaMetadata({ title: it.t, artist: NAMES[it.k] || 'The Psalter', album: 'My list · ' + (S.i + 1) + ' of ' + S.items.length,
        artwork: [{ src: new URL('icon-512.png', location.href).href, sizes: '512x512', type: 'image/png' }] });
      navigator.mediaSession.playbackState = engaged ? (qa.paused ? 'paused' : 'playing') : navigator.mediaSession.playbackState;
    } catch (e) {}
  }
  const call = (w, name, ...a) => { try { if (w && typeof w[name] === 'function') return w[name](...a); } catch (e) {} };
  try {
    if ('mediaSession' in navigator) {
      const ms = navigator.mediaSession;
      const set = (a, f) => { try { ms.setActionHandler(a, f); } catch (e) {} };
      set('play', () => { if (engaged) qplay(); else call(other(), 'start'); });
      set('pause', () => { if (engaged) qpause(); else call(other(), 'pause'); });
      set('nexttrack', () => { if (engaged) qnext(); else call(other(), 'next', false); });
      set('previoustrack', () => { if (engaged) qprev(); else call(other(), 'prev'); });
      set('seekto', d => { if (engaged) { try { qa.currentTime = d.seekTime || 0; } catch (e) {} } else seekOther(d.seekTime || 0, true); });
      set('seekbackward', d => { if (engaged) qa.currentTime = Math.max(0, qa.currentTime - (d.seekOffset || 15)); else seekOther(-(d.seekOffset || 15)); });
      set('seekforward', d => { if (engaged) qa.currentTime = Math.min(qa.duration || 1e9, qa.currentTime + (d.seekOffset || 15)); else seekOther(d.seekOffset || 15); });
    }
  } catch (e) {}
  function seekOther(v, absolute) {   // through the tab's own seek bar, the way miniplayer.js does it
    const w = other(); if (!w) return;
    try {
      const d = w.document, seek = d.getElementById('seek'), dur = (d.getElementById('t-dur') || {}).textContent || '';
      const total = dur.split(':').map(Number).reduce((a, b) => a * 60 + b, 0); if (!(total > 0)) return;
      const now = seek.value / 100 * total, to = Math.max(0, Math.min(total - 0.5, absolute ? v : now + v));
      seek.value = (to / total * 100).toFixed(3);
      seek.dispatchEvent(new Event('input', { bubbles: true })); seek.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (e) {}
  }

  window.PsalterQueue = {
    has: u => S.items.some(x => x.u === u && !x.vl),
    addPart(item) { S.items.push(item); save(true); changed(); },
    toggle(item) {
      const k = S.items.findIndex(x => x.u === item.u && !x.vl);
      if (k >= 0) removeAt(k); else { S.items.push(item); save(true); changed(); toast('Added to your list: ' + item.t); }
    },
    otherStarted(w) {   // a tab's own player started: it takes over from the list
      lastOther = w;
      if (engaged) { qa.pause(); S.t = qa.currentTime || S.t; engaged = false; save(true); paint(); }
      // mirror the tab's lock-screen title in the top page
      setTimeout(() => { try { const m = w.navigator.mediaSession && w.navigator.mediaSession.metadata;
        if (m && w !== window) navigator.mediaSession.metadata = new MediaMetadata({ title: m.title, artist: m.artist, album: m.album }); } catch (e) {} }, 300);
    },
  };
  function removeAt(k) {
    const wasCur = k === S.i;
    S.items.splice(k, 1);
    if (k < S.i) S.i--;
    if (wasCur) { if (engaged && !qa.paused) { qa.pause(); } loadedIdx = -1; S.t = 0; if (S.i >= S.items.length) S.i = 0; engaged = engaged && S.items.length > 0; }
    if (!S.items.length) { qa.pause(); qa.removeAttribute('src'); qa.load(); engaged = false; S = { items: [], i: 0, t: 0, lr: S.lr || 1, ip: 0, pass: 0 }; }
    save(true); changed();
  }
  function move(k, d) {
    const j = k + d; if (j < 0 || j >= S.items.length) return;
    [S.items[k], S.items[j]] = [S.items[j], S.items[k]];
    if (S.i === k) S.i = j; else if (S.i === j) S.i = k;
    if (loadedIdx === k) loadedIdx = j; else if (loadedIdx === j) loadedIdx = k;
    save(true); changed();
  }
  function changed() { tellAll(); paint(); if (!$('q').hidden) renderSheet(); }

  // ------------------------------------------------------------------ the bar and the sheet
  const style = document.createElement('style');
  style.textContent = `
.tab.q-tab { display: inline-flex; align-items: center; gap: 6px; }
.tab.q-tab svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
.tab.q-tab.q-compact .q-label { display: none; }
.tabs .tab.q-tab svg { fill: none !important; stroke: currentColor !important; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.tab.q-tab .q-count { font-variant-numeric: tabular-nums; min-width: 1.4em; padding: 0 5px; border-radius: 999px; background: var(--accent); color: var(--accent-ink); font-size: 12px; line-height: 1.5; text-align: center; }
.tab.q-tab .q-count:empty { display: none; }
.qbar { position: fixed; left: 0; right: 0; bottom: 0; z-index: 25; display: none; box-sizing: border-box;
  padding: 10px max(12px, env(safe-area-inset-left)) calc(10px + env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-right));
  background: color-mix(in srgb, var(--surface) 96%, transparent); -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px);
  border-top: 1px solid var(--line); color: var(--fg); box-shadow: 0 -8px 24px rgba(0,0,0,.12); }
.qbar.on { display: block; }
.qbar-in { max-width: 720px; margin: 0 auto; display: flex; flex-direction: column; gap: 4px; }
.qbar-row { display: flex; align-items: center; gap: 8px; }
.qbar-text { flex: 1; min-width: 0; display: flex; flex-direction: column; cursor: pointer; background: none; border: 0; color: inherit; text-align: left; padding: 0; font: inherit; }
.qbar-label { font-family: var(--ui); font-size: 12px; letter-spacing: .12em; text-transform: uppercase; color: var(--accent); }
.qbar-title { font-family: var(--display); font-size: 19px; line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.qbar button.qb { flex: none; width: 46px; height: 46px; border: 0; border-radius: 50%; background: none; color: var(--fg); display: grid; place-items: center; cursor: pointer; }
.qbar button.qb svg { width: 24px; height: 24px; fill: currentColor; }
.qbar button.qb.qrep svg { fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; width: 22px; height: 22px; }
.qbar button.qb.qrep.on { color: var(--accent); }
.qbar button.qb.play { width: 52px; height: 52px; background: var(--accent); color: var(--accent-ink); }
.qbar button.qb:focus-visible, .qbar-text:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.qbar-seek { display: flex; align-items: center; gap: 10px; font-family: var(--ui); font-size: 13px; color: var(--muted); font-variant-numeric: tabular-nums; }
.qbar-seek input { flex: 1; min-width: 0; accent-color: var(--accent); height: 26px; }
html.fs-child .qbar { display: none !important; }
html.q-on .mini { bottom: calc(var(--qbar-h, 0px) + 8px) !important; }
#q [hidden] { display: none !important; }
.q-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.q-item { display: flex; align-items: center; gap: 6px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); padding: 6px 6px 6px 12px; }
.q-item.cur { border-color: var(--accent); }
.q-item .q-n { flex: none; width: 1.6em; font-family: var(--ui); font-weight: 700; color: var(--accent); font-variant-numeric: tabular-nums; }
.q-item .q-txt { flex: 1; min-width: 0; display: flex; flex-direction: column; background: none; border: 0; color: inherit; text-align: left; font: inherit; cursor: pointer; padding: 4px 0; }
.q-item .q-t { font-family: var(--display); font-size: 19px; line-height: 1.2; }
.q-item .q-m { font-family: var(--ui); font-size: 13.5px; color: var(--muted); }
.q-item .q-m b { color: var(--accent); font-weight: 600; }
.q-item button.qi { flex: none; width: 40px; height: 40px; border-radius: 50%; border: 0; background: none; color: var(--muted); cursor: pointer; display: grid; place-items: center; }
.q-item button.qi svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.q-item button.qi:disabled { opacity: .25; cursor: default; }
.q-item button.qi:focus-visible, .q-item .q-txt:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.q-empty { font-family: var(--ui); font-size: 16px; color: var(--muted); margin: 0; padding: 14px 16px; border: 1px dashed var(--line); border-radius: 12px; }
.q-actions { display: flex; flex-wrap: wrap; gap: 10px; }
.q-item button.qi.qrc { width: auto; min-width: 40px; padding: 0 8px; border-radius: 999px; font-family: var(--ui); font-size: 15px; font-weight: 600; font-variant-numeric: tabular-nums; border: 1px solid var(--line); color: var(--muted); }
.q-item button.qi.qrc.on { border-color: var(--accent); background: var(--accent); color: var(--accent-ink); }
.q-lr { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.q-lr span { font-family: var(--ui); font-size: 15px; color: var(--muted); margin-right: 4px; }
.q-part { display: flex; flex-wrap: wrap; gap: 8px; width: 100%; }
.q-part > button { font-family: var(--ui); font-size: 15px; min-height: 40px; padding: 6px 14px; border-radius: 999px; border: 1px solid var(--line); background: var(--surface); color: var(--fg); cursor: pointer; }
.q-part > button[aria-pressed="true"] { border-color: var(--accent); background: var(--accent); color: var(--accent-ink); }
.q-part .rep-range { width: 100%; }
.q-mk { align-items: flex-start; }
.nb-read { font-family: var(--display); font-size: 20px; margin: 10px 0 6px; color: var(--accent); }
.nb-tools { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.nb-tools input { flex: 1 1 200px; min-width: 0; min-height: 46px; box-sizing: border-box; padding: 8px 14px; border-radius: 999px; border: 1px solid var(--line); background: var(--surface); color: var(--fg); font: 16px var(--ui); }
.nb-note { width: 100%; box-sizing: border-box; margin-top: 8px; font: 16px/1.4 var(--ui); padding: 8px 10px; border-radius: 10px; border: 1px solid var(--line); background: var(--bg); color: var(--fg); resize: none; overflow: hidden; }
.nb-note:focus-visible, .nb-tools input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.nb-saved { font: 13px var(--ui); color: var(--accent); min-height: 1em; }
.q-item button.qi.done { color: var(--accent); }
#nb [hidden] { display: none !important; }
.q-mk .q-dot { flex: none; width: 14px; height: 14px; border-radius: 50%; margin-top: 10px; border: 1px solid var(--line); }
.q-mk .q-x { font-family: var(--body); font-size: 15.5px; color: var(--fg); opacity: .85; margin-top: 2px; }
.q-mk .q-note { font-family: var(--ui); font-size: 15px; color: var(--accent); margin-top: 4px; white-space: pre-wrap; }
.q-mk .q-note:empty { display: none; }
.q-ed { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 4px 6px 8px 40px; }
.q-ed[hidden] { display: none; }
.q-lr button:focus-visible, .q-item button.qi.qrc:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.q-h3 { font-family: var(--display); font-weight: 400; font-size: 24px; margin: 8px 0 0; }
.q-cols { display: flex; flex-direction: column; gap: 10px; }
.q-col { border: 1px solid var(--line); border-radius: 14px; background: var(--surface); }
.q-col > summary { list-style: none; cursor: pointer; padding: 14px 16px; font-family: var(--display); font-size: 21px; display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.q-col > summary::-webkit-details-marker { display: none; }
.q-col > summary span { font-family: var(--ui); font-size: 14px; color: var(--muted); }
.q-col[open] > summary { border-bottom: 1px solid var(--line); }
.q-tracks { list-style: none; margin: 0; padding: 4px 6px 8px; }
.q-tr { display: flex; align-items: center; gap: 8px; width: 100%; border: 0; background: none; color: inherit; text-align: left; cursor: pointer; padding: 10px 10px; border-radius: 10px; font: inherit; }
.q-tr:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.q-tr .q-t { flex: 1; min-width: 0; font-family: var(--body); font-size: 17px; }
.q-tr .q-d { font-family: var(--ui); font-size: 14px; color: var(--muted); font-variant-numeric: tabular-nums; }
.q-tr svg { flex: none; width: 22px; height: 22px; fill: none; stroke: var(--muted); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.q-tr.on svg { stroke: var(--accent); }
.q-tr.on .q-t { color: var(--accent); }
.q-toast { position: fixed; left: 50%; bottom: calc(var(--qbar-h, 0px) + 24px + env(safe-area-inset-bottom)); transform: translateX(-50%); z-index: 45; max-width: calc(100% - 32px);
  font-family: var(--ui); font-size: 15px; padding: 10px 16px; border-radius: 999px; background: var(--fg); color: var(--bg); box-shadow: 0 6px 20px rgba(0,0,0,.2);
  opacity: 0; transition: opacity .25s; pointer-events: none; }
.q-toast.on { opacity: 1; }`;
  document.head.appendChild(style);

  const I = {
    play: '<path d="M7 4.5v15l13-7.5z"/>', pause: '<path d="M6 4.5h4.5v15H6zM13.5 4.5H18v15h-4.5z"/>',
    prev: '<path d="M6 5h2v14H6zM20 5v14L9 12z"/>', next: '<path d="M16 5h2v14h-2zM4 5v14l11-7z"/>',
    up: '<path d="M12 19V5M6 11l6-6 6 6"/>', down: '<path d="M12 5v14M6 13l6 6 6-6"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', tick: '<path d="M5 12.5l4.2 4.2L19 7"/>', list: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  };
  // tab bar button
  const tabBtn = document.createElement('button');
  tabBtn.className = 'tab of-tab q-tab'; tabBtn.id = 'q-open'; tabBtn.type = 'button'; tabBtn.setAttribute('aria-haspopup', 'dialog');
  tabBtn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${I.list}</svg><span class="q-label">My list</span> <span class="q-count"></span>`;
  tabBtn.setAttribute('aria-label', 'My list');
  const ofBtn = $('of-open'), bar0 = document.querySelector('.tabs');
  if (ofBtn) ofBtn.before(tabBtn); else if (bar0) bar0.appendChild(tabBtn);
  tabBtn.addEventListener('click', openSheet);
  try { if (bar0 && getComputedStyle(bar0).flexWrap === 'nowrap') tabBtn.classList.add('q-compact'); } catch (e) {}   // one-row headers (book pages): icon only

  // the bar
  const bar = document.createElement('div'); bar.className = 'qbar'; bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', 'My list player');
  bar.innerHTML = `<div class="qbar-in"><div class="qbar-row">
    <button class="qbar-text" type="button" aria-label="Open my list"><span class="qbar-label"></span><span class="qbar-title"></span></button>
    <button class="qb" data-a="prev" type="button" aria-label="Previous in my list"><svg viewBox="0 0 24 24" aria-hidden="true">${I.prev}</svg></button>
    <button class="qb play" data-a="play" type="button" aria-label="Play my list"><svg viewBox="0 0 24 24" aria-hidden="true">${I.play}</svg></button>
    <button class="qb" data-a="next" type="button" aria-label="Next in my list"><svg viewBox="0 0 24 24" aria-hidden="true">${I.next}</svg></button>
  </div><div class="qbar-seek"><span class="q-cur">0:00</span><input type="range" min="0" max="1000" value="0" step="1" aria-label="Position"><span class="q-dur">0:00</span></div></div>`;
  document.body.appendChild(bar);
  addRepeatButton(b => bar.querySelector('[data-a="prev"]').before(b), () => (engaged ? qa : null), () => (S.items[S.i] || {}).t || '', 'qb qrep');
  const spacer = document.createElement('div'); spacer.setAttribute('aria-hidden', 'true'); document.body.appendChild(spacer);
  const bseek = bar.querySelector('input'); let dragging = false;
  bar.querySelector('.qbar-text').addEventListener('click', openSheet);
  bar.addEventListener('click', e => { const b = e.target.closest('.qb'); if (!b) return; const a = b.dataset.a;
    if (a === 'play') { if (engaged && !qa.paused) qpause(); else qplay(); } else if (a === 'next') qnext(); else qprev(); });
  bseek.addEventListener('input', () => { dragging = true; bar.querySelector('.q-cur').textContent = fmt(bseek.value / 1000 * (qa.duration || curDur())); });
  bseek.addEventListener('change', () => { dragging = false; const t = bseek.value / 1000 * (qa.duration || curDur());
    if (loadedIdx === S.i) { try { qa.currentTime = t; } catch (e) {} } S.t = t; save(true); tick(); });
  const curDur = () => (S.items[S.i] || {}).d || 0;

  let barShown = false;
  function layout() {
    const h = barShown && !document.documentElement.classList.contains('fs-child') ? bar.offsetHeight : 0;
    document.documentElement.classList.toggle('q-on', barShown);
    document.documentElement.style.setProperty('--qbar-h', h + 'px');
    spacer.style.height = h ? (h + 16) + 'px' : '0';
    for (const f of frames()) {
      const top = f.style.top || '0px';
      if (h) f.style.setProperty('height', `calc(100dvh - ${top} - ${h}px)`, 'important'); else f.style.removeProperty('height');
    }
    if (!h) try { dispatchEvent(new Event('resize')); } catch (e) {}   // the tab code puts its own heights back
  }
  function paint() {
    const n = S.items.length;
    tabBtn.querySelector('.q-count').textContent = n ? String(n) : '';
    const show = n > 0 && (engaged || S.t > 0 || S.i > 0);
    if (show !== barShown) { barShown = show; bar.classList.toggle('on', show); layout(); }
    if (!n) return;
    const it = S.items[S.i], on = engaged && !qa.paused;
    const pr = plays(it), rnd = S.lr === -1 ? ' · round ' + ((S.pass || 0) + 1) : S.lr > 1 ? ' · round ' + ((S.pass || 0) + 1) + ' of ' + S.lr : '';
    bar.querySelector('.qbar-label').textContent = 'My list · ' + (S.i + 1) + ' of ' + n + (pr === -1 ? ' · on repeat' : pr > 1 ? ' · play ' + ((S.ip || 0) + 1) + ' of ' + pr : '') + rnd + (engaged ? (on ? '' : ' · paused') : ' · ready to resume');
    bar.querySelector('.qbar-title').textContent = it.t + (it.vl ? ' \u00b7 ' + it.vl : '');
    const pb = bar.querySelector('.qb.play'); pb.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${on ? I.pause : I.play}</svg>`;
    pb.setAttribute('aria-label', on ? 'Pause my list' : 'Play my list');
    bar.querySelector('[data-a="prev"]').disabled = S.i === 0 && (qa.currentTime || 0) < 5;
    bar.querySelector('[data-a="next"]').disabled = S.i + 1 >= n;
    session(); tick();
    if (!$('q').hidden) paintSheetState();
  }
  function tick() {
    if (!barShown || dragging) return;
    const d = (loadedIdx === S.i && qa.duration) || curDur(), t = loadedIdx === S.i ? qa.currentTime : S.t;
    bseek.value = d ? Math.round(t / d * 1000) : 0;
    bar.querySelector('.q-cur').textContent = fmt(t); bar.querySelector('.q-dur').textContent = fmt(d);
  }
  setInterval(() => { if (engaged && !qa.paused) tick(); }, 500);
  addEventListener('resize', () => { if (barShown) setTimeout(layout, 0); });
  if ('MutationObserver' in window) new MutationObserver(() => { if (barShown) layout(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

  let toastEl = null, toastT = 0;
  function toast(msg) {
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'q-toast'; toastEl.setAttribute('role', 'status'); document.body.appendChild(toastEl); }
    toastEl.textContent = msg; toastEl.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('on'), 1800);
  }

  // the sheet
  const sheet = document.createElement('section');
  sheet.className = 'cm'; sheet.id = 'q'; sheet.hidden = true; sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-modal', 'true'); sheet.setAttribute('aria-labelledby', 'q-h');
  sheet.innerHTML = `<div class="cm-in">
    <div class="cm-head"><h2 id="q-h">My list</h2><button class="cm-x" id="q-close" type="button">Close</button></div>
    <p class="cm-lede">Pick what to listen to, from any collection, and it plays straight through, one after another. Handy before a drive.</p>
    <p class="of-sum" id="q-sum"></p>
    <ol class="q-list" id="q-items"></ol>
    <div class="q-lr" id="q-lr" role="group" aria-label="Times through the whole list"><span>Play the whole list</span></div>
    <p class="cm-help">Tap the \u00d71 beside a reading to play just some of its verses, or to play it several times in a row.</p>
    <div class="q-actions">
      <button class="cm-btn go" id="q-play" type="button">Play my list</button>
      <button class="cm-btn" id="q-save" type="button" hidden>Save it on this phone</button>
      <button class="cm-btn" id="q-clear" type="button">Clear the list</button>
    </div>
    <div class="cm-prog" id="q-prog" hidden><progress id="q-bar" max="1" value="0"></progress><span id="q-ptext"></span></div>
    <p class="cm-status" id="q-status" role="status"></p>
    <p class="cm-help" id="q-savehelp" hidden>Saving puts the recordings on the phone, so the list keeps playing where there is no signal. They stay saved until you remove them on the Offline page.</p>
    <h3 class="q-h3">Add readings</h3>
    <p class="cm-help">Open a collection and tap a reading to add it. Tap it again to take it off. You can also tap the + beside any reading on its own tab.</p>
    <div class="q-cols" id="q-cols"></div>
  </div>`;
  document.body.appendChild(sheet);
  const status = m => { const s = $('q-status'); if (s) s.textContent = m || ''; if (m && sheet.hidden) toast(m); };
  $('q-close').addEventListener('click', closeSheet);
  sheet.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });
  $('q-play').addEventListener('click', () => { if (engaged && !qa.paused) qpause(); else { closeSheet(); qplay(); } });
  $('q-clear').addEventListener('click', () => { if (!S.items.length) return; if (!confirm('Clear your whole list?')) return;
    qa.pause(); qa.removeAttribute('src'); qa.load(); engaged = false; loadedIdx = -1; S = { items: [], i: 0, t: 0, lr: S.lr || 1, ip: 0, pass: 0 }; save(true); changed(); });
  $('q-save').addEventListener('click', saveList);
  const toInf = n => n === -1 ? Infinity : (n || 1), fromInf = v => v === Infinity ? -1 : v;
  const lrCounter = counter(() => toInf(S.lr), v => { S.lr = fromInf(v); if (v !== Infinity && (S.pass || 0) >= v) S.pass = 0; save(true); paint(); }, timesWord);
  $('q-lr').appendChild(lrCounter);
  let lastFocus = null;
  function openSheet() { lastFocus = document.activeElement; sheet.hidden = false; document.documentElement.classList.add('cm-open'); renderSheet(); loadCatalog(); $('q-close').focus(); }
  function closeSheet() { sheet.hidden = true; document.documentElement.classList.remove('cm-open'); try { lastFocus && lastFocus.focus(); } catch (e) {} }

  let saved = new Set();
  const canSave = () => 'caches' in window && !!(navigator.serviceWorker && navigator.serviceWorker.controller);
  async function readSaved() {
    saved = new Set(); if (!('caches' in window)) return;
    try { const c = await caches.open('psalter-audio'); for (const r of await c.keys()) saved.add(r.url); } catch (e) {}
  }
  function renderSheet() {
    const ol = $('q-items'); ol.innerHTML = '';
    if (!S.items.length) {
      const p = document.createElement('li'); p.className = 'q-empty'; p.textContent = 'Your list is empty. Add readings below.'; ol.appendChild(p);
    }
    S.items.forEach((it, k) => {
      const li = document.createElement('li'); li.className = 'q-item' + (k === S.i && (engaged || S.t > 0) ? ' cur' : '');
      li.innerHTML = `<span class="q-n">${k + 1}</span><button class="q-txt" type="button"><span class="q-t"></span><span class="q-m"></span></button>
        <button class="qi qrc" data-a="rep" type="button"></button>
        <button class="qi" data-a="up" type="button" aria-label="Move up"${k === 0 ? ' disabled' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${I.up}</svg></button>
        <button class="qi" data-a="down" type="button" aria-label="Move down"${k === S.items.length - 1 ? ' disabled' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${I.down}</svg></button>
        <button class="qi" data-a="x" type="button" aria-label="Remove"><svg viewBox="0 0 24 24" aria-hidden="true">${I.x}</svg></button>`;
      li.querySelector('.q-t').textContent = it.t;
      li.querySelector('.q-txt').setAttribute('aria-label', 'Play ' + it.t);
      li.querySelector('.q-txt').addEventListener('click', () => { closeSheet(); qplay(k, k === S.i ? S.t : 0); });
      li.querySelector('[data-a="up"]').addEventListener('click', () => move(k, -1));
      li.querySelector('[data-a="down"]').addEventListener('click', () => move(k, 1));
      li.querySelector('[data-a="x"]').addEventListener('click', () => removeAt(k));
      const rc = li.querySelector('[data-a="rep"]');
      const drawRc = () => { const r = plays(it); rc.textContent = r === -1 ? '\u221e' : '\u00d7' + r; rc.classList.toggle('on', r !== 1 || !!it.vl);
        rc.setAttribute('aria-label', (r === -1 ? 'Plays continuously' : r === 1 ? 'Plays once' : 'Plays ' + r + ' times in a row') + '. Tap to change'); };
      drawRc();
      ol.appendChild(li);
      const ed = document.createElement('li'); ed.className = 'q-ed'; ed.hidden = true;
      const lead = document.createElement('span'); lead.className = 'rc-lead'; lead.textContent = 'Play it';
      ed.append(lead, counter(() => toInf(plays(it)), v => { const n = fromInf(v); if (n === 1) delete it.r; else it.r = n; if (k === S.i && n !== -1 && (S.ip || 0) >= n) S.ip = 0; save(true); drawRc(); paint(); },
        n => n === 0 ? 'in a row' : (n === 1 ? 'time' : 'times in a row')));
      const part = document.createElement('div'); part.className = 'q-part'; ed.appendChild(part);
      const drawPart = () => {
        part.innerHTML = '';
        const sp = spansOf(it.u), mk = (lab, on, f) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = lab; b.setAttribute('aria-pressed', String(on)); b.addEventListener('click', f); part.appendChild(b); };
        if (!sp) { if (!CLIPS) clips().then(drawPart); return; }
        mk('Whole reading', !it.va && !it.vb, () => { delete it.va; delete it.vb; delete it.vl; delete it.fi; delete it.ti; saveIt(); });
        mk(sp[0].unit === 'verse' ? 'Chosen verses' : 'Chosen lines', !!(it.va || it.vb), () => { if (!(it.va || it.vb)) setRange(0, sp.length - 1); });
        if (it.va || it.vb) {
          const box = document.createElement('div'); box.className = 'rep-range';
          box.innerHTML = '<label>From <select class="qf"></select></label><label>to <select class="qt"></select></label>';
          const fill = (sel, val, lo) => { sp.forEach((x, k) => { if (k < lo) return; const o = document.createElement('option'); o.value = k;
            const w = x.text.split(' '); o.textContent = (x.unit === 'verse' ? (x.lab === 'title' ? 'Heading' : x.lab) : k + 1) + ' \u00b7 ' + w.slice(0, 6).join(' ') + (w.length > 6 ? '\u2026' : ''); sel.appendChild(o); }); sel.value = val; };
          const fi = it.fi || 0, ti = it.ti != null ? it.ti : sp.length - 1;
          fill(box.querySelector('.qf'), fi, 0); fill(box.querySelector('.qt'), ti, fi);
          box.querySelector('.qf').addEventListener('change', e => { const f = +e.target.value; setRange(f, Math.max(f, it.ti != null ? it.ti : f)); });
          box.querySelector('.qt').addEventListener('change', e => setRange(it.fi || 0, +e.target.value));
          part.appendChild(box);
        }
        function setRange(f, t) { it.fi = f; it.ti = t; it.va = sp[f].a; it.vb = t >= sp.length - 1 ? 0 : sp[t].b; if (!it.va) it.va = 0.001; it.vl = rangeName(sp, f, t); saveIt(); }
        function saveIt() { drawRc(); if (k === S.i) { S.ip = 0; if (!engaged) S.t = 0; } save(true); drawPart(); paintSheetState(); paint(); }
      };
      drawPart();
      ol.appendChild(ed);
      rc.setAttribute('aria-expanded', 'false');
      rc.addEventListener('click', () => { ed.hidden = !ed.hidden; rc.setAttribute('aria-expanded', String(!ed.hidden)); if (!ed.hidden) ed.querySelector('input').focus(); });
    });
    paintSheetState();
    readSaved().then(paintSheetState);
    renderCols();
  }
  // ------------------------------------------------------------------ the notebook: its own page
  // (Aaron, 28 Nov: "a separate page, themed as a notebook"; then "classy, like the rest of the app": a leather journal
  // lying open on a dark writing desk, cream ruled paper with a gilt margin, notes in italic ink, a wax seal per entry)
  const nbBtn = document.createElement('button');
  nbBtn.className = 'tab of-tab q-tab'; nbBtn.id = 'nb-open'; nbBtn.type = 'button'; nbBtn.setAttribute('aria-haspopup', 'dialog'); nbBtn.setAttribute('aria-label', 'Notebook');
  nbBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.5h11a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5H6z"/><path d="M6 3.5v17M9.5 8h6M9.5 11.5h6"/></svg><span class="q-label">Notebook</span>';
  if (tabBtn.classList.contains('q-compact')) nbBtn.classList.add('q-compact');
  tabBtn.after(nbBtn);
  const nbcss = document.createElement('style');
  nbcss.textContent = `
.nbk { position: fixed; inset: 0; z-index: 32; overflow-y: auto; -webkit-overflow-scrolling: touch; overscroll-behavior: contain;
  padding: calc(74px + env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) calc(30px + env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left));
  background:   /* a walnut writing desk under a lamp */
    radial-gradient(90% 55% at 20% 6%, rgba(255,196,120,.22), transparent 60%),
    radial-gradient(140% 90% at 50% 35%, transparent 45%, rgba(0,0,0,.6)),
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='600' height='300'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.02 0.6' numOctaves='2' seed='3'/%3E%3CfeColorMatrix values='0 0 0 0 .35  0 0 0 0 .22  0 0 0 0 .1  0 0 0 .5 -.12'/%3E%3C/filter%3E%3Crect width='600' height='300' filter='url(%23g)'/%3E%3C/svg%3E") 0 0 / 600px 300px,
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='900' height='600'%3E%3Cfilter id='w'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.0035 0.09' numOctaves='4' seed='7'/%3E%3CfeColorMatrix values='0 0 0 0 .16  0 0 0 0 .09  0 0 0 0 .04  0 0 0 1.4 -.35'/%3E%3C/filter%3E%3Crect width='900' height='600' filter='url(%23w)'/%3E%3C/svg%3E") 0 0 / 900px 600px,
    linear-gradient(180deg, #4a2c19, #331d0f 55%, #24140a); background-attachment: local; }
.nbk[hidden] { display: none !important; }
.nbk-ink { position: absolute; top: calc(2px + env(safe-area-inset-top)); right: max(18px, env(safe-area-inset-right)); width: 116px; height: 63px; pointer-events: none; filter: drop-shadow(0 6px 6px rgba(0,0,0,.5)); }
.nbk-x { position: absolute; top: calc(16px + env(safe-area-inset-top)); left: max(14px, env(safe-area-inset-left)); min-height: 42px; padding: 6px 20px; border-radius: 999px;
  border: 1px solid #c89a45; background: linear-gradient(#3a2414, #24150a); color: #f0d58c; font: 500 16px var(--ui, system-ui); cursor: pointer;
  box-shadow: inset 0 1px 0 rgba(255,230,170,.25), 0 3px 8px rgba(0,0,0,.5); }
.nbk-book { position: relative; max-width: 640px; margin: 0 auto; border-radius: 5px 12px 12px 5px; padding: 14px 16px 16px 14px;
  background: radial-gradient(110% 60% at 25% 0%, rgba(255,210,170,.16), transparent 55%), url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='220' height='220'%3E%3Cfilter id='l'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.32' numOctaves='3' seed='5' stitchTiles='stitch'/%3E%3CfeDiffuseLighting surfaceScale='1.6' lighting-color='%23fff'%3E%3CfeDistantLight azimuth='225' elevation='55'/%3E%3C/feDiffuseLighting%3E%3CfeColorMatrix values='0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -1 0 0 0 .95'/%3E%3C/filter%3E%3Crect width='220' height='220' filter='url(%23l)'/%3E%3C/svg%3E") 0 0 / 220px 220px,
    linear-gradient(135deg, #6a2219, #4a150f 50%, #2e0b07);
  background-blend-mode: normal, multiply, normal;
  box-shadow: 0 30px 60px rgba(0,0,0,.65), 0 6px 14px rgba(0,0,0,.45), inset 0 1px 0 rgba(255,220,190,.18), inset 0 -2px 4px rgba(0,0,0,.45), 0 0 0 1px #1a0604; }
.nbk-book::before { content: ""; position: absolute; inset: 5px; border-radius: 3px 9px 9px 3px; pointer-events: none;   /* stitching and gilt tooling */
  border: 1.2px dashed rgba(240,213,140,.45); box-shadow: inset 0 0 0 3px transparent, inset 0 0 0 4px rgba(214,168,90,.55); }
.nbk-book::after { content: ""; position: absolute; top: -6px; right: 30px; width: 14px; height: 46px; z-index: 3;
  background: linear-gradient(90deg, #6d141a, #b02a32 45%, #7d1a20); clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 84%, 0 100%); filter: drop-shadow(0 2px 2px rgba(0,0,0,.45)); }   /* the ribbon */
.nbk-cn { position: absolute; width: 26px; height: 26px; z-index: 2; pointer-events: none;   /* brass corners */
  background: linear-gradient(135deg, #f6dd92, #b8862f 45%, #6e4a14 75%, #d9b25e); clip-path: polygon(0 0, 100% 0, 0 100%); filter: drop-shadow(0 1px 1px rgba(0,0,0,.5)); }
.nbk-cn.tl { top: 0; left: 0; border-top-left-radius: 5px; } .nbk-cn.tr { top: 0; right: 0; transform: scaleX(-1); border-top-left-radius: 12px; }
.nbk-cn.bl { bottom: 0; left: 0; transform: scaleY(-1); border-top-left-radius: 5px; } .nbk-cn.br { bottom: 0; right: 0; transform: scale(-1); border-top-left-radius: 12px; }
.nbk-paper { position: relative; z-index: 1; min-height: calc(100dvh - 130px); border-radius: 2px 6px 6px 2px; color: #2b2116; padding: 28px 18px 44px 46px;
  background:
    linear-gradient(90deg, rgba(60,36,12,.28), rgba(60,36,12,.07) 3.5%, transparent 9%, transparent 96%, rgba(60,36,12,.1)),   /* the gutter and the fore-edge */
    linear-gradient(90deg, transparent 34px, rgba(184,134,47,.8) 34px 35px, transparent 35px 38px, rgba(184,134,47,.45) 38px 39px, transparent 39px),   /* gilt margin */
    repeating-linear-gradient(180deg, transparent 0 31px, rgba(110,80,40,.12) 31px 32px),
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='260' height='260'%3E%3Cfilter id='t'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' seed='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 .4  0 0 0 0 .27  0 0 0 0 .1  0 0 0 .55 -.18'/%3E%3C/filter%3E%3Crect width='260' height='260' filter='url(%23t)' opacity='.5'/%3E%3C/svg%3E") 0 0 / 260px 260px, url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1200' height='1800'%3E%3Cfilter id='c'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.012' numOctaves='4' seed='17'/%3E%3CfeColorMatrix values='0 0 0 0 .55  0 0 0 0 .38  0 0 0 0 .14  0 0 0 1 -.42'/%3E%3C/filter%3E%3Crect width='1200' height='1800' filter='url(%23c)' opacity='.4'/%3E%3C/svg%3E") 0 0 / 1200px 1800px,
    radial-gradient(140% 90% at 60% 35%, #f8efd8, #efe0bd 70%, #e3cfa2);
  box-shadow: 1px 0 0 #efe2c2, 2px 1px 0 #d6c294, 3px 1px 0 #f1e5c7, 4px 2px 0 #cbb588, 5px 2px 0 #ecdfbd, 6px 3px 0 #c2ab7c, 7px 4px 6px rgba(0,0,0,.45); }   /* a stack of pages */
.nbk-head { text-align: center; margin: 0 0 8px; }
.nbk h2 { margin: 0; font: 400 32px/1.1 var(--display, Bellefair, serif); letter-spacing: .24em; text-transform: uppercase;
  background: linear-gradient(180deg, #a5741c, #6b4510 45%, #b8862f 70%, #7a5214); -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent;
  filter: drop-shadow(0 1px 0 rgba(255,250,235,.8)); }
.nbk-orn { display: block; width: 150px; height: 14px; margin: 8px auto 6px; }
.nbk-lede { margin: 0; font: italic 15.5px/1.45 var(--body, Alegreya, serif); color: #6b583e; }
.nbk-tools { display: flex; gap: 10px; align-items: center; margin: 18px 0 6px; flex-wrap: wrap; }
.nbk-tools input { flex: 1 1 160px; min-width: 0; height: 42px; box-sizing: border-box; padding: 4px 14px; border-radius: 999px; border: 1px solid rgba(155,104,30,.55);
  background: rgba(255,255,255,.35); color: #2b2116; font: italic 17px var(--body, Alegreya, serif); }
.nbk-tools input::placeholder { color: #8f7a58; }
.nbk-btn { min-height: 42px; padding: 4px 18px; border-radius: 999px; border: 1px solid #b8862f; background: linear-gradient(#f7e6b0, #e3c06a); color: #3a2608; font: 500 15px var(--ui, system-ui); cursor: pointer; box-shadow: 0 1px 2px rgba(0,0,0,.2); }
.nbk-sum { margin: 4px 0 0; font: 400 13px/32px var(--ui, system-ui); letter-spacing: .16em; text-transform: uppercase; color: #8a7350; }
.nbk-col { margin: 30px 0 0; padding-bottom: 7px; font: 400 15px/1.25 var(--display, Bellefair, serif); letter-spacing: .26em; text-transform: uppercase; color: #8d2a1e;
  border-bottom: 1px solid rgba(184,134,47,.65); box-shadow: 0 3px 0 -2px rgba(184,134,47,.35); }
.nbk-col::before { content: "\\2766"; margin-right: .5em; letter-spacing: 0; color: #b8862f; }
.nbk-read { margin: 14px 0 0; font: 400 24px/32px var(--display, Bellefair, serif); color: #2b2116; }
.nbk-e { position: relative; margin: 4px 0 18px; padding-left: 0; }
.nbk-ref { display: flex; align-items: center; gap: 8px; min-height: 32px; }
.nbk-seal { flex: none; width: 26px; height: 26px; }
.nbk-ref b { flex: 1; min-width: 0; font: 600 12.5px/32px var(--ui, system-ui); letter-spacing: .16em; text-transform: uppercase; color: #8a7350; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.nbk-ref button { flex: none; width: 36px; height: 32px; border: 0; background: none; color: #8a7350; cursor: pointer; display: grid; place-items: center; border-radius: 8px; }
.nbk-ref button svg { width: 19px; height: 19px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.nbk-ref button.done { color: #2f6a3a; }
.nbk-v { margin: 0; font: 400 18px/32px var(--body, Alegreya, serif); color: #2b2116; }
.nbk-v mark { color: inherit; padding: 1px 3px; border-radius: 4px 2px 5px 3px; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
.nbk-n { display: block; width: 100%; box-sizing: border-box; border: 0; background: transparent; padding: 0; margin: 0; resize: none; overflow: hidden;
  font: italic 18.5px/32px var(--body, Alegreya, serif); color: #1f2a4d; min-height: 32px; }
.nbk-n::placeholder { color: #a8946e; font-style: italic; }
.nbk-n:focus { outline: none; background: rgba(255,248,220,.6); }
.nbk-saved { position: absolute; right: 0; bottom: -20px; font: italic 14px var(--body, Alegreya, serif); color: #2f6a3a; }
.nbk-empty { margin: 18px 0 0; font: italic 18px/32px var(--body, Alegreya, serif); color: #6b583e; text-align: center; }
.nbk-foot { margin: 34px 0 0; font: italic 13.5px/1.5 var(--body, Alegreya, serif); color: #8a7350; text-align: center; }
.nbk button:focus-visible, .nbk input:focus-visible { outline: 2px solid #8d2a1e; outline-offset: 2px; }
@media (prefers-color-scheme: dark) { .nbk-paper { filter: brightness(.9) sepia(.08); } }`;
  document.head.appendChild(nbcss);
  const nb = document.createElement('section');
  nb.className = 'nbk'; nb.id = 'nb'; nb.hidden = true; nb.setAttribute('role', 'dialog'); nb.setAttribute('aria-modal', 'true'); nb.setAttribute('aria-labelledby', 'nb-h');
  const ORN = '<svg class="nbk-orn" viewBox="0 0 180 14" aria-hidden="true"><g fill="none" stroke="#b8862f" stroke-width="1"><path d="M4 7H72M108 7H176"/><path d="M14 10H68M112 10H166" opacity=".5"/></g><g fill="#b8862f"><path d="M90 1l6 6-6 6-6-6z"/><circle cx="78" cy="7" r="1.8"/><circle cx="102" cy="7" r="1.8"/></g></svg>';
  const INK = `<svg class="nbk-ink" viewBox="0 0 128 70" aria-hidden="true"><defs>
    <radialGradient id="nbkGl" cx=".32" cy=".28" r=".85"><stop offset="0" stop-color="#8fa0b4"/><stop offset=".25" stop-color="#3a4756"/><stop offset=".7" stop-color="#121820"/><stop offset="1" stop-color="#05070a"/></radialGradient>
    <linearGradient id="nbkBr" x1="0" x2="1"><stop offset="0" stop-color="#7a5214"/><stop offset=".35" stop-color="#f6dd92"/><stop offset=".6" stop-color="#b8862f"/><stop offset="1" stop-color="#5e3f10"/></linearGradient>
    <linearGradient id="nbkQ" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#d9c9a6"/><stop offset=".5" stop-color="#fbf6ea"/><stop offset="1" stop-color="#e9dcc0"/></linearGradient></defs>
    <ellipse cx="92" cy="64" rx="27" ry="5" fill="rgba(0,0,0,.5)"/>
    <path d="M70 62c-3-10-1-22 8-26h28c9 4 11 16 8 26z" fill="url(#nbkGl)"/>
    <path d="M76 42c4-3 10-3 13 0" stroke="rgba(255,255,255,.35)" stroke-width="2" fill="none" stroke-linecap="round"/>
    <rect x="81" y="28" width="22" height="9" rx="2" fill="url(#nbkBr)"/><rect x="83" y="25" width="18" height="4" rx="1.5" fill="url(#nbkBr)"/>
    <path d="M90 27 C 70 22 40 14 6 2 C 30 16 58 26 88 30 Z" fill="url(#nbkQ)"/>
    <path d="M88 29 C 62 22 34 12 8 3" stroke="#9b8660" stroke-width=".9" fill="none"/>
    <path d="M30 10 l-4 5 M42 14 l-4 6 M54 18 l-3 6 M66 22 l-3 5" stroke="#cdbb95" stroke-width=".7"/></svg>`;
  nb.innerHTML = `${INK}<button class="nbk-x" id="nb-close" type="button">Close</button>
    <div class="nbk-book"><span class="nbk-cn tl"></span><span class="nbk-cn tr"></span><span class="nbk-cn bl"></span><span class="nbk-cn br"></span><div class="nbk-paper">
    <div class="nbk-head"><h2 id="nb-h">Notebook</h2>${ORN}<p class="nbk-lede">Your highlights and notes. Tap a verse in any book to add one.</p></div>
    <div class="nbk-tools"><input type="search" id="nb-find" placeholder="Search your notes" aria-label="Search your notes"><button class="nbk-btn" id="nb-share" type="button">Share</button></div>
    <p class="nbk-sum" id="nb-sum"></p>
    <div id="nb-list"></div>
    <p class="nbk-foot">Kept on this phone. On an iPhone, the home-screen Psalter and your web browser each keep their own notebook.</p>
  </div></div>`;
  document.body.appendChild(nb);
  const nbOpen = () => { nb.hidden = false; document.documentElement.classList.add('cm-open'); renderNotebook(); $('nb-close').focus(); };
  const nbClose = () => { nb.hidden = true; document.documentElement.classList.remove('cm-open'); };
  nbBtn.addEventListener('click', nbOpen);
  $('nb-close').addEventListener('click', nbClose);
  nb.addEventListener('keydown', e => { if (e.key === 'Escape') nbClose(); });
  $('nb-find').addEventListener('input', () => renderNotebook());
  const COLS_ORDER = ['psalter', 'revelation', 'judges', 'mighty', 'prayers', 'matthew', 'proverbs', 'prophets'];
  function notebookEntries() {
    const M = getMarks(), q = ($('nb-find').value || '').trim().toLowerCase();
    return Object.entries(M).filter(([, m]) => !q || [m.t, m.v, m.x, m.n].join(' ').toLowerCase().includes(q))
      .sort((a, b) => (COLS_ORDER.indexOf(a[1].k) - COLS_ORDER.indexOf(b[1].k)) || String(a[1].u).localeCompare(String(b[1].u), undefined, { numeric: true }) || (a[1].a || 0) - (b[1].a || 0));
  }
  let sealN = 0;
  function seal(col) {          // a wax seal pressed with the lyre, in the highlight's colour (deep red when there's none)
    const c = col || '#8d2a1e', id = 'nbs' + (++sealN);
    return `<svg class="nbk-seal" viewBox="0 0 26 26" aria-hidden="true"><defs><radialGradient id="${id}" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#fff" stop-opacity=".45"/><stop offset=".35" stop-color="${c}"/><stop offset="1" stop-color="#000" stop-opacity=".55"/></radialGradient></defs>
      <path d="M13 1.5c2.2 0 2.6 1.6 4.4 2.1 1.9.5 3.4-.5 4.5 1 1.1 1.4-.2 2.7.4 4.6.6 1.8 2.2 2.2 2.2 3.9 0 2-1.8 2.3-2.3 4.2-.5 1.9.6 3.3-.8 4.6-1.4 1.2-2.8.1-4.6.7-1.7.6-2 2.3-3.8 2.3s-2.2-1.7-3.9-2.3c-1.9-.6-3.2.6-4.6-.7-1.4-1.3-.3-2.7-.8-4.6C3.2 15.4 1.5 15.1 1.5 13s1.7-2.3 2.2-4.1c.6-1.9-.7-3.2.4-4.6 1.2-1.5 2.7-.5 4.6-1C10.5 3 10.8 1.5 13 1.5z" fill="${c}"/>
      <circle cx="13" cy="13" r="8.2" fill="url(#${id})"/><circle cx="13" cy="13" r="8.2" fill="none" stroke="rgba(0,0,0,.25)" stroke-width=".8"/>
      <path d="M9.6 8.5c-.8 2 0 4 .8 5.2M16.4 8.5c.8 2 0 4-.8 5.2M9.8 9.4h6.4M11.3 9.4v4.4M13 9.4v4.4M14.7 9.4v4.4M10 13.8h6c0 1.6-1.3 2.6-3 2.6s-3-1-3-2.6z" fill="none" stroke="rgba(255,255,255,.55)" stroke-width=".9" stroke-linecap="round"/></svg>`;
  }
  function renderNotebook() {
    const box = $('nb-list'); box.innerHTML = '';
    const all = Object.keys(getMarks()).length, list = notebookEntries();
    $('nb-sum').textContent = all ? (list.length === all ? all + (all === 1 ? ' entry' : ' entries') : list.length + ' of ' + all + ' found') : '';
    $('nb-share').hidden = !all;
    if (!all) { const p = document.createElement('p'); p.className = 'nbk-empty'; p.textContent = 'Nothing written yet. Open a reading full screen and tap a verse to begin.'; box.appendChild(p); return; }
    let lastCol = null, lastRead = null;
    for (const [key, m] of list) {
      if (m.k !== lastCol) { const h = document.createElement('h3'); h.className = 'nbk-col'; h.textContent = (COLS.find(c => c[0] === m.k) || [, NAMES[m.k] || ''])[1]; box.appendChild(h); lastCol = m.k; lastRead = null; }
      if (m.u !== lastRead) { const h = document.createElement('p'); h.className = 'nbk-read'; h.textContent = m.t; box.appendChild(h); lastRead = m.u; }
      const col = (COLORS.find(c => c[0] === m.c) || [])[2];
      const e = document.createElement('article'); e.className = 'nbk-e';
      e.innerHTML = `<div class="nbk-ref">${seal(col)}<b></b>
          <button data-a="add" type="button" aria-label="Add these verses to my list"><svg viewBox="0 0 24 24" aria-hidden="true">${I.plus}</svg></button>
          <button data-a="x" type="button" aria-label="Tear out this page: remove highlight and note"><svg viewBox="0 0 24 24" aria-hidden="true">${I.x}</svg></button></div>
        <p class="nbk-v"><mark></mark></p><textarea class="nbk-n" rows="1" placeholder="write a note…" aria-label="Note"></textarea><span class="nbk-saved" aria-live="polite"></span>`;
      e.querySelector('b').textContent = m.v;
      const mk2 = e.querySelector('mark'); mk2.textContent = m.x || ''; mk2.style.background = col ? col + '70' : 'transparent';
      const ta = e.querySelector('.nbk-n'); ta.value = m.n || '';
      const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.max(32, Math.ceil((ta.scrollHeight) / 32) * 32) + 'px'; }; requestAnimationFrame(grow);
      let tmr = 0;
      ta.addEventListener('input', () => { grow(); clearTimeout(tmr); tmr = setTimeout(() => { const N = getMarks(); if (!N[key]) return; N[key].n = ta.value.trim(); N[key].at = new Date().toISOString(); quietSave = true; putMarks(N); quietSave = false;
        const sv = e.querySelector('.nbk-saved'); sv.textContent = 'saved'; setTimeout(() => { sv.textContent = ''; }, 1500); }, 600); });
      const add = e.querySelector('[data-a="add"]');
      add.addEventListener('click', () => { PsalterQueue.addPart({ u: m.u, t: m.t, k: m.k, d: 0, va: m.a || 0.001, vb: m.b, vl: m.v, fi: m.fi, ti: m.ti != null ? m.ti : m.fi });
        add.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${I.tick}</svg>`; add.classList.add('done'); toast('Added to your list: ' + m.t + ', ' + m.v.toLowerCase());
        setTimeout(() => { add.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${I.plus}</svg>`; add.classList.remove('done'); }, 2200); });
      e.querySelector('[data-a="x"]').addEventListener('click', () => { if (!confirm('Remove this highlight and note?')) return; const N = getMarks(); delete N[key]; putMarks(N); renderNotebook(); });
      box.appendChild(e);
    }
  }
  function notesText() {
    return notebookEntries().map(([, m]) => `${m.t}, ${m.v}\n${m.x || ''}${m.n ? '\nNote: ' + m.n : ''}`).join('\n\n');
  }
  $('nb-share').addEventListener('click', async () => {
    const text = 'My notes from the Psalter\n\n' + notesText();
    try { if (navigator.share) { await navigator.share({ title: 'My notes from the Psalter', text }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(text); toast('Copied. Paste them into a message or a note.'); } catch (e) { toast('Sharing isn’t available here.'); }
  });
  let quietSave = false;
  addEventListener('psalter-marks', () => { if (!nb.hidden && !quietSave) renderNotebook(); });
  function paintSheetState() {
    const n = S.items.length, total = S.items.reduce((a, x) => a + (x.d || 0), 0);
    $('q-sum').textContent = n ? n + (n === 1 ? ' reading · ' : ' readings · ') + long(total) : '';
    $('q-items').querySelectorAll('.q-item').forEach((li, k) => {
      const it = S.items[k]; if (!it) return;
      const here = k === S.i && (engaged || S.t > 0), m = li.querySelector('.q-m');
      m.innerHTML = '';
      if (here) { const b = document.createElement('b'); b.textContent = (engaged && !qa.paused ? 'Playing' : 'Up to ' + fmt(S.t)) + ' · '; m.appendChild(b); }
      m.appendChild(document.createTextNode((it.vl ? it.vl + ' \u00b7 ' : '') + (NAMES[it.k] || '') + ' · ' + fmt(it.vl ? (it.vb || it.d) - (it.va || 0) : it.d) + (saved.has(it.u) ? ' · saved on phone' : '')));
      li.classList.toggle('cur', here);
    });
    if (document.activeElement !== lrCounter.querySelector('input')) lrCounter.redraw();
    $('q-lr').hidden = !n;
    $('q-play').disabled = !n;
    $('q-play').textContent = engaged && !qa.paused ? 'Pause' : (S.t > 0 || S.i > 0 ? 'Carry on with my list' : 'Play my list');
    $('q-clear').disabled = !n;
    const unsaved = S.items.filter(x => !saved.has(x.u)).length;
    $('q-save').hidden = !canSave() || !n || !unsaved || saving;
    $('q-save').textContent = unsaved === n ? 'Save it on this phone' : 'Save the rest on this phone';
    $('q-savehelp').hidden = $('q-save').hidden;
  }
  let saving = false;
  async function saveList() {
    if (saving) return; saving = true; paintSheetState();
    const todo = S.items.filter(x => !saved.has(x.u)); let done = 0, failed = 0;
    $('q-prog').hidden = false; $('q-bar').value = 0; status('');
    try {
      const c = await caches.open('psalter-audio');
      for (const it of todo) {
        $('q-ptext').textContent = (done + 1) + ' of ' + todo.length + ': ' + it.t;
        try { const r = await fetch(it.u, { cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status); await c.put(it.u, r); saved.add(it.u); }
        catch (e) { failed++; }
        done++; $('q-bar').value = done / todo.length; paintSheetState();
      }
    } catch (e) { failed = todo.length; }
    saving = false; $('q-prog').hidden = true;
    status(failed ? failed + ' couldn’t be saved. Check the connection and press Save again.' : 'Saved. Your list will play even with no signal.');
    paintSheetState();
  }

  // every collection's readings, read from the tab pages themselves
  let catalog = null, catalogLoading = false;
  const unq = s => s.replace(/\\(.)/g, '$1');
  function parseTracks(html, base) {
    const a = html.indexOf('const TRACKS = ['); if (a < 0) return [];
    const b = html.indexOf('\n];', a), body = html.slice(a, b < 0 ? undefined : b), out = [];
    for (const m of body.matchAll(/\{[^\n]*?file:\s*"([^"]+)"[^\n]*\}/g)) {
      const line = m[0], t = /title:\s*"((?:[^"\\]|\\.)*)"/.exec(line), d = /dur:\s*(\d+)/.exec(line), g = /group:\s*"((?:[^"\\]|\\.)*)"/.exec(line);
      out.push({ t: t ? unq(t[1]) : m[1], u: new URL(m[1], base).href, d: d ? +d[1] : 0, g: g ? unq(g[1]) : '' });
    }
    return out;
  }
  async function loadCatalog() {
    if (catalog || catalogLoading) return; catalogLoading = true;
    $('q-cols').innerHTML = '<p class="cm-help">Loading the collections…</p>';
    const out = [];
    for (const [k, name, page] of COLS) {
      const base = new URL(page, location.href); let tracks = [];
      if (k === 'psalter') { try { const T = (0, eval)('TRACKS'); tracks = T.map(t => ({ t: t.title, u: new URL(t.file, location.href).href, d: t.dur || 0, g: '' })); } catch (e) {} }
      if (!tracks.length) { try { const r = await fetch(base.href); if (r.ok) tracks = parseTracks(await r.text(), base); } catch (e) {} }
      out.push({ k, name, tracks });
    }
    catalog = out; catalogLoading = false; renderCols();
  }
  function renderCols() {
    if (!catalog) return;
    const box = $('q-cols'), open = new Set([...box.querySelectorAll('details[open]')].map(d => d.dataset.k));
    box.innerHTML = '';
    for (const c of catalog) {
      if (!c.tracks.length) continue;
      const d = document.createElement('details'); d.className = 'q-col'; d.dataset.k = c.k; if (open.has(c.k)) d.open = true;
      const inList = c.tracks.filter(t => PsalterQueue.has(t.u)).length;
      d.innerHTML = `<summary></summary><ul class="q-tracks"></ul>`;
      d.querySelector('summary').innerHTML = `${esc(c.name)}<span>${inList ? inList + ' in your list · ' : ''}${c.tracks.length}</span>`;
      const ul = d.querySelector('ul');
      for (const t of c.tracks) {
        const li = document.createElement('li'), b = document.createElement('button'), on = PsalterQueue.has(t.u);
        b.type = 'button'; b.className = 'q-tr' + (on ? ' on' : '');
        b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${on ? I.tick : I.plus}</svg><span class="q-t"></span><span class="q-d">${fmt(t.d)}</span>`;
        b.querySelector('.q-t').textContent = (t.g ? t.g + ' · ' : '') + t.t;
        b.setAttribute('aria-pressed', String(on));
        b.addEventListener('click', () => PsalterQueue.toggle({ u: t.u, t: t.t, k: c.k, d: t.d }));
        li.appendChild(b); ul.appendChild(li);
      }
      box.appendChild(d);
    }
  }
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  paint();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(startButtons, 0)); else setTimeout(startButtons, 0);
  // tabs that load later get their + buttons from their own copy of this file; tell them the list once they're up
  for (const f of frames()) f.addEventListener('load', () => setTimeout(tellAll, 200));
})();
