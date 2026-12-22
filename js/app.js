import { Store, firebaseEnabled, emptyState } from './store.js';
import { DEFAULT_SKILLS, SCHEDULE_TEMPLATE, BOX_HEIGHTS } from './defaults.js';
import { lineChart, attachChart } from './chart.js';

const store = new Store();

// ---------- versies (look & feel) ----------
const VARIANTS = [
  { id: 'club', name: 'Club', desc: 'Zwart, strak, vette koppen, skill tree', theme: '#000000' },
  { id: 'paper', name: 'Notitieboek', desc: 'Papier, schreefletter, tijdlijnen', theme: '#f3eee4' },
  { id: 'pulse', name: 'Pulse', desc: 'Licht, rond, ringen en kolommen', theme: '#f2f0ff' },
];
const V = () => document.body.dataset.v;
function applyVariant(id) {
  const v = VARIANTS.find((x) => x.id === id) || VARIANTS[0];
  document.body.dataset.v = v.id;
  try { localStorage.setItem('ct-variant', v.id); } catch (e) { /* geen opslag */ }
  document.querySelector('meta[name="theme-color"]').setAttribute('content', v.theme);
  const menu = document.getElementById('sw-menu');
  if (menu) menu.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.variant === v.id)));
}
(() => {
  let saved = 'club';
  try { saved = localStorage.getItem('ct-variant') || 'club'; } catch (e) { /* geen opslag */ }
  const wrap = document.getElementById('switcher');
  wrap.innerHTML = `<div id="sw-menu" role="menu" hidden>${VARIANTS.map((v) => `<button role="menuitemradio" data-variant="${v.id}" aria-checked="false"><b>${v.name}</b><span>${v.desc}</span></button>`).join('')}</div>
    <button id="sw-btn" aria-haspopup="menu" aria-expanded="false">Versie</button>`;
  const btn = wrap.querySelector('#sw-btn'), menu = wrap.querySelector('#sw-menu');
  btn.addEventListener('click', () => { menu.hidden = !menu.hidden; btn.setAttribute('aria-expanded', String(!menu.hidden)); });
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('[data-variant]');
    if (!b) return;
    applyVariant(b.dataset.variant);
    menu.hidden = true; btn.setAttribute('aria-expanded', 'false');
    const y = window.scrollY; render(); window.scrollTo(0, y);
  });
  document.addEventListener('pointerdown', (e) => { if (!wrap.contains(e.target)) { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); } });
  applyVariant(saved);
})();
const ring = (pct, size = 86) => {
  const r = 38, c = 2 * Math.PI * r;
  return `<svg class="ring" viewBox="0 0 100 100" style="width:${size}px;height:${size}px" role="img" aria-label="${pct}% gehaald">
    <circle class="track" cx="50" cy="50" r="${r}"/><circle class="val" cx="50" cy="50" r="${r}" stroke-dasharray="${(c * pct) / 100} ${c}"/>
    <text x="50" y="57" text-anchor="middle">${pct}%</text></svg>`;
};
const main = document.getElementById('main');
const titleEl = document.getElementById('title');
const backBtn = document.getElementById('back');

// ---------- helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const today = () => new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD in lokale tijd
const fmtDate = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: '2-digit' });
const unit = (step) => (step.type === 'hold' ? 's' : '');
const unitLong = (step) => (step.type === 'hold' ? 'seconden' : 'herhalingen');
// Ladder: 1, 2, … top … 2, 1 herhalingen met vaste rust ertussen.
const ladderSeq = (top) => { const n = Math.max(1, Number(top) || 1); return [...Array.from({ length: n }, (_, i) => i + 1), ...Array.from({ length: n - 1 }, (_, i) => n - 1 - i)]; };
const phaseText = (step, p) => {
  if (!p) return 'nog geen doel';
  if (step.type === 'ladder') return `Ladder ${ladderSeq(p.target).join('-')} (${p.target * p.target} reps)`;
  return `${p.sets}× ${p.target}${step.type === 'hold' ? ' sec' : ' reps'}${step.perSide ? ' per kant' : ''}`;
};
const phaseIndex = (step) => {
  const n = (step.phases || []).length;
  return n ? Math.min(Math.max(0, S().phase[step.id] || 0), n - 1) : -1;
};
const currentPhase = (step) => (step.phases || [])[phaseIndex(step)] || null;
const targetText = (step) => phaseText(step, currentPhase(step));
const phaseShort = (step) => {
  const n = (step.phases || []).length;
  const p = currentPhase(step);
  if (!n) return 'nog geen doel';
  return `fase ${phaseIndex(step) + 1}/${n} · ${step.type === 'ladder' ? `ladder tot ${p.target}` : `${p.sets}×${p.target}${step.type === 'hold' ? 's' : ''}`}`;
};

// YouTube-links omzetten naar een embed; andere links als afbeelding/video/link tonen.
function youtubeId(url) {
  const m = String(url).match(/(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|v\/)|youtu\.be\/)([\w-]{11})/);
  return m ? m[1] : null;
}
function mediaHtml(m) {
  const id = youtubeId(m.url);
  const cap = m.title ? `<div class="small muted">${esc(m.title)}</div>` : '';
  if (id) return `<div class="media"><div class="embed"><iframe src="https://www.youtube-nocookie.com/embed/${id}" title="${esc(m.title || 'Video')}" loading="lazy" allowfullscreen allow="encrypted-media; picture-in-picture"></iframe></div>${cap}<a class="small" href="${esc(m.url)}" target="_blank" rel="noopener">Open op YouTube</a></div>`;
  if (/\.(png|jpe?g|gif|webp|avif)(\?|$)/i.test(m.url)) return `<div class="media"><img src="${esc(m.url)}" alt="${esc(m.title || '')}" loading="lazy">${cap}</div>`;
  if (/\.(mp4|webm|mov)(\?|$)/i.test(m.url)) return `<div class="media"><video src="${esc(m.url)}" controls playsinline preload="metadata"></video>${cap}</div>`;
  return `<div class="media"><a href="${esc(m.url)}" target="_blank" rel="noopener">${esc(m.title || m.url)}</a></div>`;
}
const BASIS_LABEL = { bron: 'Uit de bron', principe: 'Algemeen principe toegepast', schema: 'Uit je eigen schema' };

const S = () => store.state;
const findSkill = (id) => S().skills.find((s) => s.id === id);
const findStep = (stepId) => {
  for (const sk of S().skills) {
    const st = sk.steps.find((x) => x.id === stepId);
    if (st) return { skill: sk, step: st };
  }
  return null;
};
const isDone = (id) => Boolean(S().done[id]);
function status(skill, step) {
  if (step.support) return 'support';
  if (isDone(step.id)) return 'done';
  const reqs = (step.requires || []).filter((r) => skill.steps.some((s) => s.id === r && !s.support));
  return reqs.every(isDone) ? 'open' : 'locked';
}
const logsFor = (stepId) => S().logs.filter((l) => l.stepId === stepId).sort((a, b) => a.date.localeCompare(b.date) || (a.created || 0) - (b.created || 0));
const best = (log) => Math.max(0, ...log.sets.map((s) => Number(s.value) || 0));
const volume = (log) => log.sets.reduce((t, s) => t + (Number(s.value) || 0), 0);
// ---------- ondersteuning per oefening ----------
const SUPPORT_TYPES = [
  { id: 'band', label: 'Band (1–5)' },
  { id: 'box', label: 'Box (15/30/45 cm + platen)' },
  { id: 'height', label: 'Verhoging (cm)' },
  { id: 'weight', label: 'Gewicht (kg)' },
  { id: 'tempo', label: 'Zaktijd (s)' },
  { id: 'apparatus', label: 'Apparaat' },
  { id: 'feet', label: 'Voetsteun' },
];
const supportsOf = (step) => step.supports || [];
const boxTotal = (s) => (Number(s.box) || 0) + (Number(s.extra) || 0);
// Telt als hulp: een band, voetsteun of (oude logs) een hulpkeuze.
const unassisted = (s) => !(Number(s.band) > 0) && !s.feet && (!s.assist || s.assist === 'Geen');
function setDetails(s) {
  const parts = [];
  if (Number(s.band) > 0) parts.push(`Band ${s.band}`);
  if (Number(s.box)) parts.push(`box ${s.box}${Number(s.extra) ? ` + ${s.extra}` : ''} cm`);
  if (Number(s.height)) parts.push(`verhoging ${s.height} cm`);
  if (Number(s.weight)) parts.push(`${s.weight} kg`);
  if (Number(s.tempo)) parts.push(`${s.tempo} s zakken`);
  if (s.apparatus) parts.push(s.apparatus);
  if (s.feet) parts.push('voetsteun');
  if (s.assist && s.assist !== 'Geen') parts.push(s.assist); // oude logs
  return parts;
}
// Velden per set in het logformulier.
function supportFields(step, s = {}) {
  return supportsOf(step).map((t) => {
    if (t === 'band') return `<label class="sf"><span>Band</span><select name="band">
      ${[0, 1, 2, 3, 4, 5].map((b) => `<option value="${b}" ${Number(s.band || 0) === b ? 'selected' : ''}>${b ? `Band ${b}${b === 1 ? ' (lichtst)' : b === 5 ? ' (zwaarst)' : ''}` : 'Geen'}</option>`).join('')}</select></label>`;
    if (t === 'box') return `<label class="sf"><span>Box</span><select name="box">
      ${BOX_HEIGHTS.map((h) => `<option value="${h}" ${Number(s.box || BOX_HEIGHTS[BOX_HEIGHTS.length - 1]) === h ? 'selected' : ''}>${h} cm</option>`).join('')}</select></label>
      <label class="sf narrow"><span>+ platen</span><input name="extra" type="number" inputmode="decimal" step="0.5" min="0" value="${Number(s.extra) ? esc(s.extra) : ''}" placeholder="cm"></label>`;
    if (t === 'height') return `<label class="sf narrow"><span>Verhoging</span><input name="height" type="number" inputmode="decimal" min="0" value="${Number(s.height) ? esc(s.height) : ''}" placeholder="cm"></label>`;
    if (t === 'weight') return `<label class="sf narrow"><span>Kg</span><input name="weight" type="number" inputmode="decimal" step="0.5" value="${Number(s.weight) ? esc(s.weight) : ''}" placeholder="0"></label>`;
    if (t === 'tempo') return `<label class="sf narrow"><span>Zaktijd</span><input name="tempo" type="number" inputmode="numeric" min="0" value="${Number(s.tempo) ? esc(s.tempo) : ''}" placeholder="s"></label>`;
    if (t === 'apparatus') return `<label class="sf"><span>Apparaat</span><select name="apparatus">
      ${(step.apparatus || []).map((o) => `<option ${o === s.apparatus ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
    if (t === 'feet') return `<label class="sf check-inline"><input type="checkbox" name="feet" ${s.feet ? 'checked' : ''}><span>Voetsteun</span></label>`;
    return '';
  }).join('');
}
function readSupport(step, r) {
  const o = {};
  const v = (n) => r.querySelector(`[name=${n}]`);
  for (const t of supportsOf(step)) {
    if (t === 'band') o.band = Number(v('band').value) || 0;
    if (t === 'box') { o.box = Number(v('box').value) || 0; o.extra = Number(v('extra').value) || 0; }
    if (t === 'height') o.height = Number(v('height').value) || 0;
    if (t === 'weight') o.weight = Number(v('weight').value) || 0;
    if (t === 'tempo') o.tempo = Number(v('tempo').value) || 0;
    if (t === 'apparatus') o.apparatus = v('apparatus').value;
    if (t === 'feet') o.feet = v('feet').checked;
  }
  return o;
}
// Grafieken voor de ondersteuning: hoe ontwikkelt de hulp/het gewicht zich?
const SUPPORT_METRICS = [
  { t: 'weight', key: 'kg', title: 'Zwaarste gewicht per training', unit: ' kg', fn: (l) => Math.max(0, ...l.sets.map((x) => Number(x.weight) || 0)), keep: (v) => v > 0 },
  { t: 'band', key: 'band', title: 'Minste bandhulp per training (0 = zonder band)', unit: '', fn: (l) => Math.min(...l.sets.map((x) => Number(x.band) || 0)), keep: () => true, needs: (l) => l.sets.some((x) => x.band !== undefined) },
  { t: 'box', key: 'boxh', title: 'Laagste box per training (cm)', unit: ' cm', fn: (l) => Math.min(...l.sets.map(boxTotal).filter((x) => x > 0)), keep: (v) => Number.isFinite(v) && v > 0 },
  { t: 'height', key: 'hgt', title: 'Laagste verhoging per training (cm)', unit: ' cm', fn: (l) => Math.min(...l.sets.map((x) => Number(x.height) || 0).filter((x) => x > 0)), keep: (v) => Number.isFinite(v) && v > 0 },
  { t: 'tempo', key: 'tmp', title: 'Langste zaktijd per training (s)', unit: ' s', fn: (l) => Math.max(0, ...l.sets.map((x) => Number(x.tempo) || 0)), keep: (v) => v > 0 },
];
function supportSeries(step, logs) {
  const types = new Set(supportsOf(step));
  if (logs.some((l) => l.sets.some((x) => Number(x.weight)))) types.add('weight'); // oude logs met kg
  return SUPPORT_METRICS.filter((m) => types.has(m.t)).map((m) => ({
    ...m, data: logs.filter((l) => !m.needs || m.needs(l)).map((l) => ({ date: l.date, [m.key]: m.fn(l), log: l })).filter((d) => m.keep(d[m.key])),
  })).filter((m) => m.data.length);
}
// Haalde deze training het doel van de fase waarin hij gelogd is?
const hitTarget = (step, log) => {
  const p = log.phaseGoal || currentPhase(step);
  if (!p) return false;
  if (step.type === 'ladder') return log.sets.some((x) => (Number(x.value) || 0) >= p.target && (step.assisted || unassisted(x)));
  return log.sets.filter((s) => (Number(s.value) || 0) >= p.target && (step.assisted || unassisted(s))).length >= p.sets;
};
function setSummary(step, log) {
  return log.sets.map((s) => {
    const d = setDetails(s);
    return `${s.value}${unit(step)}${d.length ? ` <span class="muted">(${d.map(esc).join(', ')})</span>` : ''}`;
  }).join(' · ');
}

// Diepte (niveau) per stap = langste pad vanaf een stap zonder voorwaarden.
function levels(skill) {
  const ids = new Set(skill.steps.map((s) => s.id));
  const memo = {};
  const depth = (step, seen = new Set()) => {
    if (memo[step.id] != null) return memo[step.id];
    if (seen.has(step.id)) return 0; // cyclus-beveiliging
    seen.add(step.id);
    const reqs = (step.requires || []).filter((r) => ids.has(r));
    const d = reqs.length ? 1 + Math.max(...reqs.map((r) => depth(skill.steps.find((s) => s.id === r), seen))) : 0;
    return (memo[step.id] = d);
  };
  skill.steps.forEach((s) => depth(s));
  // Schuif stappen zo laat mogelijk (direct boven hun eerste vervolgstap),
  // zodat lijnen niet dwars door andere stappen lopen.
  const order = [...skill.steps].sort((a, b) => memo[b.id] - memo[a.id]);
  for (const s of order) {
    const deps = skill.steps.filter((x) => (x.requires || []).includes(s.id));
    if (deps.length) memo[s.id] = Math.max(memo[s.id], Math.min(...deps.map((x) => memo[x.id])) - 1);
  }
  return memo;
}

const ladderSteps = (skill) => skill.steps.filter((s) => !s.support);
const supportSteps = (skill) => skill.steps.filter((s) => s.support);
function skillProgress(skill) {
  const steps = ladderSteps(skill);
  const done = steps.filter((s) => isDone(s.id)).length;
  return { done, total: steps.length, pct: steps.length ? Math.round((done / steps.length) * 100) : 0 };
}

// ---------- routing ----------
function route() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  return parts;
}
function go(hash) { location.hash = hash; }
window.addEventListener('hashchange', render);
// Navigatiespoor: zo brengt "Terug" je naar het scherm waar je vandaan kwam.
const navTrail = [];
const prevHash = () => navTrail[navTrail.length - 2];
function trackNav() {
  const h = location.hash || '#/';
  if (prevHash() === h) navTrail.pop(); // browser- of terugknop
  else if (navTrail[navTrail.length - 1] !== h) navTrail.push(h);
}
// Logische ouder als er geen spoor is (bijv. na herladen).
function parentOf() {
  const [view, a, b] = route();
  if (view === 'step') { const f = findStep(a); return f ? `#/skill/${f.skill.id}` : '#/settings'; }
  if (view === 'log' && a) return `#/step/${a}`;
  if (view === 'edit') return b ? `#/edit/${a}` : '#/settings';
  if (view === 'schema' && a === 'dag') return '#/schema';
  return '#/';
}
// Na opslaan terug naar `target`: via de geschiedenis als we daar vandaan kwamen, anders vervangen.
function returnTo(target) {
  if (prevHash() === target) history.back();
  else location.replace(target);
}
backBtn.addEventListener('click', () => (navTrail.length > 1 ? history.back() : location.replace(parentOf())));

