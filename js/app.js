/* Thai DLT driving-test practice — Burmese UI, static, localStorage */
(() => {
  "use strict";

  const LETTERS = ["ก", "ข", "ค", "ง"];
  const STORE = {
    settings: "edriver.settings",
    history: "edriver.history",
    wrong: "edriver.wrong",
    session: "edriver.session",
  };
  const EXAM_N = 50;
  const EXAM_MIN = 60;
  const PASS = 45;

  const $ = (sel, el = document) => el.querySelector(sel);
  const app = $("#app");

  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }
  const IMG_FALLBACK = "https://cdn.jsdelivr.net/gh/Rawgeek/thai-driving-test@master/web/images/sd/";
  function imgSrc(name) {
    if (!name) return "";
    return "images/" + encodeURIComponent(name);
  }
  function imgTag(name, cls, alt) {
    if (!name) return "";
    const remote = IMG_FALLBACK + encodeURIComponent(name);
    return `<img class="${cls || ""}" src="${esc(imgSrc(name))}" alt="${esc(alt || "")}" data-fallback="${esc(remote)}" onerror="if(!this.dataset.retried){this.dataset.retried='1';this.src=this.dataset.fallback;}">`;
  }
  function loadJSON(key, fallback) {
    try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; }
    catch { return fallback; }
  }
  function saveJSON(key, val) { localStorage.setItem(key, JSON.stringify(val)); }
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  function pad(n) { return String(n).padStart(2, "0"); }
  function fmtClock(sec) {
    sec = Math.max(0, Math.floor(sec));
    return pad(Math.floor(sec / 60)) + ":" + pad(sec % 60);
  }
  function fmtDate(ts) {
    try {
      return new Intl.DateTimeFormat("my-MM", {
        timeZone: "Asia/Bangkok",
        year: "numeric", month: "short", day: "numeric",
        hour: "2-digit", minute: "2-digit"
      }).format(new Date(ts));
    } catch {
      return new Date(ts).toLocaleString();
    }
  }

  let DATA = null;
  let byId = new Map();
  let topics = [];
  let settings = Object.assign({ theme: "light", showThai: true, showMy: true }, loadJSON(STORE.settings, {}));
  let history = loadJSON(STORE.history, []);
  let wrongIds = new Set(loadJSON(STORE.wrong, []));

  const state = {
    view: "home", // home | quiz | results
    mode: "exam", // exam | practice | review | history
    topic: null,
    queue: [],
    index: 0,
    answers: {}, // id -> choice index
    startedAt: 0,
    endsAt: 0,
    navOpen: false,
    confirm: null, // {title, body, ok, cancel, onOk}
    lastResult: null,
  };
  let timerId = null;
  let swipeStart = null;

  function persistSettings() { saveJSON(STORE.settings, settings); }
  function persistWrong() { saveJSON(STORE.wrong, [...wrongIds]); }
  function applyTheme() {
    document.documentElement.dataset.theme = settings.theme === "dark" ? "dark" : "light";
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = settings.theme === "dark" ? "#0f1612" : "#14301e";
  }
  function topicMeta(id) {
    return topics.find((t) => t.id === id) || { id, my: id, th: id };
  }
  function countByTopic() {
    const c = {};
    for (const q of DATA.questions) c[q.tag] = (c[q.tag] || 0) + 1;
    return c;
  }

  /* ---- exam sampling: 50 across topics, at least 1 each when possible ---- */
  function sampleExam(all) {
    const groups = {};
    for (const q of all) (groups[q.tag] ||= []).push(q);
    const tags = topics.map((t) => t.id).filter((id) => groups[id] && groups[id].length);
    const picked = [];
    const used = new Set();
    // one from each topic first
    for (const tag of tags) {
      const q = shuffle(groups[tag])[0];
      picked.push(q); used.add(q.id);
    }
    const remainSlots = EXAM_N - picked.length;
    const remainPool = shuffle(all.filter((q) => !used.has(q.id)));
    // proportional fill
    const leftoverCounts = tags.map((tag) => ({
      tag,
      n: groups[tag].length - 1,
      share: groups[tag].length / all.length
    }));
    const extra = {};
    let assigned = 0;
    leftoverCounts.forEach((x) => {
      extra[x.tag] = Math.min(x.n, Math.floor(remainSlots * x.share));
      assigned += extra[x.tag];
    });
    let left = remainSlots - assigned;
    const order = shuffle(leftoverCounts.filter((x) => (groups[x.tag].length - 1) > extra[x.tag]));
    for (const x of order) {
      if (left <= 0) break;
      if ((groups[x.tag].length - 1) > extra[x.tag]) { extra[x.tag]++; left--; }
    }
    for (const tag of tags) {
      const more = groups[tag].filter((q) => !used.has(q.id));
      for (const q of shuffle(more).slice(0, extra[tag] || 0)) {
        picked.push(q); used.add(q.id);
      }
    }
    // pad if short
    for (const q of remainPool) {
      if (picked.length >= EXAM_N) break;
      if (!used.has(q.id)) { picked.push(q); used.add(q.id); }
    }
    return shuffle(picked).slice(0, EXAM_N);
  }

  function saveSession() {
    if (state.view !== "quiz" || state.mode !== "exam") {
      localStorage.removeItem(STORE.session);
      return;
    }
    saveJSON(STORE.session, {
      ids: state.queue.map((q) => q.id),
      index: state.index,
      answers: state.answers,
      startedAt: state.startedAt,
      endsAt: state.endsAt,
    });
  }
  function clearSession() { localStorage.removeItem(STORE.session); }

  function startQuiz({ mode, topic, queue, resume }) {
    state.view = "quiz";
    state.mode = mode;
    state.topic = topic || null;
    state.queue = queue;
    state.index = resume ? resume.index : 0;
    state.answers = resume ? Object.assign({}, resume.answers) : {};
    state.startedAt = resume ? resume.startedAt : Date.now();
    state.endsAt = resume ? resume.endsAt : (mode === "exam" ? Date.now() + EXAM_MIN * 60 * 1000 : 0);
    state.navOpen = false;
    state.confirm = null;
    if (mode === "exam") saveSession();
    else clearSession();
    render();
    startTimer();
    window.scrollTo(0, 0);
  }

  function startTimer() {
    stopTimer();
    if (state.mode !== "exam" || state.view !== "quiz") return;
    const tick = () => {
      if (state.view !== "quiz" || state.mode !== "exam") { stopTimer(); return; }
      const left = state.endsAt - Date.now();
      const el = $(".timer");
      if (el) {
        el.textContent = fmtClock(left / 1000);
        el.classList.toggle("warn", left < 5 * 60 * 1000);
        el.setAttribute("aria-label", "ကျန်ရှိချိန် " + el.textContent);
      }
      if (left <= 0) {
        stopTimer();
        finishQuiz(true);
      }
    };
    tick();
    timerId = setInterval(tick, 250);
  }
  function stopTimer() { if (timerId) { clearInterval(timerId); timerId = null; } }

  function finishQuiz(auto) {
    stopTimer();
    const items = state.queue.map((q) => {
      const chosen = Object.prototype.hasOwnProperty.call(state.answers, q.id) ? state.answers[q.id] : null;
      const correct = chosen === q.ans;
      if (chosen != null && chosen !== q.ans) wrongIds.add(q.id);
      if (correct) wrongIds.delete(q.id);
      return { id: q.id, chosen, correct };
    });
    persistWrong();
    const answered = items.filter((x) => x.chosen != null).length;
    const score = items.filter((x) => x.correct).length;
    const total = state.queue.length;
    const isExam = state.mode === "exam";
    const passed = isExam && total === EXAM_N ? score >= PASS : null;
    const breakdown = {};
    for (const q of state.queue) {
      const b = breakdown[q.tag] || (breakdown[q.tag] = { correct: 0, total: 0 });
      b.total++;
      if (state.answers[q.id] === q.ans) b.correct++;
    }
    const result = {
      id: "r" + Date.now(),
      ts: Date.now(),
      mode: state.mode,
      topic: state.topic,
      score, total, answered, passed, auto: !!auto,
      seconds: Math.round((Date.now() - state.startedAt) / 1000),
      items, breakdown,
    };
    history.unshift(result);
    history = history.slice(0, 30);
    saveJSON(STORE.history, history);
    state.lastResult = result;
    state.view = "results";
    clearSession();
    render();
    window.scrollTo(0, 0);
  }

  function openHistory(id) {
    const r = history.find((h) => h.id === id);
    if (!r) return;
    state.lastResult = r;
    state.mode = "history";
    state.view = "results";
    state.queue = r.items.map((it) => byId.get(it.id)).filter(Boolean);
    state.answers = {};
    r.items.forEach((it) => { if (it.chosen != null) state.answers[it.id] = it.chosen; });
    render();
    window.scrollTo(0, 0);
  }

  /* ---- render ---- */
  function iconSun() {
    return settings.theme === "dark"
      ? '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>'
      : '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 14.3A9 9 0 1 1 9.7 3 7 7 0 0 0 21 14.3z"/></svg>';
  }
  function iconClose() {
    return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg>';
  }
  function iconGrid() {
    return '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>';
  }

  function renderHome() {
    const counts = countByTopic();
    const session = loadJSON(STORE.session, null);
    const canResume = session && session.ids && session.ids.length && session.endsAt > Date.now();
    const expired = session && session.ids && session.endsAt <= Date.now();
    const topicCards = topics.map((t) => {
      const n = counts[t.id] || 0;
      return `<button class="topic-card" data-act="practice" data-topic="${esc(t.id)}" type="button">
        <div>
          <div class="name my">${esc(t.my)}</div>
          <p class="th-name th">${esc(t.th)}</p>
        </div>
        <span class="count">${n}</span>
      </button>`;
    }).join("");
    const hist = history.slice(0, 8).map((h) => {
      const label = h.mode === "exam" ? "စာမေးပွဲ" : (h.topic ? topicMeta(h.topic).my : "လေ့ကျင့်");
      const pf = h.passed === true ? "pass" : (h.passed === false ? "fail" : "");
      return `<button class="hist-card ${pf}" data-act="open-history" data-id="${esc(h.id)}" type="button">
        <div class="hist-score">${h.score}/${h.total}</div>
        <div class="hist-meta">
          <div class="line1 my">${esc(label)} · ${h.passed === true ? "အောင်သည်" : h.passed === false ? "မအောင်ပါ" : "ပြီးဆုံး"}</div>
          <div class="line2">${esc(fmtDate(h.ts))}</div>
        </div>
      </button>`;
    }).join("");

    return `<div class="page page-home">
      <header class="topbar">
        <div class="brand">
          <div class="logo th" aria-hidden="true">ข</div>
          <div>
            <h1 class="my">ထိုင်းယာဉ်မောင်း လေ့ကျင့်ခန်း</h1>
            <p class="sub th">กรมการขนส่งทางบก · DLT</p>
          </div>
        </div>
        <button class="icon-btn" data-act="theme" type="button" aria-label="အလင်း/အမှောင် ပြောင်းရန်">${iconSun()}</button>
      </header>

      <section class="hero">
        <p class="kicker th">E-Testing လေ့ကျင့်ရန်</p>
        <h2 class="my">ရေးဖြေစာမေးပွဲ ပုံစံအတိုင်း လေ့ကျင့်ပါ</h2>
        <p class="my">မေးခွန်း ၅၀ ခု၊ အချိန် ၆၀ မိနစ်၊ အောင်ချက် ၄၅/၅၀။ ဆိုင်းဘုတ်ပုံ၊ ထိုင်းမူရင်းနှင့် မြန်မာဘာသာပြန် အပြည့်အစုံ။</p>
        <div class="stats">
          <div class="stat"><b>၃၂၇</b><span class="my">မေးခွန်း</span></div>
          <div class="stat"><b>၅၀</b><span class="my">စာမေးပွဲ</span></div>
          <div class="stat"><b>၄၅</b><span class="my">အောင်ချက်</span></div>
        </div>
        <button class="btn btn-primary my" data-act="start-exam" type="button">စာမေးပွဲ စတင်ရန်</button>
      </section>

      ${canResume ? `<div class="banner-resume my">
        <div>မပြီးသေးသော စာမေးပွဲ ရှိနေသည်။ ကျန်ရှိချိန် ${esc(fmtClock((session.endsAt - Date.now()) / 1000))}။</div>
        <div class="btn-row">
          <button class="btn btn-primary" data-act="resume-exam" type="button">ဆက်ဖြေရန်</button>
          <button class="btn btn-ghost" data-act="discard-exam" type="button">ဖျက်ရန်</button>
        </div>
      </div>` : ""}
      ${expired && !canResume ? `<div class="banner-resume my">
        <div>ယခင်စာမေးပွဲ အချိန်ကုန်သွားပါပြီ။ ရလဒ်ကို သိမ်းနိုင်သည်။</div>
        <div class="btn-row">
          <button class="btn btn-primary" data-act="resume-exam" type="button">ရလဒ်ကြည့်ရန်</button>
          <button class="btn btn-ghost" data-act="discard-exam" type="button">ဖျက်ရန်</button>
        </div>
      </div>` : ""}

      <div class="section-title"><h3 class="my">အကြောင်းအရာအလိုက် လေ့ကျင့်ရန်</h3></div>
      <div class="topic-grid">${topicCards}</div>

      <div class="section-title">
        <h3 class="my">မှားသော မေးခွန်းများ</h3>
        <span class="muted">${wrongIds.size}</span>
      </div>
      ${wrongIds.size ? `<button class="btn btn-ghost my" data-act="review-wrong" type="button" style="margin-bottom:18px">မှားခဲ့သော ${wrongIds.size} ခုကို ပြန်လေ့လာရန်</button>` : `<p class="empty my">မှားသော မေးခွန်း မရှိသေးပါ။</p>`}

      <div class="section-title"><h3 class="my">ယခင်ရမှတ်များ</h3></div>
      <div class="history-list">${hist || `<p class="empty my">ရမှတ် မရှိသေးပါ။ စာမေးပွဲ သို့မဟုတ် လေ့ကျင့်ခန်း စတင်ပါ။</p>`}</div>

      <p class="foot-note my">အများပြည်သူ လေ့ကျင့်ရန် မေးခွန်းဘဏ် (safedrivedlt.com / DLT)။ တရားဝင်စာမေးပွဲစာရွက်နှင့် တူမည်ဟု အာမမခံပါ။ ဥပဒေများ ပြောင်းနိုင်သည်။</p>
    </div>`;
  }

  function choiceClass(q, i, reveal) {
    const chosen = state.answers[q.id];
    const has = chosen != null;
    if (!reveal) return has && chosen === i ? "choice selected" : "choice";
    if (i === q.ans) return "choice correct";
    if (has && chosen === i && chosen !== q.ans) return "choice wrong";
    return "choice";
  }

  function renderChoices(q, reveal) {
    return q.options.map((o, i) => {
      const mark = reveal && i === q.ans ? '<span class="mark my">✓ မှန်ကန်သောအဖြေ</span>'
        : (reveal && state.answers[q.id] === i && i !== q.ans ? '<span class="mark my">✗ မှားသည်</span>' : "");
      const pic = o.pic ? imgTag(o.pic, "opt-pic", "") : "";
      const my = settings.showMy ? `<p class="my">${esc(o.my || "")}${mark}</p>` : (mark ? `<p>${mark}</p>` : "");
      const th = settings.showThai && o.th ? `<p class="th">${esc(o.th)}</p>` : "";
      return `<button class="${choiceClass(q, i, reveal)}" data-act="choose" data-i="${i}" type="button" ${reveal ? "disabled" : ""}>
        <span class="let th">${LETTERS[i]}</span>
        <span>${th}${my}${pic || (o.th ? "" : `<p class="my">ပုံ ${LETTERS[i]}</p>`)}</span>
      </button>`;
    }).join("");
  }

  function renderNavGrid(reveal) {
    return state.queue.map((q, i) => {
      const chosen = state.answers[q.id];
      let cls = "nav-cell";
      if (i === state.index) cls += " current";
      if (reveal && chosen != null) cls += chosen === q.ans ? " ok" : " bad";
      else if (chosen != null) cls += " answered";
      return `<button class="${cls}" data-act="goto" data-i="${i}" type="button" aria-label="မေးခွန်း ${i + 1}">${i + 1}</button>`;
    }).join("");
  }

  function renderQuiz() {
    const q = state.queue[state.index];
    if (!q) return `<div class="page"><p class="my">မေးခွန်း မရှိပါ။</p></div>`;
    const n = state.queue.length;
    const i = state.index;
    const reveal = state.mode !== "exam";
    const shown = reveal && (state.answers[q.id] != null || state.mode === "review" || state.mode === "history");
    const title = state.mode === "exam" ? "စာမေးပွဲ" : (state.topic ? topicMeta(state.topic).my : "လေ့ကျင့်ခန်း");
    const leftSec = state.mode === "exam" ? (state.endsAt - Date.now()) / 1000 : 0;
    const pct = Math.round(((i + (state.answers[q.id] != null ? 1 : 0)) / n) * 100);
    const answeredN = state.queue.filter((x) => state.answers[x.id] != null).length;

    const pic = q.pic ? `<div class="q-pic">${imgTag(q.pic, "", "ဆိုင်းဘုတ် သို့မဟုတ် ပုံဥပမာ")}</div>` : "";
    const expl = shown ? `<div class="expl my"><strong>ရှင်းလင်းချက်။</strong> ${esc(q.expl)}</div>` : "";
    const wide = window.matchMedia("(min-width: 1100px)").matches;
    const side = `<aside class="side-nav" aria-label="မေးခွန်းဇယား">
      <h3 class="my">မေးခွန်းများ (${answeredN}/${n})</h3>
      <div class="nav-grid">${renderNavGrid(reveal)}</div>
    </aside>`;

    const isLast = i === n - 1;
    const nextLabel = isLast ? (state.mode === "exam" ? "အဆုံးသတ်ရန်" : "ရလဒ်ကြည့်ရန်") : "ရှေ့သို့";

    return `<div class="quiz ${wide ? "quiz-desktop" : ""}">
      ${side}
      <header class="quiz-head">
        <div class="quiz-head-row">
          <button class="icon-btn" data-act="leave" type="button" aria-label="ပိတ်ရန်">${iconClose()}</button>
          <h2 class="my">${esc(title)}</h2>
          ${state.mode === "exam" ? `<div class="timer${leftSec < 300 ? " warn" : ""}" id="timer">${esc(fmtClock(leftSec))}</div>` : ""}
        </div>
        <div class="progress" aria-hidden="true"><span style="width:${Math.max(4, Math.round(((i + 1) / n) * 100))}%"></span></div>
        <div class="lang-toggles">
          <button class="chip ${settings.showMy ? "on" : ""} my" data-act="toggle-my" type="button">မြန်မာ</button>
          <button class="chip ${settings.showThai ? "on" : ""} th" data-act="toggle-th" type="button">ไทย</button>
        </div>
      </header>
      <main class="quiz-body" id="quiz-swipe">
        <p class="q-num">မေးခွန်း ${i + 1} / ${n} · ဖြေပြီး ${answeredN}</p>
        <div class="q-text">
          ${settings.showMy ? `<p class="my">${esc(q.my)}</p>` : ""}
          ${settings.showThai ? `<p class="th">${esc(q.th)}</p>` : ""}
        </div>
        ${pic}
        <div class="choices">${renderChoices(q, shown)}</div>
        ${expl}
      </main>
      <footer class="quiz-foot">
        <button class="nav-btn" data-act="prev" type="button" ${i === 0 ? "disabled" : ""} aria-label="ယခင်">‹</button>
        <button class="btn btn-ghost my" data-act="open-nav" type="button" style="flex:1">${iconGrid()} ဇယား</button>
        <button class="btn btn-primary my" data-act="next" type="button" style="flex:1.3">${esc(nextLabel)} ›</button>
      </footer>
      ${state.navOpen ? `<div class="sheet-backdrop" data-act="close-nav">
        <div class="sheet" role="dialog" aria-label="မေးခွန်းဇယား" data-act="noop">
          <h3 class="my">မေးခွန်းများ (${answeredN}/${n})</h3>
          <div class="nav-grid">${renderNavGrid(reveal)}</div>
        </div>
      </div>` : ""}
    </div>`;
  }

  function renderResults() {
    const r = state.lastResult;
    if (!r) return renderHome();
    const isExam = r.mode === "exam";
    const pf = r.passed === true ? "pass" : r.passed === false ? "fail" : "pass";
    const badge = r.passed === true ? "အောင်မြင်သည်" : r.passed === false ? "မအောင်မြင်ပါ" : "ပြီးဆုံးပါပြီ";
    const bars = topics.map((t) => {
      const b = r.breakdown && r.breakdown[t.id];
      if (!b) return "";
      const pct = b.total ? Math.round((b.correct / b.total) * 100) : 0;
      return `<div class="bar-row">
        <div class="bar-label"><span class="my">${esc(t.my)}</span><span>${b.correct}/${b.total}</span></div>
        <div class="bar-track"><span class="${pct < 80 ? "low" : ""}" style="width:${pct}%"></span></div>
      </div>`;
    }).join("");
    const reviewItems = (r.items || []).map((it, idx) => {
      const q = byId.get(it.id);
      if (!q) return "";
      const ok = it.correct;
      return `<button class="hist-card ${ok ? "pass" : "fail"}" data-act="review-from" data-i="${idx}" type="button">
        <div class="hist-score">${ok ? "✓" : "✗"}</div>
        <div class="hist-meta">
          <div class="line1 my">${idx + 1}. ${esc((q.my || q.th || "").slice(0, 80))}${(q.my || "").length > 80 ? "…" : ""}</div>
          <div class="line2 th">${esc(LETTERS[q.ans] || "")} ${esc((q.options[q.ans] && q.options[q.ans].my) || "")}</div>
        </div>
      </button>`;
    }).join("");

    const used = r.seconds != null ? fmtClock(r.seconds) : "—";
    return `<div class="page page-home">
      <header class="topbar">
        <div class="brand">
          <div class="logo th">ข</div>
          <div><h1 class="my">ရလဒ်</h1><p class="sub">${esc(fmtDate(r.ts))}</p></div>
        </div>
        <button class="icon-btn" data-act="home" type="button" aria-label="ပင်မစာမျက်နှာ">${iconClose()}</button>
      </header>
      <section class="result-hero ${pf}">
        <div class="badge my">${esc(badge)}</div>
        <div class="score">${r.score}/${r.total}</div>
        <p class="muted my">${isExam ? `အောင်ချက် ၄၅/၅၀ · အချိန် ${esc(used)}${r.auto ? " · အချိန်ကုန်၍ အလိုအလျောက် တင်သွင်းသည်" : ""}` : `ဖြေပြီး ${r.answered}/${r.total} · အချိန် ${esc(used)}`}</p>
      </section>
      <div class="section-title"><h3 class="my">အကြောင်းအရာအလိုက်</h3></div>
      <div class="bars">${bars}</div>
      <div class="btn-row" style="margin-bottom:18px">
        ${isExam ? `<button class="btn btn-primary my" data-act="start-exam" type="button">ထပ်မံဖြေရန်</button>` : `<button class="btn btn-primary my" data-act="retry-same" type="button">ထပ်မံလေ့ကျင့်ရန်</button>`}
        <button class="btn btn-ghost my" data-act="home" type="button">ပင်မစာမျက်နှာ</button>
      </div>
      <div class="section-title"><h3 class="my">မေးခွန်းတစ်ခုချင်း ပြန်ကြည့်ရန်</h3></div>
      <div class="history-list">${reviewItems}</div>
    </div>`;
  }

  function renderDialog() {
    if (!state.confirm) return "";
    const c = state.confirm;
    return `<div class="dialog-backdrop" data-act="cancel-confirm">
      <div class="dialog" role="dialog" aria-modal="true" data-stop="1">
        <h3 class="my">${esc(c.title)}</h3>
        <p class="my">${esc(c.body)}</p>
        <div class="btn-row">
          <button class="btn btn-ghost my" data-act="cancel-confirm" type="button">${esc(c.cancel || "မလုပ်တော့ပါ")}</button>
          <button class="btn ${c.danger ? "btn-danger" : "btn-primary"} my" data-act="ok-confirm" type="button">${esc(c.ok || "OK")}</button>
        </div>
      </div>
    </div>`;
  }

  function render() {
    applyTheme();
    let html = "";
    if (state.view === "quiz") html = renderQuiz();
    else if (state.view === "results") html = renderResults();
    else html = renderHome();
    html += renderDialog();
    app.innerHTML = html;
    bindSwipe();
    if (state.view === "quiz" && state.mode === "exam") startTimer();
  }

  function bindSwipe() {
    const el = $("#quiz-swipe");
    if (!el) return;
    const onStart = (e) => {
      const t = e.changedTouches ? e.changedTouches[0] : e;
      swipeStart = { x: t.clientX, y: t.clientY, t: Date.now() };
    };
    const onEnd = (e) => {
      if (!swipeStart) return;
      const t = e.changedTouches ? e.changedTouches[0] : e;
      const dx = t.clientX - swipeStart.x;
      const dy = t.clientY - swipeStart.y;
      swipeStart = null;
      if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
      if (dx < 0) goNext();
      else goPrev();
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchend", onEnd, { passive: true });
  }

  function goPrev() {
    if (state.index > 0) { state.index--; saveSession(); render(); window.scrollTo(0, 0); }
  }
  function goNext() {
    const last = state.index >= state.queue.length - 1;
    if (!last) { state.index++; saveSession(); render(); window.scrollTo(0, 0); return; }
    if (state.mode === "exam") {
      const unanswered = state.queue.filter((q) => state.answers[q.id] == null).length;
      state.confirm = {
        title: "စာမေးပွဲ အဆုံးသတ်မည်လား?",
        body: unanswered ? `မဖြေရသေးသော မေးခွန်း ${unanswered} ခု ရှိသေးသည်။ တင်သွင်းပါက ရလဒ်ကို တွက်ချက်ပါမည်။` : "ဖြေပြီးပါပြီ။ ရလဒ်ကို ကြည့်ရန် တင်သွင်းပါ။",
        ok: "တင်သွင်းမည်",
        cancel: "ဆက်ဖြေမည်",
        onOk: () => finishQuiz(false),
      };
      render();
    } else {
      finishQuiz(false);
    }
  }

  function resumeOrGradeSession() {
    const session = loadJSON(STORE.session, null);
    if (!session || !session.ids) return;
    const queue = session.ids.map((id) => byId.get(id)).filter(Boolean);
    if (!queue.length) { clearSession(); return; }
    if (session.endsAt <= Date.now()) {
      state.queue = queue;
      state.answers = session.answers || {};
      state.startedAt = session.startedAt;
      state.endsAt = session.endsAt;
      state.mode = "exam";
      finishQuiz(true);
    } else {
      startQuiz({ mode: "exam", queue, resume: session });
    }
  }

  function onClick(e) {
    const hit = e.target.closest("[data-act]");
    if (!hit) return;
    const act = hit.dataset.act;
    if (act === "noop") return;

    switch (act) {
      case "theme":
        settings.theme = settings.theme === "dark" ? "light" : "dark";
        persistSettings(); applyTheme(); render();
        break;
      case "start-exam":
        startQuiz({ mode: "exam", queue: sampleExam(DATA.questions) });
        break;
      case "resume-exam":
        resumeOrGradeSession();
        break;
      case "discard-exam":
        clearSession(); render();
        break;
      case "practice": {
        const tag = hit.dataset.topic;
        const queue = DATA.questions.filter((q) => q.tag === tag);
        startQuiz({ mode: "practice", topic: tag, queue });
        break;
      }
      case "review-wrong": {
        const queue = DATA.questions.filter((q) => wrongIds.has(q.id));
        if (queue.length) startQuiz({ mode: "review", queue });
        break;
      }
      case "open-history":
        openHistory(hit.dataset.id);
        break;
      case "home":
        state.view = "home"; state.confirm = null; stopTimer(); render(); window.scrollTo(0,0);
        break;
      case "leave":
        if (state.mode === "exam") {
          state.confirm = {
            title: "စာမေးပွဲမှ ထွက်မည်လား?",
            body: "ထွက်ပါက ယခုအထိ ဖြေထားသည်များကို သိမ်းထားပြီး နောက်မှ ဆက်ဖြေနိုင်သည်။",
            ok: "ထွက်မည်", cancel: "ဆက်ဖြေမည်",
            onOk: () => { saveSession(); stopTimer(); state.view = "home"; state.confirm = null; render(); },
          };
          render();
        } else {
          state.view = "home"; render();
        }
        break;
      case "toggle-my":
        settings.showMy = !settings.showMy;
        if (!settings.showMy && !settings.showThai) settings.showThai = true;
        persistSettings(); render();
        break;
      case "toggle-th":
        settings.showThai = !settings.showThai;
        if (!settings.showMy && !settings.showThai) settings.showMy = true;
        persistSettings(); render();
        break;
      case "choose": {
        if (state.mode === "exam" && state.answers[state.queue[state.index].id] != null) {
          // allow change in exam
        }
        const q = state.queue[state.index];
        if (state.mode !== "exam" && state.answers[q.id] != null) break;
        state.answers[q.id] = Number(hit.dataset.i);
        if (state.mode !== "exam") {
          if (state.answers[q.id] === q.ans) wrongIds.delete(q.id);
          else wrongIds.add(q.id);
          persistWrong();
        }
        saveSession();
        render();
        break;
      }
      case "prev": goPrev(); break;
      case "next": goNext(); break;
      case "open-nav": state.navOpen = true; render(); break;
      case "close-nav": state.navOpen = false; render(); break;
      case "goto":
        state.index = Number(hit.dataset.i);
        state.navOpen = false;
        saveSession();
        render();
        window.scrollTo(0, 0);
        break;
      case "review-from": {
        const r = state.lastResult;
        if (!r) break;
        const queue = r.items.map((it) => byId.get(it.id)).filter(Boolean);
        const answers = {};
        r.items.forEach((it) => { if (it.chosen != null) answers[it.id] = it.chosen; });
        state.view = "quiz";
        state.mode = "review";
        state.queue = queue;
        state.answers = answers;
        state.index = Number(hit.dataset.i) || 0;
        state.endsAt = 0;
        render();
        window.scrollTo(0, 0);
        break;
      }
      case "retry-same": {
        const r = state.lastResult;
        if (!r) break;
        if (r.mode === "practice" && r.topic) {
          startQuiz({ mode: "practice", topic: r.topic, queue: DATA.questions.filter((q) => q.tag === r.topic) });
        } else if (r.mode === "review") {
          const queue = DATA.questions.filter((q) => wrongIds.has(q.id));
          if (queue.length) startQuiz({ mode: "review", queue });
          else { state.view = "home"; render(); }
        } else {
          startQuiz({ mode: "exam", queue: sampleExam(DATA.questions) });
        }
        break;
      }
      case "cancel-confirm":
        state.confirm = null; render();
        break;
      case "ok-confirm": {
        const fn = state.confirm && state.confirm.onOk;
        state.confirm = null;
        if (fn) fn();
        else render();
        break;
      }
      default: break;
    }
  }

  document.addEventListener("keydown", (e) => {
    if (state.view !== "quiz") return;
    if (state.confirm) {
      if (e.key === "Escape") { state.confirm = null; render(); }
      return;
    }
    if (e.key === "ArrowLeft") goPrev();
    if (e.key === "ArrowRight") goNext();
    const map = { "1": 0, "2": 1, "3": 2, "4": 3 };
    if (map[e.key] != null) {
      const btn = app.querySelector(`[data-act="choose"][data-i="${map[e.key]}"]`);
      if (btn && !btn.disabled) btn.click();
    }
  });

  app.addEventListener("click", onClick);
  window.addEventListener("resize", () => {
    if (state.view === "quiz") render();
  });
  window.addEventListener("hashchange", () => {
    if (!DATA) return;
    applyHash();
  });

  function applyHash() {
    const raw = (location.hash || "#/").replace(/^#/, "");
    const parts = raw.split("/").filter(Boolean);
    const head = parts[0] || "home";
    if (head === "exam") {
      startQuiz({ mode: "exam", queue: sampleExam(DATA.questions) });
    } else if (head === "practice" && parts[1]) {
      const tag = decodeURIComponent(parts[1]);
      const queue = DATA.questions.filter((q) => q.tag === tag);
      if (queue.length) startQuiz({ mode: "practice", topic: tag, queue });
    } else if (head === "wrong") {
      const queue = DATA.questions.filter((q) => wrongIds.has(q.id));
      if (queue.length) startQuiz({ mode: "review", queue });
    } else {
      state.view = "home";
      render();
    }
  }

  async function init() {
    applyTheme();
    try {
      const res = await fetch("data/questions.json");
      DATA = await res.json();
      topics = DATA.topics || [];
      byId = new Map(DATA.questions.map((q) => [q.id, q]));
      if (location.hash && location.hash.length > 2) applyHash();
      else render();
    } catch (err) {
      app.innerHTML = `<div class="page"><p class="my">ဒေတာ ဖွင့်၍မရပါ။ အင်တာနက် သို့မဟုတ် ဖိုင်လမ်းကြောင်းကို စစ်ပါ။</p></div>`;
      console.error(err);
    }
    if ("serviceWorker" in navigator && location.protocol === "https:") {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    }
  }
  init();
})();