function setChrome(title, showBack, tab) {
  titleEl.textContent = title;
  backBtn.hidden = !showBack;
  document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
}

let lastView = null;
function render() {
  const [view, a, b] = route();
  trackNav();
  const entering = view !== lastView;
  lastView = view;
  if (view === 'schema' && !a && entering) pulseDay = null; // schema opent op vandaag
  try {
    switch (view) {
      case 'skill': return viewSkill(a);
      case 'step': return viewStep(a);
      case 'log': return a ? viewLog(a) : go('#/settings'); // losse logpagina bestaat niet meer
      case 'progress': return go('#/');
      case 'schema': return a === 'dag' ? viewEditDay(b) : viewSchedule();
      case 'settings': return viewSettings();
      case 'edit': return b ? viewEditStep(a, b) : viewEditSkill(a);
      default: return viewHome();
    }
  } finally {
    window.scrollTo(0, 0);
    if (view === 'schema' && !a) requestAnimationFrame(scrollToToday);
  }
}

// ---------- views ----------
// ---------- ingedrukt houden en verslepen ----------
// Houd een element ~0,45 s ingedrukt om het te verslepen. Scrollen blijft werken zolang je niet stilhoudt.
let suppressClick = false;
function enableLongPressDrag(container, selector, { onStart, onMove, onEnd }) {
  let st = null;
  const cancel = () => {
    if (!st) return;
    clearTimeout(st.timer);
    if (st.active) { st.el.classList.remove('dragging'); st.el.style.transform = ''; document.body.classList.remove('is-dragging'); }
    st = null;
  };
  container.addEventListener('pointerdown', (e) => {
    const el = e.target.closest(selector);
    if (!el || !container.contains(el) || (e.pointerType === 'mouse' && e.button !== 0)) return;
    st = { el, x: e.clientX, y: e.clientY, active: false };
    st.timer = setTimeout(() => {
      if (!st) return;
      st.active = true;
      el.classList.add('dragging');
      document.body.classList.add('is-dragging');
      if (navigator.vibrate) navigator.vibrate(15);
      onStart && onStart(el);
    }, 450);
  });
  window.addEventListener('pointermove', (e) => {
    if (!st) return;
    const dx = e.clientX - st.x, dy = e.clientY - st.y;
    if (!st.active) { if (Math.hypot(dx, dy) > 8) cancel(); return; }
    e.preventDefault();
    onMove && onMove(st.el, dx, dy, e);
  }, { passive: false });
  window.addEventListener('pointerup', (e) => {
    if (!st) return;
    clearTimeout(st.timer);
    if (st.active) {
      const { el } = st;
      const dx = e.clientX - st.x, dy = e.clientY - st.y;
      el.classList.remove('dragging');
      document.body.classList.remove('is-dragging');
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 60);
      st = null;
      onEnd && onEnd(el, dx, dy, e);
    } else st = null;
  });
  window.addEventListener('pointercancel', cancel);
  // Tijdens slepen niet scrollen (touch).
  container.addEventListener('touchmove', (e) => { if (st && st.active) e.preventDefault(); }, { passive: false });
  container.addEventListener('contextmenu', (e) => { if (e.target.closest(selector)) e.preventDefault(); });
  // Links zijn standaard sleepbaar (HTML5 drag) – dat zou ons slepen afbreken.
  container.addEventListener('dragstart', (e) => { if (e.target.closest(selector)) e.preventDefault(); });
}
document.addEventListener('click', (e) => { if (suppressClick) { e.preventDefault(); e.stopPropagation(); } }, true);

function viewHome() {
  setChrome('Doelen', false, 'home');
  const cards = S().skills.map((sk) => {
    const p = skillProgress(sk);
    const open = ladderSteps(sk).filter((s) => status(sk, s) === 'open');
    return `
      <a class="card skill-card" href="#/skill/${esc(sk.id)}">
        <div class="skill-head">
          <div><h2>${esc(sk.name)}</h2><div class="muted">${p.done} van ${p.total} stappen gehaald</div></div>
          <div class="pct">${p.pct}%</div></div>
        <div class="bar"><span style="width:${p.pct}%"></span></div>
        ${open.length ? `<div class="chips">${open.map((s) => `<span class="chip">${esc(s.name)}</span>`).join('')}</div>` : ''}
      </a>`;
  }).join('');
  const intro = 'Elke hoofdoefening is opgeknipt in kleinere stappen. Werk aan de open stappen en markeer ze als gehaald wanneer jij vindt dat je klaar bent.';
  const empty = '<p class="muted">Nog geen doelen. Voeg ze toe via Instellingen.</p>';
  if (V() === 'paper') {
    const toc = S().skills.map((sk) => {
      const p = skillProgress(sk);
      const open = ladderSteps(sk).filter((s) => status(sk, s) === 'open');
      return `<li><a href="#/skill/${esc(sk.id)}"><span class="toc-name">${esc(sk.name)}</span><span class="toc-pct">${p.pct}%</span>
        <span class="toc-sub">${p.done} van ${p.total} stappen${open.length ? ` — nu: ${open.map((x) => esc(x.name)).join(', ')}` : ''}</span></a></li>`;
    }).join('');
    main.innerHTML = `<div class="hero"><div class="eyebrow">Inhoud</div><h1 class="display">Jouw doelen</h1><p class="muted">${intro}</p></div>
      ${toc ? `<ol class="toc">${toc}</ol>` : empty}${syncNote()}`;
    return;
  }
  if (V() === 'pulse') {
    const tiles = S().skills.map((sk) => {
      const p = skillProgress(sk);
      const open = ladderSteps(sk).filter((s) => status(sk, s) === 'open');
      return `<a class="tile" href="#/skill/${esc(sk.id)}">${ring(p.pct, 76)}
        <span class="tile-name">${esc(sk.name)}</span>
        <span class="tile-sub">${open.length ? `Nu: ${esc(open[0].name)}${open.length > 1 ? ` +${open.length - 1}` : ''}` : `${p.done}/${p.total} stappen`}</span></a>`;
    }).join('');
    main.innerHTML = `<div class="hero"><h1 class="display">Hoi! Dit zijn je doelen</h1><p class="muted">${intro}</p></div>
      ${tiles ? `<div class="tiles">${tiles}</div>` : empty}${syncNote()}`;
    return;
  }
  main.innerHTML = `
    <div class="hero"><h1 class="display">Jouw doelen</h1>
      <p class="muted">${intro}</p></div>
    ${cards || empty}
    ${syncNote()}`;
}

function syncNote() {
  if (!firebaseEnabled) return '<p class="note">Data staat lokaal op dit apparaat. Koppel Firebase om te synchroniseren.</p>';
  if (!store.user) return '<p class="note">Niet ingelogd: data staat lokaal. <a href="#/settings">Inloggen</a></p>';
  return '';
}

function viewSkill(id) {
  let sk = findSkill(id);
  if (!sk) return go('#/');
  setChrome(sk.name, true, 'home');
  const full = sk;
  sk = { ...full, steps: ladderSteps(full) }; // de boom toont alleen de progressie
  const lv = levels(sk);
  const maxLv = Math.max(0, ...Object.values(lv));
  const rows = [];
  for (let i = 0; i <= maxLv; i++) rows.push(sk.steps.filter((s) => lv[s.id] === i));
  // Volgorde binnen een rij: gemiddelde positie van ouders (of anders kinderen), zodat lijnen minder kruisen.
  const parents = (s) => s.requires || [];
  const children = (s) => sk.steps.filter((x) => (x.requires || []).includes(s.id)).map((x) => x.id);
  const xpos = {};
  const place = (row) => row.forEach((s, i) => { xpos[s.id] = (i + 0.5) / row.length; });
  rows.forEach(place);
  const avg = (ids) => { const v = ids.filter((id) => xpos[id] != null).map((id) => xpos[id]); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  for (let it = 0; it < 3; it++) {
    for (const row of rows) { // van boven naar beneden: volg de ouders
      const k = new Map(row.map((s) => [s.id, avg(parents(s)) ?? avg(children(s)) ?? xpos[s.id]]));
      row.sort((a, b) => k.get(a.id) - k.get(b.id)); place(row);
    }
    for (const row of [...rows].reverse()) { // van beneden naar boven: volg de kinderen
      const k = new Map(row.map((s) => [s.id, avg(children(s)) ?? avg(parents(s)) ?? xpos[s.id]]));
      row.sort((a, b) => k.get(a.id) - k.get(b.id)); place(row);
    }
  }
  for (const row of rows) { // laatste ronde: ouders bepalen
    const k = new Map(row.map((s) => [s.id, avg(parents(s)) ?? avg(children(s)) ?? xpos[s.id]]));
    row.sort((a, b) => k.get(a.id) - k.get(b.id)); place(row);
  }
  // Eigen indeling (alleen weergave): rijen met stap-id's uit het verslepen.
  if (full.layout?.rows) {
    const byId = Object.fromEntries(sk.steps.map((x) => [x.id, x]));
    const used = new Set();
    const custom = full.layout.rows.map((ids) => ids.filter((id) => byId[id] && !used.has(id) && used.add(id)).map((id) => byId[id]));
    rows.forEach((row, r) => row.forEach((x) => { if (!used.has(x.id)) { while (custom.length <= r) custom.push([]); custom[r].push(x); } }));
    rows.length = 0;
    custom.filter((r) => r.length).forEach((r) => rows.push(r));
  }
  const ROW_H = 104, NODE_H = 70;
  const height = rows.length * ROW_H;
  const pos = {};
  rows.forEach((row, r) => row.forEach((s, i) => {
    pos[s.id] = { x: ((i + 0.5) / row.length) * 100, y: r * ROW_H + 12, n: row.length };
  }));
  const edges = sk.steps.flatMap((s) => (s.requires || []).filter((q) => pos[q]).map((q) => {
    const from = pos[q], to = pos[s.id];
    const done = isDone(q);
    const y1 = from.y + NODE_H, y2 = to.y, my = (y1 + y2) / 2;
    return `<path class="edge ${done ? 'done' : ''}" d="M${from.x} ${y1} C ${from.x} ${my}, ${to.x} ${my}, ${to.x} ${y2}" vector-effect="non-scaling-stroke"/>`;
  })).join('');
  const nodes = sk.steps.map((s) => {
    const p = pos[s.id];
    const st = status(sk, s);
    const n = logsFor(s.id).length;
    const w = p.n >= 3 ? 31 : 44;
    return `<a class="node ${st} ${s.goal ? 'goal' : ''}" data-id="${esc(s.id)}" href="#/step/${esc(s.id)}"
      style="left:${p.x}%;top:${p.y}px;width:${w}%;height:${NODE_H}px">
      <span class="node-name">${esc(s.name)}</span>
      <span class="node-meta">${s.goal ? '<span class="node-tag">Einddoel</span> · ' : ''}${st === 'done' ? 'Gehaald' : esc(phaseShort(s))}${n ? ` · ${n}×` : ''}</span></a>`;
  }).join('');
  const p = skillProgress(sk);
  const legend = `<div class="legend"><span class="lg done"></span>gehaald <span class="lg open"></span>open <span class="lg locked"></span>nog niet open</div>`;
  // Kop per versie; de boom is in alle versies hetzelfde.
  const head = V() === 'paper'
    ? `<div class="hero"><div class="eyebrow">Doel</div><h1 class="display">${esc(sk.name)}</h1>
        <p class="muted">${p.done} van ${p.total} stappen gehaald · ${p.pct}%</p><div class="bar"><span style="width:${p.pct}%"></span></div>${legend}</div>`
    : V() === 'pulse'
      ? `<div class="card"><div class="ring-wrap">${ring(p.pct, 96)}
          <div><h2>${esc(sk.name)}</h2><div class="muted">${p.done} van ${p.total} stappen gehaald</div></div></div>${legend}</div>`
      : `<div class="card"><div class="skill-head">
      <div><h2>${esc(sk.name)}</h2><div class="muted">${p.done} van ${p.total} stappen gehaald</div></div><div class="pct">${p.pct}%</div></div>
      <div class="bar"><span style="width:${p.pct}%"></span></div>
      ${legend}
    </div>`;
  main.innerHTML = `
    ${head}
    <div class="tree" style="height:${height}px">
      <svg class="edges" viewBox="0 0 100 ${height}" preserveAspectRatio="none">${edges}</svg>
      ${nodes}
    </div>
    <p class="small muted drag-hint">Houd een stap ingedrukt om hem te verslepen. Dit verandert alleen de weergave, niet de voorwaarden.${full.layout ? ' <button class="link-btn" data-action="reset-layout">Standaardindeling</button>' : ''}</p>
    ${supportSection(full)}
    ${goalChartsHtml(full)}
    <a class="btn ghost block" href="#/edit/${esc(sk.id)}">Ladder aanpassen</a>`;
  attachGoalCharts(full);
  // Verslepen in de boom: andere rij (verticaal) en plek in de rij (horizontaal).
  const tree = main.querySelector('.tree');
  enableLongPressDrag(tree, '.node', {
    onMove: (el, dx, dy) => { el.style.transform = `translate(calc(-50% + ${dx}px), ${dy}px)`; },
    onEnd: async (el, dx, dy) => {
      const id = el.dataset.id;
      const p0 = pos[id];
      const w = tree.clientWidth;
      const cx = (p0.x / 100) * w + dx;
      const cy = p0.y + dy + NODE_H / 2;
      let target = Math.max(0, Math.min(rows.length, Math.floor(cy / ROW_H)));
      const ids = rows.map((r) => r.map((x) => x.id));
      const from = ids.findIndex((r) => r.includes(id));
      ids[from] = ids[from].filter((x) => x !== id);
      if (target >= ids.length) ids.push([]);
      const others = ids[target];
      const at = others.filter((oid) => (pos[oid].x / 100) * w < cx).length;
      others.splice(at, 0, id);
      full.layout = { rows: ids.filter((r) => r.length) };
      // Lijstvolgorde gelijk trekken met de leesvolgorde van de boom.
      const order = full.layout.rows.flat();
      full.steps.sort((a, b) => (order.indexOf(a.id) + 1 || 999) - (order.indexOf(b.id) + 1 || 999));
      await store.setSkills(S().skills);
      const y = window.scrollY; viewSkill(full.id); window.scrollTo(0, y);
    },
  });
}

// ---------- grafieken per hoofddoel ----------
const mondayOf = (iso) => { const d = new Date(iso + 'T12:00:00'); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return d.toLocaleDateString('sv-SE'); };
const maxKg = (l) => Math.max(0, ...l.sets.map((x) => Number(x.weight) || 0));
function goalSeries(sk) {
  const ids = new Set(sk.steps.map((x) => x.id));
  // Gehaalde stappen (cumulatief) op de datum van markeren.
  const doneDates = ladderSteps(sk).map((x) => S().done[x.id]).filter(Boolean).sort();
  const doneSeries = doneDates.map((d, i) => ({ date: d, v: i + 1 }));
  // Sets per week, laatste 12 weken.
  const weeks = [];
  const start = new Date(mondayOf(today()) + 'T12:00:00');
  for (let i = 11; i >= 0; i--) { const d = new Date(start); d.setDate(d.getDate() - i * 7); weeks.push(d.toLocaleDateString('sv-SE')); }
  const perWeek = Object.fromEntries(weeks.map((w) => [w, 0]));
  for (const l of S().logs) if (ids.has(l.stepId)) { const w = mondayOf(l.date); if (w in perWeek) perWeek[w] += l.sets.length; }
  const weekSeries = weeks.map((w) => ({ date: w, v: perWeek[w] }));
  const exercises = sk.steps.filter((x) => logsFor(x.id).length);
  return { doneSeries, weekSeries, exercises, anyLogs: exercises.length > 0 };
}
function goalChartsHtml(sk) {
  const g = goalSeries(sk);
  if (!g.anyLogs && !g.doneSeries.length) return '';
  const ex = g.exercises.map((st) => {
    const logs = logsFor(st.id);
    const last = logs[logs.length - 1];
    const hasKg = logs.some((l) => maxKg(l) > 0);
    const sup = supportSeries(st, logs);
    return `<div class="ex-chart">
      <div class="row between"><a class="ex-name" href="#/step/${esc(st.id)}">${esc(st.name)}</a>
        <span class="small muted">laatst: ${best(last)}${unit(st)}${hasKg ? ` · ${maxKg(last)} kg` : ''}</span></div>
      <div class="eyebrow mt-sm">Beste set (${unitLong(st)})</div><div class="chart" data-gchart="best:${esc(st.id)}"></div>
      ${sup.map((m) => `<div class="eyebrow mt-sm">${esc(m.title)}</div><div class="chart" data-gchart="${m.key}:${esc(st.id)}"></div>`).join('')}
    </div>`;
  }).join('');
  return `<div class="card"><h3>Progressie</h3>
    ${g.doneSeries.length ? `<div class="eyebrow">Stappen gehaald</div><div class="chart" data-gchart="done"></div>` : ''}
    ${g.anyLogs ? `<div class="eyebrow mt-sm">Sets per week (laatste 12 weken)</div><div class="chart" data-gchart="weeks"></div>` : ''}
    ${ex ? `<h3 class="mt">Per oefening</h3>${ex}` : ''}
  </div>`;
}
function attachGoalCharts(sk) {
  const g = goalSeries(sk);
  const el = (k) => main.querySelector(`[data-gchart="${k}"]`);
  if (el('done')) attachChart(el('done'), g.doneSeries, 'v', '', (d) => `<b>${fmtDate(d.date)}</b><br>${d.v} van ${ladderSteps(sk).length} stappen`);
  if (el('weeks')) attachChart(el('weeks'), g.weekSeries, 'v', '', (d) => `<b>Week van ${fmtDate(d.date)}</b><br>${d.v} sets`);
  for (const st of g.exercises) {
    const data = logsFor(st.id).map((l) => ({ date: l.date, best: best(l), kg: maxKg(l), log: l }));
    const tip = (d) => `<b>${fmtDate(d.date)}</b><br>${setSummary(st, d.log)}`;
    const cur = currentPhase(st);
    if (el(`best:${st.id}`)) attachChart(el(`best:${st.id}`), data, 'best', unit(st), tip, cur ? cur.target : null);
    for (const m of supportSeries(st, logsFor(st.id))) if (el(`${m.key}:${st.id}`)) attachChart(el(`${m.key}:${st.id}`), m.data, m.key, m.unit, tip);
  }
}


// Ondersteunende oefeningen: stappen gemarkeerd als ondersteunend, plus schema-oefeningen
// die aan dit hoofddoel gekoppeld zijn maar niet aan een stap.
function supportSection(sk) {
  const days = S().schedule?.days || [];
  const inSchedule = (match) => days.filter((d) => d.items.some(match)).map((d) => d.day);
  const stepRows = supportSteps(sk).map((st) => {
    const n = logsFor(st.id).length;
    const when = inSchedule((it) => it.link === `step:${st.id}`);
    return `<a class="support-row" href="#/step/${esc(st.id)}">
      <span class="support-name">${esc(st.name)}</span>
      <span class="small muted">${esc(phaseShort(st))}${n ? ` · ${n}× gelogd` : ''}${when.length ? ` · ${when.map(esc).join(', ')}` : ''}</span></a>`;
  });
  const items = new Map();
  for (const d of days) for (const it of d.items) {
    if (it.link !== `goal:${sk.id}`) continue;
    const k = it.name.trim().toLowerCase();
    if (!items.has(k)) items.set(k, { name: it.name, uses: [] });
    items.get(k).uses.push(`${d.day}: ${it.sets ? `${it.sets}× ` : ''}${it.reps}`);
  }
  const itemRows = [...items.values()].map((x) => `<div class="support-row">
      <span class="support-name">${esc(x.name)}</span>
      <span class="small muted">${x.uses.map(esc).join(' · ')}</span></div>`);
  const rows = [...stepRows, ...itemRows];
  if (!rows.length) return '';
  return `<div class="card"><h3>Ondersteunende oefeningen</h3>
    <p class="small muted">Trainen specifieke spiergroepen voor dit doel, maar horen niet bij de progressie.</p>
    ${rows.join('')}</div>`;
}

// Bij welke doelen hoort deze oefening? Het eigen doel, plus doelen met een oefening met dezelfde naam.
function partOfHtml(skill, step) {
  const norm = (x) => String(x).trim().toLowerCase();
  const rows = [{ sk: skill, st: step }];
  for (const sk of S().skills) {
    if (sk.id === skill.id) continue;
    const same = sk.steps.find((x) => norm(x.name) === norm(step.name));
    if (same) rows.push({ sk, st: same });
  }
  return `<div class="partof"><div class="eyebrow">Onderdeel van</div>
    ${rows.map(({ sk, st }) => `<a class="partof-row" href="#/skill/${esc(sk.id)}"><span class="partof-name">${esc(sk.name)}</span>
      <span class="small muted">${st.support ? 'ondersteunende oefening' : st.goal ? 'einddoel' : 'stap in de progressie'}</span></a>`).join('')}</div>`;
}

function viewStep(stepId) {
  const f = findStep(stepId);
  if (!f) return go('#/');
  const { skill, step } = f;
  setChrome(step.name, true, 'settings');
  const st = status(skill, step);
  const logs = logsFor(step.id);
  const reqNames = (step.requires || []).map((r) => skill.steps.find((s) => s.id === r)).filter(Boolean);
  const nextSteps = skill.steps.filter((s) => (s.requires || []).includes(step.id));
  const maxKg = (l) => Math.max(0, ...l.sets.map((x) => Number(x.weight) || 0));
  const chartData = logs.map((l) => ({ date: l.date, best: best(l), volume: volume(l), weight: maxKg(l), log: l }));
  const hasWeight = chartData.some((d) => d.weight > 0);
  const phases = step.phases || [];
  const pi = phaseIndex(step);
  const cur = currentPhase(step);
  const last = logs[logs.length - 1];
  const lastHit = last && cur && hitTarget(step, { ...last, phaseGoal: cur });
  const editHref = `#/edit/${encodeURIComponent(skill.id)}/${encodeURIComponent(step.id)}`;

  let suggestion = '';
  if (lastHit && pi < phases.length - 1) {
    suggestion = `<div class="suggest">Je haalde ${esc(phaseText(step, cur))} op ${fmtDate(last.date)}. Klaar voor fase ${pi + 2} (${esc(phaseText(step, phases[pi + 1]))})?
      <button class="btn primary small-btn" data-action="phase" data-id="${esc(step.id)}" data-to="${pi + 1}">Naar fase ${pi + 2}</button></div>`;
  } else if (lastHit && st !== 'done' && !step.support) {
    suggestion = `<div class="suggest">Laatste fase gehaald. Klaar om deze stap als gehaald te markeren?</div>`;
  }

  const phaseList = phases.length ? `<ol class="phases">${phases.map((p, i) => `
      <li class="${i < pi ? 'past' : i === pi ? 'current' : ''}">
        <span>${esc(phaseText(step, p))}${p.label ? ` <span class="muted">· ${esc(p.label)}</span>` : ''}</span>
        ${i === pi ? '<span class="chip">huidig</span>' : `<button class="icon small" data-action="phase" data-id="${esc(step.id)}" data-to="${i}" aria-label="Kies fase ${i + 1}">kies</button>`}
      </li>`).join('')}</ol>`
    : `<p class="muted">Nog geen progressie ingesteld. ${step.basis == null ? 'Er is geen onderbouwde sets/reps-opbouw gevonden voor deze oefening; ' : ''}<a href="${editHref}">vul zelf fases in</a>.</p>`;

  main.innerHTML = `
    <div class="card">
      <div class="row between"><span class="badge ${st}">${{ done: 'Gehaald', open: 'Open', locked: 'Nog niet open', support: 'Ondersteunend' }[st]}</span>
        <span class="muted">${esc(skill.name)}</span></div>
      <h2 class="mt">${esc(step.name)}</h2>
      <div class="target">Huidig doel: <b>${esc(targetText(step))}</b>${phases.length ? ` <span class="muted">(fase ${pi + 1} van ${phases.length})</span>` : ''}</div>
      ${phases.length ? `<div class="stepper only-pulse">${phases.map((ph, i) => `<span class="${i < pi ? 'past' : i === pi ? 'cur' : ''}">${esc(step.type === 'ladder' ? `tot ${ph.target}` : `${ph.sets}×${ph.target}`)}</span>`).join('')}</div>` : ''}
      ${phases.length ? `<p class="only-paper fase-note">Fase ${['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'][pi] || pi + 1} van ${phases.length}${phases[pi + 1] ? `; hierna ${esc(phaseText(step, phases[pi + 1]))}` : '; dit is de laatste fase'}.</p>` : ''}
      ${partOfHtml(skill, step)}
      ${reqNames.length ? `<div class="small">Bouwt voort op: ${reqNames.map((r) => `<a href="#/step/${esc(r.id)}">${esc(r.name)}</a>`).join(', ')}</div>` : ''}
      ${nextSteps.length ? `<div class="small">Opent: ${nextSteps.map((r) => `<a href="#/step/${esc(r.id)}">${esc(r.name)}</a>`).join(', ')}</div>` : ''}
      ${suggestion}
      <div class="row gap mt">
        <a class="btn primary" href="#/log/${esc(step.id)}">+ Training loggen</a>
        ${step.support ? '' : `<button class="btn ${st === 'done' ? 'ghost' : ''}" data-action="toggle-done" data-id="${esc(step.id)}">
          ${st === 'done' ? 'Markering ongedaan maken' : 'Markeer stap als gehaald'}</button>`}
      </div>
      ${st === 'done' ? `<div class="small mt">Gehaald op ${fmtDate(S().done[step.id])}</div>` : ''}
    </div>

    <div class="card"><div class="row between"><h3>Uitvoering</h3><a class="small" href="${editHref}">Aanpassen</a></div>
      ${(step.media || []).length ? step.media.map(mediaHtml).join('') : `<p class="muted small">Geen voorbeeld gevonden. <a href="${editHref}">Voeg zelf een foto- of videolink toe</a>.</p>`}
      <h3 class="mt">Omschrijving &amp; cues</h3>
      ${step.description ? `<div class="desc">${esc(step.description)}</div>` : `<p class="muted small">Nog geen omschrijving. <a href="${editHref}">Voeg cues toe</a>.</p>`}
    </div>

    <div class="card"><div class="row between"><h3>Progressie binnen deze oefening</h3><a class="small" href="${editHref}">Aanpassen</a></div>
      ${phaseList}
      <details class="mt"><summary class="small">Onderbouwing${step.basis ? ` · ${esc(BASIS_LABEL[step.basis] || '')}` : ''}</summary>
        ${step.rationale ? `<p class="small">${esc(step.rationale)}</p>` : '<p class="small muted">Geen onderbouwing ingevuld.</p>'}
        ${(step.sources || []).length ? `<ul class="sources">${step.sources.map((x) => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title || x.url)}</a></li>`).join('')}</ul>` : ''}
      </details>
    </div>

    ${logs.length ? `
      <div class="card"><h3>Beste set per training <span class="muted">(${unitLong(step)})</span></h3>
        <div class="chart" data-chart="best"></div></div>
      <div class="card"><h3>Totaal volume per training <span class="muted">(${unitLong(step)})</span></h3>
        <div class="chart" data-chart="volume"></div></div>
      ${supportSeries(step, logs).map((m) => `<div class="card"><h3>${esc(m.title)}</h3><div class="chart" data-schart="${m.key}"></div></div>`).join('')}` : ''}
    <div class="card"><h3>Geschiedenis</h3>
      ${logs.length ? `<ul class="history">${logs.slice().reverse().map((l) => `
        <li><div class="row between"><b>${fmtDate(l.date)}</b>
          <span>${hitTarget(step, l) ? '<span class="chip ok">Doel gehaald</span>' : ''}
          <button class="icon" data-action="del-log" data-id="${esc(l.id)}" >Verwijder</button></span></div>
          <div>${setSummary(step, l)}</div>
          ${l.phaseGoal ? `<div class="small muted">Doel toen: ${esc(phaseText(step, l.phaseGoal))}</div>` : ''}
          ${l.note ? `<div class="muted small">${esc(l.note)}</div>` : ''}</li>`).join('')}</ul>`
        : '<p class="muted">Nog niets gelogd voor deze oefening.</p>'}
    </div>`;
  if (logs.length) {
    const u = unit(step);
    const tip = (d) => `<b>${fmtDate(d.date)}</b><br>${setSummary(step, d.log)}`;
    attachChart(main.querySelector('[data-chart="best"]'), chartData, 'best', u, tip, cur ? cur.target : null);
    attachChart(main.querySelector('[data-chart="volume"]'), chartData, 'volume', u, tip);
    for (const m of supportSeries(step, logs)) attachChart(main.querySelector(`[data-schart="${m.key}"]`), m.data, m.key, m.unit, tip);
  }
}

function viewLog(stepId) {
  setChrome('Training loggen', true, 'settings');
  const f = stepId ? findStep(stepId) : null;
  if (!f) {
    // Kies een oefening: open stappen eerst.
    const groups = S().skills.map((sk) => {
      const isOpen = (s) => ['open', 'support'].includes(status(sk, s));
      const open = sk.steps.filter(isOpen);
      const rest = sk.steps.filter((s) => !isOpen(s));
      const li = (s) => `<a class="pick ${status(sk, s)}" href="#/log/${esc(s.id)}"><span>${esc(s.name)}</span><span class="muted small">${esc(phaseShort(s))}</span></a>`;
      return `<div class="card"><h3>${esc(sk.name)}</h3>
        ${open.map(li).join('')}
        ${rest.length ? `<details><summary class="muted small">Overige stappen (${rest.length})</summary>${rest.map(li).join('')}</details>` : ''}</div>`;
    }).join('');
    main.innerHTML = `<div class="hero"><h1 class="display">Training loggen</h1><p class="muted">Kies de oefening die je hebt gedaan.</p></div>${groups}`;
    return;
  }
  const { step } = f;
  const last = logsFor(step.id).slice(-1)[0];
  const cur = currentPhase(step);
  const seq = step.type === 'ladder' ? ladderSeq(cur ? cur.target : 3) : null;
  const n = seq ? seq.length : cur ? cur.sets : last ? last.sets.length : 3;
  const rowHtml = (i, s = {}) => `
    <div class="set-row" data-row>
      <span class="set-n">${i + 1}</span>
      <label><span>${step.type === 'hold' ? 'Sec' : 'Reps'}</span><input type="number" inputmode="numeric" min="0" name="value" value="${esc(s.value ?? '')}" placeholder="${cur ? cur.target : ''}"></label>
      ${supportFields(step, s)}
    </div>`;
  const lastSupport = (i) => { if (!last) return {}; const { value, ...rest } = last.sets[Math.min(i, last.sets.length - 1)]; return rest; };
  // Reps/seconden vooraf ingevuld met het doel van je huidige fase (ladder: de treden).
  const prefill = Array.from({ length: n }, (_, i) => ({ ...lastSupport(i), ...(seq ? { value: seq[i] } : cur ? { value: cur.target } : {}) }));
  main.innerHTML = `
    <form class="card" id="logform">
      <h2>${esc(step.name)}</h2>
      <div class="target">Doel: <b>${esc(targetText(step))}</b>${cur && step.phases.length > 1 ? ` <span class="muted">(fase ${phaseIndex(step) + 1}/${step.phases.length})</span>` : ''}</div>
      ${last ? `<div class="small muted">Vorige keer (${fmtDate(last.date)}): ${setSummary(step, last)}</div>` : ''}
      <label class="field"><span>Datum</span><input type="date" name="date" value="${today()}" required></label>
      <div class="warn" id="dup-warn" hidden></div>
      <div id="rows">${Array.from({ length: n }, (_, i) => rowHtml(i, prefill[i])).join('')}</div>
      <div class="row gap"><button type="button" class="btn ghost" data-action="add-set">+ Set</button>
        <button type="button" class="btn ghost" data-action="rm-set">− Set</button></div>
      ${supportsOf(step).includes('weight') ? '<p class="small muted">Kg: het gewicht dat je gebruikt (bij een machine) of extra gewicht bij lichaamsgewicht-oefeningen.</p>' : ''}
      ${supportsOf(step).includes('band') ? '<p class="small muted">Band 1 is de lichtste ondersteuning, Band 5 de zwaarste.</p>' : ''}
      <label class="field"><span>Notitie (optioneel)</span><input type="text" name="note" placeholder="Bijv. vorm voelde goed"></label>
      <button class="btn primary block" type="submit">Opslaan</button>
    </form>`;
  const rows = main.querySelector('#rows');
  main.querySelector('[data-action="add-set"]').onclick = () => {
    const lastRow = rows.lastElementChild;
    const prev = lastRow ? { ...readSupport(step, lastRow), value: lastRow.querySelector('[name=value]').value } : {};
    rows.insertAdjacentHTML('beforeend', rowHtml(rows.children.length, prev));
  };
  main.querySelector('[data-action="rm-set"]').onclick = () => { if (rows.children.length > 1) rows.lastElementChild.remove(); };
  // Waarschuwing als deze oefening op de gekozen dag al gelogd is.
  const dateInput = main.querySelector('[name=date]');
  const warn = main.querySelector('#dup-warn');
  const sameDay = () => logsFor(step.id).filter((l) => l.date === dateInput.value);
  const updateWarn = () => {
    const dup = sameDay();
    warn.hidden = !dup.length;
    if (dup.length) warn.innerHTML = `Let op: je hebt deze oefening al gelogd op ${fmtDate(dateInput.value)}${dup.length > 1 ? ` (${dup.length}×)` : ''}: ${dup.map((l) => setSummary(step, l)).join('; ')}. Opslaan voegt een extra log toe.`;
  };
  dateInput.addEventListener('input', updateWarn);
  dateInput.addEventListener('change', updateWarn);
  updateWarn();
  main.querySelector('#logform').onsubmit = async (e) => {
    e.preventDefault();
    if (sameDay().length && !confirm(`Deze oefening is al gelogd op ${fmtDate(dateInput.value)}. Toch een extra log opslaan?`)) return;
    const fd = new FormData(e.target);
    const sets = [...rows.querySelectorAll('[data-row]')].map((r) => ({
      value: Number(r.querySelector('[name=value]').value),
      ...readSupport(step, r),
    })).filter((s) => s.value > 0);
    if (!sets.length) { toast('Vul minstens één set in'); return; }
    const log = { id: uid(), stepId: step.id, date: fd.get('date'), sets, note: fd.get('note') || '', created: Date.now() };
    if (cur) log.phaseGoal = { sets: cur.sets, target: cur.target };
    await store.addLog(log);
    toast('Opgeslagen');
    returnTo(`#/step/${encodeURIComponent(step.id)}`);
  };
}

function viewSettings() {
  setChrome('Oefeningen', false, 'settings');
  const acct = !firebaseEnabled
    ? `<p class="muted">Firebase is nog niet gekoppeld. Vul <code>js/firebase-config.js</code> in om met Google in te loggen en je data te synchroniseren.</p>`
    : store.user
      ? `<p>Ingelogd als <b>${esc(store.user.name || store.user.email)}</b></p><button class="btn ghost" data-action="signout">Uitloggen</button>`
      : `<p class="muted">Log in om je data veilig in de cloud te bewaren en op meerdere apparaten te gebruiken. Wat je lokaal al hebt gelogd, gaat mee.</p><button class="btn primary" data-action="signin">Inloggen met Google</button>`;
  main.innerHTML = `
    <div class="card"><h3>Account</h3>${acct}</div>
    <div class="card"><h3>Doelen en ladders</h3>
      ${S().skills.map((sk) => `<a class="pick" href="#/edit/${esc(sk.id)}"><span>${esc(sk.name)}</span><span class="muted small">${sk.steps.length} stappen</span></a>`).join('')}
      ${(() => {
        const have = new Set(S().skills.map((x) => x.id));
        const missing = DEFAULT_SKILLS.filter((d) => !have.has(d.id));
        return missing.length ? `<div class="small muted mt">Standaarddoelen die je nog niet hebt:</div>${missing.map((d) => `
          <div class="pick"><span>${esc(d.name)}</span>
            <button class="btn ghost small-btn" data-action="add-default" data-id="${esc(d.id)}">+ Toevoegen</button></div>`).join('')}` : '';
      })()}
      <button class="btn ghost block mt" data-action="add-skill">+ Nieuw doel</button>
    </div>
    <div class="card"><h3>Data</h3>
      <div class="row gap wrap">
        <button class="btn ghost" data-action="export">Exporteren (JSON)</button>
        <label class="btn ghost">Importeren<input type="file" accept="application/json" id="import" hidden></label>
      </div>
      <button class="btn ghost block mt" data-action="reset-ladders">Standaardladders terugzetten</button>
      <p class="small muted">Terugzetten vervangt je ladders door de standaardversie. Je logs blijven bewaard.</p>
    </div>`;
  main.querySelector('#import').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data.skills)) throw new Error('Geen geldig bestand');
      if (!confirm('Alle huidige data vervangen door dit bestand?')) return;
      await store.replaceAll(data);
      toast('Geïmporteerd');
    } catch (err) { toast('Importeren mislukt: ' + err.message); }
  };
}

function viewEditSkill(skillId) {
  const sk = findSkill(skillId);
  if (!sk) return go('#/settings');
  setChrome('Ladder aanpassen', true, 'settings');
  const lv = levels(sk);
  main.innerHTML = `
    <form class="card" id="skillform">
      <label class="field"><span>Naam doel</span><input name="name" value="${esc(sk.name)}" required></label>
      <button class="btn block" type="submit">Naam opslaan</button>
    </form>
    <div class="card"><h3>Stappen</h3>
      ${sk.steps.map((s, i) => `
        <div class="edit-step" data-id="${esc(s.id)}">
          <a href="#/edit/${esc(sk.id)}/${esc(s.id)}"><b>${esc(s.name)}</b>${s.goal ? ' <span class="chip">Einddoel</span>' : ''}${s.support ? ' <span class="chip">Ondersteunend</span>' : ''}
            <div class="small muted">Niveau ${lv[s.id] + 1} · ${esc(phaseShort(s))}</div></a>
          <div class="row"><button class="icon" data-action="move" data-dir="-1" data-i="${i}" >Omhoog</button>
            <button class="icon" data-action="move" data-dir="1" data-i="${i}" >Omlaag</button></div>
        </div>`).join('')}
      <a class="btn ghost block mt" href="#/edit/${esc(sk.id)}/new">+ Stap toevoegen</a>
      <p class="small muted">Houd een stap ingedrukt om hem te verslepen. De volgorde bepaalt alleen de weergave (ook de volgorde in de boom), niet de voorwaarden.</p>
    </div>
    <button class="btn danger block" data-action="del-skill">Doel verwijderen</button>`;
  main.querySelector('#skillform').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    sk.name = fd.get('name');
    await store.setSkills(S().skills);
    toast('Opgeslagen');
  };
  // Nieuwe volgorde toepassen: lijst én (als die er is) de rijen van de boom.
  const applyOrder = async (ids) => {
    sk.steps.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    if (sk.layout?.rows) sk.layout.rows = sk.layout.rows.map((r) => [...r].sort((a, b) => ids.indexOf(a) - ids.indexOf(b)));
    await store.setSkills(S().skills);
    const y = window.scrollY; viewEditSkill(skillId); window.scrollTo(0, y);
  };
  main.querySelectorAll('[data-action="move"]').forEach((b) => b.onclick = async () => {
    const i = Number(b.dataset.i), j = i + Number(b.dataset.dir);
    if (j < 0 || j >= sk.steps.length) return;
    const ids = sk.steps.map((x) => x.id);
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await applyOrder(ids);
  });
  const list = main.querySelectorAll('.card')[1];
  enableLongPressDrag(list, '.edit-step', {
    onMove: (el, dx, dy) => { el.style.transform = `translateY(${dy}px)`; },
    onEnd: async (el, dx, dy) => {
      const items = [...list.querySelectorAll('.edit-step')];
      const mid = el.getBoundingClientRect().top + el.offsetHeight / 2; // al verschoven door transform
      el.style.transform = '';
      const rest = items.filter((x) => x !== el);
      const at = rest.filter((x) => { const r = x.getBoundingClientRect(); return r.top + r.height / 2 < mid; }).length;
      const ids = rest.map((x) => x.dataset.id);
      ids.splice(at, 0, el.dataset.id);
      await applyOrder(ids);
    },
  });
  main.querySelector('[data-action="del-skill"]').onclick = async () => {
    if (!confirm(`"${sk.name}" verwijderen? Gelogde trainingen blijven bewaard maar zijn niet meer zichtbaar.`)) return;
    await store.setSkills(S().skills.filter((x) => x.id !== sk.id));
    go('#/settings');
  };
}

function viewEditStep(skillId, stepId) {
  const sk = findSkill(skillId);
  if (!sk) return go('#/settings');
  const isNew = stepId === 'new';
  const step = isNew
    ? { id: uid(), name: '', type: 'reps', requires: [], phases: [], media: [], sources: [], description: '', rationale: '', basis: null }
    : sk.steps.find((s) => s.id === stepId);
  if (!step) return go(`#/edit/${skillId}`);
  setChrome(isNew ? 'Nieuwe stap' : 'Stap aanpassen', true, 'settings');
  // Stappen die van deze stap afhangen mogen geen voorwaarde worden (voorkomt cycli).
  const dependents = new Set();
  const walk = (id) => sk.steps.forEach((s) => { if ((s.requires || []).includes(id) && !dependents.has(s.id)) { dependents.add(s.id); walk(s.id); } });
  walk(step.id);
  const candidates = sk.steps.filter((s) => s.id !== step.id && !dependents.has(s.id));

  const phaseRow = (p = {}) => `<div class="phase-row" data-phase>
      <label><span>Sets</span><input type="number" min="1" inputmode="numeric" name="p-sets" value="${esc(p.sets ?? '')}"></label>
      <label><span class="unit-label">${step.type === 'hold' ? 'Sec' : 'Reps'}</span><input type="number" min="1" inputmode="numeric" name="p-target" value="${esc(p.target ?? '')}"></label>
      <label class="grow"><span>Label (optioneel)</span><input name="p-label" value="${esc(p.label || '')}" placeholder="bijv. lagere box"></label>
      <button type="button" class="icon" data-rm >Verwijder</button></div>`;
  const mediaRow = (m = {}) => `<div class="link-row" data-media>
      <input name="m-url" type="url" value="${esc(m.url || '')}" placeholder="https://… (YouTube, foto of video)">
      <input name="m-title" value="${esc(m.title || '')}" placeholder="Titel (optioneel)">
      <button type="button" class="icon" data-rm >Verwijder</button></div>`;
  const sourceRow = (x = {}) => `<div class="link-row" data-source>
      <input name="s-url" type="url" value="${esc(x.url || '')}" placeholder="https://…">
      <input name="s-title" value="${esc(x.title || '')}" placeholder="Wat zegt de bron?">
      <button type="button" class="icon" data-rm >Verwijder</button></div>`;

  main.innerHTML = `
    <form id="stepform">
      <div class="card">
        <label class="field"><span>Naam</span><input name="name" value="${esc(step.name)}" required></label>
        <label class="field"><span>Hoort bij doel</span><select name="skill">${S().skills.map((x) => `<option value="${esc(x.id)}" ${x.id === sk.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
        <label class="field"><span>Type</span><select name="type">
          <option value="reps" ${step.type === 'reps' ? 'selected' : ''}>Herhalingen</option>
          <option value="hold" ${step.type === 'hold' ? 'selected' : ''}>Houdtijd (sec)</option>
          <option value="ladder" ${step.type === 'ladder' ? 'selected' : ''}>Ladder (op en neer)</option></select></label>
        <label class="check"><input type="checkbox" name="perSide" ${step.perSide ? 'checked' : ''}> Per kant (links/rechts)</label>
        <label class="check"><input type="checkbox" name="goal" ${step.goal ? 'checked' : ''}> Dit is het einddoel</label>
        <label class="check"><input type="checkbox" name="support" ${step.support ? 'checked' : ''}> Ondersteunende oefening: traint spiergroepen voor dit doel, maar hoort niet bij de progressie (niet in de boom)</label>
        <label class="check"><input type="checkbox" name="assisted" ${step.assisted ? 'checked' : ''}> Hulp (band/steun) hoort bij deze oefening en telt mee voor het doel</label>
      </div>

      <div class="card"><h3>Ondersteuning en variabelen</h3>
        <p class="small muted">Wat wil je per set kunnen kiezen bij het loggen?</p>
        ${SUPPORT_TYPES.map((t) => `<label class="check"><input type="checkbox" name="sup" value="${t.id}" ${supportsOf(step).includes(t.id) ? 'checked' : ''}> ${esc(t.label)}</label>`).join('')}
        <label class="field"><span>Keuzes bij "Apparaat" (gescheiden door komma's)</span><input name="apparatus" value="${esc((step.apparatus || []).join(', '))}" placeholder="bijv. Stang, Ringen"></label>
      </div>

      <div class="card"><h3>Omschrijving &amp; cues</h3>
        <label class="field"><span>Hoe voer je de oefening uit? Plak hier gerust cues die je online vindt.</span>
          <textarea name="description" rows="6">${esc(step.description || '')}</textarea></label>
      </div>

      <div class="card"><h3>Voorbeeld (foto of video)</h3>
        <p class="small muted">YouTube-links worden in de app afgespeeld. Links naar een .jpg/.png/.mp4 worden direct getoond.</p>
        <div id="media-rows">${(step.media || []).map(mediaRow).join('')}</div>
        <button type="button" class="btn ghost" data-add="media">+ Link toevoegen</button>
      </div>

      <div class="card"><h3>Progressie (fases)</h3>
        <p class="small muted">Van makkelijk naar moeilijk. Je doel in de app is steeds de fase waarin je zit. Bij een ladder vul je bij "Reps" de top in; het aantal sets rekent de app zelf uit.</p>
        <div id="phase-rows">${(step.phases || []).map(phaseRow).join('')}</div>
        <button type="button" class="btn ghost" data-add="phase">+ Fase toevoegen</button>
      </div>

      <div class="card"><h3>Onderbouwing</h3>
        <label class="field"><span>Basis</span><select name="basis">
          <option value="" ${!step.basis ? 'selected' : ''}>Eigen keuze / onbekend</option>
          <option value="bron" ${step.basis === 'bron' ? 'selected' : ''}>Uit de bron</option>
          <option value="principe" ${step.basis === 'principe' ? 'selected' : ''}>Algemeen principe toegepast</option>
          <option value="schema" ${step.basis === 'schema' ? 'selected' : ''}>Uit je eigen schema</option></select></label>
        <label class="field"><span>Toelichting</span><textarea name="rationale" rows="3">${esc(step.rationale || '')}</textarea></label>
        <div class="small muted">Bronnen</div>
        <div id="source-rows">${(step.sources || []).map(sourceRow).join('')}</div>
        <button type="button" class="btn ghost" data-add="source">+ Bron toevoegen</button>
      </div>

      <div class="card"><fieldset><legend>Bouwt voort op</legend>
        ${candidates.length ? candidates.map((c) => `<label class="check"><input type="checkbox" name="req" value="${esc(c.id)}" ${(step.requires || []).includes(c.id) ? 'checked' : ''}> ${esc(c.name)}</label>`).join('') : '<p class="muted small">Geen andere stappen.</p>'}
      </fieldset></div>

      <button class="btn primary block" type="submit">Opslaan</button>
      ${isNew ? '' : '<button class="btn danger block mt" type="button" data-action="del-step">Stap verwijderen</button>'}
    </form>`;
  const form = main.querySelector('#stepform');
  const adders = { media: ['#media-rows', mediaRow], phase: ['#phase-rows', phaseRow], source: ['#source-rows', sourceRow] };
  form.addEventListener('click', (e) => {
    const add = e.target.closest('[data-add]');
    if (add) {
      const [sel, fn] = adders[add.dataset.add];
      const wrap = form.querySelector(sel);
      let init = {};
      if (add.dataset.add === 'phase' && wrap.lastElementChild) {
        // Nieuwe fase: zelfde sets, doel iets hoger dan de vorige.
        const r = wrap.lastElementChild;
        init = { sets: r.querySelector('[name=p-sets]').value, target: (Number(r.querySelector('[name=p-target]').value) || 0) + (form.type.value === 'hold' ? 5 : 1) };
      }
      wrap.insertAdjacentHTML('beforeend', fn(init));
    }
    const rm = e.target.closest('[data-rm]');
    if (rm) rm.parentElement.remove();
  });
  form.type.addEventListener('change', () => form.querySelectorAll('.unit-label').forEach((x) => { x.textContent = form.type.value === 'hold' ? 'Sec' : 'Reps'; }));
  form.onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const val = (el, n) => el.querySelector(`[name=${n}]`).value.trim();
    const phases = [...form.querySelectorAll('[data-phase]')].map((r) => {
      const p = { sets: Number(val(r, 'p-sets')), target: Number(val(r, 'p-target')) };
      const label = val(r, 'p-label');
      if (label) p.label = label;
      return p;
    }).map((p) => (fd.get('type') === 'ladder' ? { ...p, sets: 2 * p.target - 1 } : p))
      .filter((p) => p.sets > 0 && p.target > 0);
    const media = [...form.querySelectorAll('[data-media]')].map((r) => ({ url: val(r, 'm-url'), title: val(r, 'm-title') })).filter((m) => m.url);
    const sources = [...form.querySelectorAll('[data-source]')].map((r) => ({ url: val(r, 's-url'), title: val(r, 's-title') })).filter((x) => x.url);
    Object.assign(step, {
      name: fd.get('name'), type: fd.get('type'), perSide: fd.get('perSide') === 'on', goal: fd.get('goal') === 'on', assisted: fd.get('assisted') === 'on', support: fd.get('support') === 'on',
      description: fd.get('description'), rationale: fd.get('rationale'), basis: fd.get('basis') || null,
      phases, media, sources, requires: fd.getAll('req'),
      supports: fd.getAll('sup'), apparatus: String(fd.get('apparatus') || '').split(',').map((x) => x.trim()).filter(Boolean),
    });
    const target = findSkill(fd.get('skill')) || sk;
    if (isNew) target.steps.push(step);
    else if (target !== sk) {
      // Verplaatsen naar een ander doel: voorwaarden over doelen heen kunnen niet.
      sk.steps = sk.steps.filter((x) => x.id !== step.id);
      sk.steps.forEach((x) => { x.requires = (x.requires || []).filter((r) => r !== step.id); });
      step.requires = [];
      target.steps.push(step);
    }
    // Houd de huidige fase binnen het bereik.
    if (S().phase[step.id] >= phases.length) S().phase[step.id] = Math.max(0, phases.length - 1);
    await store.setSkills(S().skills);
    toast('Opgeslagen');
    history.back();
  };
  const del = form.querySelector('[data-action="del-step"]');
  if (del) del.onclick = async () => {
    if (!confirm(`"${step.name}" verwijderen?`)) return;
    sk.steps = sk.steps.filter((s) => s.id !== step.id);
    sk.steps.forEach((s) => { s.requires = (s.requires || []).filter((r) => r !== step.id); });
    await store.setSkills(S().skills);
    go(`#/edit/${encodeURIComponent(sk.id)}`);
  };
}


// ---------- trainingsschema ----------
const nf = (n) => (Math.round(n * 10) / 10).toLocaleString('nl-NL', { maximumFractionDigits: 1 });
const ACTUAL_WEEKS = 4;

// ---- tijdsinschatting ----
// Schatting per oefening: sets × (werktijd + rust). Werktijd: ±3 s per herhaling, of de houdtijd;
// "falen" telt als ±10 herhalingen; "per been/kant/enkel" telt dubbel. Zelf in te stellen per oefening.
const SEC_PER_REP = 3;
const nums = (txt) => (String(txt).replace(/,/g, '.').match(/\d+(\.\d+)?/g) || []).map(Number);
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
function restSeconds(txt) {
  const t = String(txt || '').toLowerCase();
  const n = mean(nums(t));
  if (!n) return 0;
  return /min/.test(t) ? n * 60 : n; // "2–3 min" → 150 s, "90 sec" → 90 s
}
function estimateSeconds(item) {
  const reps = String(item.reps || '').toLowerCase();
  const seqNums = nums(reps);
  if (/^\s*\d+(\s*[-–]\s*\d+){2,}\s*$/.test(reps)) { // ladder, bijv. 1-2-3-4-3-2-1
    return seqNums.reduce((a, b) => a + b, 0) * SEC_PER_REP + seqNums.length * restSeconds(item.rest);
  }
  const both = /per (been|kant|enkel|arm|zijde)/.test(reps) ? 2 : 1;
  const n = mean(nums(reps));
  if (/min/.test(reps) && !item.sets) return n * 60; // bijv. vrije handstand 20 min
  let work;
  if (/falen/.test(reps)) work = 10 * SEC_PER_REP;
  else if (/(sec|\bs\b)/.test(reps)) work = n;
  else if (/min/.test(reps)) work = n * 60;
  else work = n * SEC_PER_REP;
  work *= both;
  const sets = Number(item.sets) || 1;
  return sets * work + (item.sets ? sets * restSeconds(item.rest) : 0);
}
const itemMinutes = (item) => (item.minutes != null && item.minutes !== '' ? Number(item.minutes) : Math.max(1, Math.round(estimateSeconds(item) / 60 * 2) / 2));
const isEstimate = (item) => item.minutes == null || item.minutes === '';
const fmtMin = (m) => `${nf(m)} min`;
const dayMinutes = (d) => d.items.reduce((t, i) => t + itemMinutes(i), 0);

// Welke oefeningen passen binnen een tijdsbudget? Eerst kern (in volgorde), dan extra.
function fitToBudget(items, budget) {
  if (!budget) return new Set(items.map((_, i) => i));
  const keep = new Set();
  let used = 0;
  for (const prio of ['kern', 'extra']) {
    items.forEach((it, i) => {
      if ((it.priority || 'kern') !== prio) return;
      const m = itemMinutes(it);
      if (used + m <= budget) { keep.add(i); used += m; }
    });
  }
  return keep;
}
const budgets = {}; // tijdsbudget per dag (alleen deze sessie)
let pulseDay = null; // gekozen dag in de Pulse-weergave
const BUDGET_OPTIONS = [0, 90, 75, 60, 45, 30, 20];

// Waar hoort een schema-onderdeel bij? -> { goal, key, label }
function itemTarget(item) {
  const [kind, id] = String(item.link || '').split(':');
  if (kind === 'step') {
    const f = findStep(id);
    if (f) return { goal: f.skill.id, key: `step:${id}`, label: f.step.name, step: f.step };
  }
  if (kind === 'goal' && findSkill(id)) return { goal: id, key: `name:${item.name.trim().toLowerCase()}`, label: item.name };
  return { goal: 'overig', key: `name:${item.name.trim().toLowerCase()}`, label: item.name };
}
const goalName = (id) => (id === 'overig' ? 'Overig (aanvullend)' : (findSkill(id) || {}).name || id);

function linkOptions(selected) {
  const opt = (v, t) => `<option value="${esc(v)}" ${v === selected ? 'selected' : ''}>${esc(t)}</option>`;
  return opt('', 'Overig / aanvullend') + S().skills.map((sk) => `<optgroup label="${esc(sk.name)}">
      ${opt(`goal:${sk.id}`, `${sk.name} (algemeen)`)}
      ${sk.steps.map((st) => opt(`step:${st.id}`, st.name)).join('')}</optgroup>`).join('');
}

// Geplande belasting per week uit het schema, en werkelijke uit logs + afgevinkte trainingen.
function workload() {
  const sch = S().schedule;
  const goals = new Map();
  const g = (id) => {
    if (!goals.has(id)) goals.set(id, { id, plan: { days: new Set(), sets: 0, min: 0 }, act: { dates: new Set(), sets: 0 }, parts: new Map() });
    return goals.get(id);
  };
  const part = (G, key, label) => {
    if (!G.parts.has(key)) G.parts.set(key, { key, label, names: new Set(), plan: { days: new Set(), sets: 0, min: 0 }, act: { dates: new Set(), sets: 0 } });
    return G.parts.get(key);
  };
  for (const d of sch?.days || []) {
    for (const item of d.items) {
      const t = itemTarget(item);
      const G = g(t.goal), P = part(G, t.key, t.label);
      P.names.add(item.name);
      G.plan.days.add(d.id); P.plan.days.add(d.id);
      G.plan.sets += Number(item.sets) || 0; P.plan.sets += Number(item.sets) || 0;
      G.plan.min += itemMinutes(item); P.plan.min += itemMinutes(item);
    }
  }
  const since = new Date(Date.now() - ACTUAL_WEEKS * 7 * 86400000).toISOString().slice(0, 10);
  const logged = new Set();
  for (const l of S().logs) {
    if (l.date < since) continue;
    const f = findStep(l.stepId);
    if (!f) continue;
    const G = g(f.skill.id), P = part(G, `step:${f.step.id}`, f.step.name);
    G.act.dates.add(l.date); P.act.dates.add(l.date);
    G.act.sets += l.sets.length; P.act.sets += l.sets.length;
    logged.add(`${l.date}|step:${f.step.id}`);
  }
  for (const se of S().sessions || []) {
    if (se.date < since) continue;
    const d = (sch?.days || []).find((x) => x.id === se.day);
    if (!d) continue;
    for (const item of d.items) {
      const t = itemTarget(item);
      if (logged.has(`${se.date}|${t.key}`)) continue; // gelogde sets gaan voor
      const G = g(t.goal), P = part(G, t.key, t.label);
      G.act.dates.add(se.date); P.act.dates.add(se.date);
      G.act.sets += Number(item.sets) || 0; P.act.sets += Number(item.sets) || 0;
    }
  }
  const order = [...S().skills.map((x) => x.id), 'overig'];
  return [...goals.values()].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
}

// Welke schemadag is het vandaag? Anders de eerstvolgende dag in de week.
const WEEKDAYS = ['maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag', 'zondag'];
function todayDayId(sch) {
  const days = sch?.days || [];
  if (!days.length) return null;
  const now = (new Date().getDay() + 6) % 7; // 0 = maandag
  let best = null, bestDist = 8;
  for (const d of days) {
    const i = WEEKDAYS.indexOf(String(d.day).trim().toLowerCase());
    if (i < 0) continue;
    const dist = (i - now + 7) % 7;
    if (dist < bestDist) { best = d.id; bestDist = dist; }
  }
  return best;
}
// Datum van een schemadag in de huidige week (ma t/m zo).
function dateOfDay(d) {
  const i = WEEKDAYS.indexOf(String(d.day).trim().toLowerCase());
  if (i < 0) return null;
  const now = new Date();
  const monday = new Date(now); monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  const x = new Date(monday); x.setDate(monday.getDate() + i);
  return x.toLocaleDateString('sv-SE');
}
const loggedOn = (stepId, date) => S().logs.some((l) => l.stepId === stepId && l.date === date);

function scrollToToday() {
  if (V() === 'pulse') return; // Pulse toont al één dag: vandaag
  const id = todayDayId(S().schedule);
  const el = id && document.getElementById(`day-${id}`);
  if (!el) return;
  const top = el.getBoundingClientRect().top + window.scrollY - (document.querySelector('.topbar')?.offsetHeight || 0) - (V() === 'paper' ? (document.querySelector('.tabbar')?.offsetHeight || 0) : 0) - 8;
  window.scrollTo(0, Math.max(0, top));
}

function viewSchedule() {
  setChrome('Schema', false, 'schema');
  const sch = S().schedule;
  if (!sch) {
    main.innerHTML = `
      <div class="card">
        <h2>Nog geen schema</h2>
        <p class="muted">Leg je weekschema vast om te zien hoe vaak je elk hoofddoel traint.</p>
        <button class="btn primary block" data-action="load-template">Laad ${esc(SCHEDULE_TEMPLATE.name)}</button>
        <button class="btn ghost block mt" data-action="empty-schedule">Leeg schema starten</button>
      </div>`;
    return;
  }
  const t = today();
  const todayId = todayDayId(sch);
  const dayCards = sch.days.map((d) => {
    const budget = budgets[d.id] || 0;
    const keep = fitToBudget(d.items, budget);
    const total = dayMinutes(d);
    const kept = d.items.reduce((t, it, i) => t + (keep.has(i) ? itemMinutes(it) : 0), 0);
    const cut = d.items.filter((_, i) => !keep.has(i));
    const done = (S().sessions || []).filter((x) => x.day === d.id).map((x) => x.date).sort();
    const doneToday = done.includes(t);
    const last = done.filter((x) => x !== t).slice(-1)[0];
    const dDate = dateOfDay(d);
    return `
    <section class="card day${d.id === todayId ? ' today' : ''}" id="day-${esc(d.id)}">
      <div class="day-head">
        <div><div class="eyebrow">${esc(d.day)}${dDate ? ` ${fmtDate(dDate)}` : ''}${d.id === todayId ? ' · vandaag' : ''}</div><h2>${esc(d.title)}</h2>${d.focus ? `<div class="muted">${esc(d.focus)}</div>` : ''}</div>
        <div class="day-time"><div class="time-big">${fmtMin(budget ? kept : total)}</div><a class="link-btn" href="#/schema/dag/${esc(d.id)}">Bewerk</a></div>
      </div>
      <label class="budget"><span>Tijd beschikbaar</span>
        <select data-budget="${esc(d.id)}">${BUDGET_OPTIONS.map((b) => `<option value="${b}" ${b === budget ? 'selected' : ''}>${b ? `${b} min` : `Volledig (${fmtMin(total)})`}</option>`).join('')}</select></label>
      ${budget ? `<div class="budget-note">${cut.length ? `Laat vallen: ${cut.map((x) => esc(x.name)).join(', ')}. Dat scheelt ${fmtMin(total - kept)}.` : 'Alles past binnen deze tijd.'}</div>` : ''}
      <table class="sched">
        <thead><tr><th>Oefening</th><th>Sets × reps</th><th>Rust</th><th class="num">Min</th></tr></thead>
        <tbody>${d.items.map((it, idx) => {
          const tg = itemTarget(it);
          const logged = tg.step && dDate && loggedOn(tg.step.id, dDate);
          const name = (tg.step ? `<a href="#/step/${esc(tg.step.id)}">${esc(it.name)}</a>` : esc(it.name)) + (logged ? ' <span class="chip ok logged">Gelogd</span>' : '');
          const phase = tg.step && (tg.step.phases || []).length ? `<div class="small muted">Fase ${phaseIndex(tg.step) + 1}/${tg.step.phases.length}: ${esc(targetText(tg.step))}</div>` : '';
          return `<tr class="${keep.has(idx) ? '' : 'cut'}"><td>${name}${phase}<div class="small goal-tag">${esc(goalName(tg.goal))}${(it.priority || 'kern') === 'extra' ? ' · extra' : ''}</div></td>
            <td>${it.sets ? `${esc(it.sets)}× ` : ''}${esc(it.reps)}</td><td>${esc(it.rest || '')}</td>
            <td class="num">${isEstimate(it) ? '±' : ''}${nf(itemMinutes(it))}</td></tr>`;
        }).join('')}</tbody>
      </table>
      <div class="day-foot">
        <button class="btn ${doneToday ? 'ghost' : 'primary'}" data-action="session" data-day="${esc(d.id)}">${doneToday ? 'Afgevinkt vandaag · ongedaan maken' : 'Vandaag gedaan'}</button>
        ${last ? `<span class="small muted">Vorige keer: ${fmtDate(last)}</span>` : ''}
      </div>
    </section>`;
  });
  let days = dayCards.join('');
  if (V() === 'pulse' && sch.days.length) {
    // Pulse: één dag tegelijk, met een dagkiezer.
    if (!sch.days.some((d) => d.id === pulseDay)) pulseDay = todayId || sch.days[0].id;
    const idx = sch.days.findIndex((d) => d.id === pulseDay);
    days = `<div class="daypick">${sch.days.map((d) => `<button data-pick="${esc(d.id)}" aria-pressed="${d.id === pulseDay}">${esc(d.day.slice(0, 2))} · ${esc(d.title || d.day)}<small>${fmtMin(dayMinutes(d))}</small></button>`).join('')}</div>${dayCards[idx]}`;
  }

  const wl = workload();
  const goalsHtml = wl.map((G) => `
    <div class="load-goal">
      <div class="load-head"><h3>${esc(goalName(G.id))}</h3></div>
      <div class="load-nums">
        <div><div class="eyebrow">Gepland</div><b>${G.plan.days.size}×</b> per week<br><b>${G.plan.sets}</b> sets · <b>${nf(G.plan.min)}</b> min</div>
        <div><div class="eyebrow">Werkelijk</div><b>${nf(G.act.dates.size / ACTUAL_WEEKS)}×</b> per week<br><b>${nf(G.act.sets / ACTUAL_WEEKS)}</b> sets</div>
      </div>
      <table class="load-table">
        <thead><tr><th>Onderdeel</th><th>Gepland</th><th>Werkelijk</th></tr></thead>
        <tbody>${[...G.parts.values()].map((P) => {
          const variants = [...P.names].filter((n) => n !== P.label);
          return `<tr><td>${esc(P.label)}${variants.length ? `<div class="small muted">${variants.map(esc).join(', ')}</div>` : ''}</td>
            <td class="nowrap">${P.plan.days.size ? `<b>${P.plan.days.size}×</b>/wk<div class="small muted">${[P.plan.sets ? `${P.plan.sets} sets` : '', fmtMin(P.plan.min)].filter(Boolean).join(' · ')}</div>` : '<span class="muted">—</span>'}</td>
            <td class="nowrap">${P.act.dates.size ? `<b>${nf(P.act.dates.size / ACTUAL_WEEKS)}×</b>/wk${P.act.sets ? `<div class="small muted">${nf(P.act.sets / ACTUAL_WEEKS)} sets</div>` : ''}` : '<span class="muted">—</span>'}</td></tr>`;
        }).join('')}</tbody>
      </table>
    </div>`).join('');

  main.innerHTML = `
    <div class="hero"><div class="eyebrow">${esc(sch.name || 'Weekschema')}</div><h1 class="display">Jouw week</h1></div>
    ${days}
    <button class="btn ghost block" data-action="add-day">+ Dag toevoegen</button>
    <div class="hero mt-lg"><h1 class="display">Tijd per week</h1>
      <p class="muted">Totaal ${fmtMin(sch.days.reduce((t, d) => t + dayMinutes(d), 0))} per week. De schatting rekent met sets × (werktijd + rust), en ±${SEC_PER_REP} s per herhaling. Pas per oefening de duur aan als die afwijkt.</p></div>
    <div class="card">${wl.map((G) => {
      const tot = sch.days.reduce((t, d) => t + dayMinutes(d), 0) || 1;
      return `<div class="time-row"><span>${esc(goalName(G.id))}</span><span class="time-val">${fmtMin(G.plan.min)}</span>
        <div class="time-bar"><span style="width:${(G.plan.min / tot) * 100}%"></span></div></div>`;
    }).join('')}</div>
    <div class="hero mt-lg"><h1 class="display">Belasting per doel</h1>
      <p class="muted">Gepland volgens je schema, per week. Werkelijk is het gemiddelde per week over de laatste ${ACTUAL_WEEKS} weken. Daarvoor tellen je gelogde trainingen en de dagen die je hebt afgevinkt; gelogde sets gaan voor de geplande sets van die dag.</p></div>
    <div class="card">${goalsHtml || '<p class="muted">Nog geen oefeningen in je schema.</p>'}</div>
    <button class="btn ghost block" data-action="clear-schedule">Schema verwijderen</button>`;
  main.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => { pulseDay = b.dataset.pick; const y = window.scrollY; viewSchedule(); window.scrollTo(0, y); }));
  main.querySelectorAll('[data-budget]').forEach((sel) => sel.addEventListener('change', () => {
    budgets[sel.dataset.budget] = Number(sel.value);
    const y = window.scrollY;
    viewSchedule();
    window.scrollTo(0, y);
  }));
}

function viewEditDay(dayId) {
  const sch = S().schedule;
  const d = sch?.days.find((x) => x.id === dayId);
  if (!d) return go('#/schema');
  setChrome('Dag bewerken', true, 'schema');
  const row = (it = {}) => `<div class="item-row" data-item>
      <label class="span2"><span>Oefening</span><input name="i-name" value="${esc(it.name || '')}" placeholder="bijv. Tuck front lever hold"></label>
      <label><span>Sets</span><input name="i-sets" type="number" min="0" inputmode="numeric" value="${esc(it.sets ?? '')}" placeholder="—"></label>
      <label><span>Reps / tijd</span><input name="i-reps" value="${esc(it.reps || '')}" placeholder="8–12, 30 sec, falen"></label>
      <label><span>Rust</span><input name="i-rest" value="${esc(it.rest || '')}" placeholder="2 min"></label>
      <label><span>Min</span><input name="i-min" type="number" min="0" step="0.5" inputmode="decimal" value="${esc(it.minutes ?? '')}" placeholder="±${it.name ? nf(itemMinutes({ ...it, minutes: null })) : ''}"></label>
      <label class="span-rest"><span>Prioriteit</span><select name="i-prio">
        <option value="kern" ${(it.priority || 'kern') === 'kern' ? 'selected' : ''}>Kern</option>
        <option value="extra" ${it.priority === 'extra' ? 'selected' : ''}>Extra (valt eerst af)</option></select></label>
      <label class="span2"><span>Hoort bij</span><select name="i-link">${linkOptions(it.link || '')}</select></label>
      <div class="row gap span2"><button type="button" class="link-btn" data-move="-1">Omhoog</button><button type="button" class="link-btn" data-move="1">Omlaag</button><button type="button" class="link-btn danger-text" data-rm>Verwijder</button></div>
    </div>`;
  main.innerHTML = `
    <form id="dayform">
      <div class="card">
        <label class="field"><span>Dag</span><input name="day" value="${esc(d.day)}" required></label>
        <label class="field"><span>Titel</span><input name="title" value="${esc(d.title)}" placeholder="bijv. Push 1"></label>
        <label class="field"><span>Focus</span><input name="focus" value="${esc(d.focus || '')}" placeholder="bijv. Handstand en verticale push"></label>
      </div>
      <div class="card"><h3>Oefeningen</h3>
        <p class="small muted">Koppel een oefening aan een stap of hoofddoel. Dan telt hij mee in het overzicht en zie je je huidige fase. Laat "Min" leeg voor een schatting. Oefeningen op "Extra" vallen als eerste af als je minder tijd hebt.</p>
        <div id="items">${d.items.map(row).join('')}</div>
        <button type="button" class="btn ghost block" data-add-item>+ Oefening toevoegen</button>
      </div>
      <button class="btn primary block" type="submit">Opslaan</button>
      <button class="btn danger block mt" type="button" data-del-day>Dag verwijderen</button>
    </form>`;
  const form = main.querySelector('#dayform');
  const items = form.querySelector('#items');
  form.addEventListener('click', (e) => {
    if (e.target.closest('[data-add-item]')) items.insertAdjacentHTML('beforeend', row());
    const rm = e.target.closest('[data-rm]');
    if (rm) rm.closest('[data-item]').remove();
    const mv = e.target.closest('[data-move]');
    if (mv) {
      const el = mv.closest('[data-item]');
      if (mv.dataset.move === '-1' && el.previousElementSibling) el.parentNode.insertBefore(el, el.previousElementSibling);
      if (mv.dataset.move === '1' && el.nextElementSibling) el.parentNode.insertBefore(el.nextElementSibling, el);
    }
  });
  form.querySelector('[data-del-day]').onclick = async () => {
    if (!confirm(`"${d.day}" verwijderen uit je schema?`)) return;
    sch.days = sch.days.filter((x) => x.id !== d.id);
    await store.setSchedule(sch);
    returnTo('#/schema');
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const v = (el, n) => el.querySelector(`[name=${n}]`).value.trim();
    Object.assign(d, {
      day: fd.get('day'), title: fd.get('title'), focus: fd.get('focus'),
      items: [...items.querySelectorAll('[data-item]')].map((r) => ({
        name: v(r, 'i-name'), sets: v(r, 'i-sets') === '' ? null : Number(v(r, 'i-sets')), reps: v(r, 'i-reps'), rest: v(r, 'i-rest'), link: v(r, 'i-link'),
        minutes: v(r, 'i-min') === '' ? null : Number(v(r, 'i-min')), priority: v(r, 'i-prio'),
      })).filter((x) => x.name),
    });
    await store.setSchedule(sch);
    toast('Opgeslagen');
    returnTo('#/schema');
  };
}

// ---------- globale acties ----------
main.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const act = el.dataset.action;
  if (act === 'toggle-done') { await store.toggleDone(el.dataset.id); render(); }
  else if (act === 'load-template') {
    const sch = JSON.parse(JSON.stringify(SCHEDULE_TEMPLATE));
    sch.days.forEach((d) => { d.id = uid(); });
    // Doelen die het schema gebruikt maar nog ontbreken, toevoegen.
    const needed = new Set(sch.days.flatMap((d) => d.items.map((i) => i.link.split(':')[0] === 'step'
      ? (DEFAULT_SKILLS.find((sk) => sk.steps.some((st) => st.id === i.link.slice(5))) || {}).id
      : i.link.split(':')[0] === 'goal' ? i.link.slice(5) : null)).filter(Boolean));
    const have = new Set(S().skills.map((x) => x.id));
    const add = DEFAULT_SKILLS.filter((d) => needed.has(d.id) && !have.has(d.id));
    if (add.length) await store.setSkills([...S().skills, ...JSON.parse(JSON.stringify(add))]);
    await store.setSchedule(sch);
    if (add.length) toast(`Schema geladen, ${add.map((x) => x.name).join(', ')} toegevoegd`);
    render();
  } else if (act === 'empty-schedule') {
    await store.setSchedule({ name: 'Weekschema', days: [] });
    render();
  } else if (act === 'add-day') {
    const sch = S().schedule;
    const d = { id: uid(), day: 'Nieuwe dag', title: '', focus: '', items: [] };
    sch.days.push(d);
    await store.setSchedule(sch);
    go(`#/schema/dag/${encodeURIComponent(d.id)}`);
  } else if (act === 'clear-schedule') {
    if (!confirm('Je hele schema verwijderen? Afgevinkte trainingen blijven bewaard.')) return;
    await store.setSchedule(null);
    render();
  } else if (act === 'session') {
    await store.toggleSession(today(), el.dataset.day);
    render();
  }
  else if (act === 'reset-layout') {
    const sk = findSkill(route()[1]);
    if (sk) { delete sk.layout; await store.setSkills(S().skills); render(); }
  }
  else if (act === 'phase') { await store.setPhase(el.dataset.id, Number(el.dataset.to)); render(); }
  else if (act === 'del-log') { if (confirm('Deze training verwijderen?')) { await store.deleteLog(el.dataset.id); render(); } }
  else if (act === 'signin') store.signIn();
  else if (act === 'signout') store.signOut();
  else if (act === 'add-skill') {
    const name = prompt('Naam van het nieuwe doel (bijv. Front lever)');
    if (!name) return;
    const sk = { id: uid(), name, steps: [] };
    await store.setSkills([...S().skills, sk]);
    go(`#/edit/${encodeURIComponent(sk.id)}`);
  } else if (act === 'add-default') {
    const d = DEFAULT_SKILLS.find((x) => x.id === el.dataset.id);
    if (!d || S().skills.some((x) => x.id === d.id)) return;
    await store.setSkills([...S().skills, JSON.parse(JSON.stringify(d))]);
    toast(`${d.name} toegevoegd`);
    render();
  } else if (act === 'export') {
    const blob = new Blob([JSON.stringify(S(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `calisthenics-tracker-${today()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } else if (act === 'reset-ladders') {
    if (!confirm('Ladders vervangen door de standaardversie? Logs blijven bewaard.')) return;
    await store.setSkills(JSON.parse(JSON.stringify(DEFAULT_SKILLS)));
    toast('Standaardladders teruggezet');
  }
});

let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

// Alleen opnieuw tekenen bij externe wijzigingen (login/sync), niet midden in een formulier.
store.onChange(() => {
  const [v, a] = route();
  if (!['log', 'edit'].includes(v) && !(v === 'schema' && a === 'dag')) render();
});

render();
store.initFirebase();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}

// Voor testen in de console.
window.__ct = { store, emptyState };
