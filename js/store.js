// Opslaglaag. Werkt altijd lokaal (localStorage); als Firebase is
// geconfigureerd en de gebruiker is ingelogd, wordt Firestore de bron.
//
// Firestore-structuur:
//   users/{uid}                 { skills, done, phase, schedule, sessions, seen, updatedAt }
//   users/{uid}/logs/{logId}    { date, stepId, sets, note }

import { firebaseConfig } from './firebase-config.js';
import { DEFAULT_SKILLS, ADDED_STEPS } from './defaults.js';

const LOCAL_KEY = 'calisthenics-tracker-v1';
const FB_VERSION = '10.12.2';
const fbUrl = (m) => `https://www.gstatic.com/firebasejs/${FB_VERSION}/firebase-${m}.js`;

export const firebaseEnabled = Boolean(firebaseConfig.apiKey);

const clone = (o) => JSON.parse(JSON.stringify(o));

export function emptyState() {
  return { skills: clone(DEFAULT_SKILLS), done: {}, phase: {}, schedule: null, sessions: [], seen: ADDED_STEPS.map((a) => a.step), logs: [] };
}

// Brengt oudere data naar het huidige model: fases, media, omschrijving en onderbouwing.
const DEFAULT_STEPS = Object.fromEntries(DEFAULT_SKILLS.flatMap((sk) => sk.steps.map((st) => [st.id, st])));
export function migrate(state) {
  const s = {
    skills: state.skills || clone(DEFAULT_SKILLS), done: state.done || {}, phase: state.phase || {},
    schedule: state.schedule || null, sessions: state.sessions || [], seen: state.seen || [], logs: state.logs || [],
  };
  // Later toegevoegde standaardstappen eenmalig invoegen.
  for (const a of ADDED_STEPS) {
    if (s.seen.includes(a.step)) continue;
    s.seen.push(a.step);
    const sk = s.skills.find((x) => x.id === a.skill);
    if (!sk || sk.steps.some((x) => x.id === a.step)) continue;
    const d = DEFAULT_STEPS[a.step];
    const at = sk.steps.findIndex((x) => x.id === a.before);
    sk.steps.splice(at < 0 ? sk.steps.length : at, 0, clone(d));
    const before = sk.steps.find((x) => x.id === a.before);
    if (a.require !== false && before && !(before.requires || []).includes(a.step)) before.requires = [...(before.requires || []), a.step];
    // Schema-oefeningen met dezelfde naam koppelen aan de nieuwe stap (alleen als ze nog nergens of aan het hoofddoel hingen).
    for (const d of s.schedule?.days || []) for (const it of d.items) {
      if ((a.names || []).includes(String(it.name).trim().toLowerCase()) && (!it.link || it.link === `goal:${a.skill}`)) it.link = `step:${a.step}`;
    }
  }
  for (const sk of s.skills) delete sk.emoji;
  for (const sk of s.skills) {
    for (const st of sk.steps) {
      if (st.notes && !st.description) st.description = st.notes;
      delete st.notes;
      if (!Array.isArray(st.phases)) {
        const d = DEFAULT_STEPS[st.id];
        if (d) {
          Object.assign(st, clone({ phases: d.phases, basis: d.basis, rationale: d.rationale, sources: d.sources, media: d.media }));
          if (!st.description) st.description = d.description;
        } else {
          st.phases = st.sets && st.target ? [{ sets: st.sets, target: st.target }] : [];
        }
      }
      if (st.assisted === undefined && DEFAULT_STEPS[st.id]?.assisted) st.assisted = true;
      if (st.support === undefined && DEFAULT_STEPS[st.id]?.support) { st.support = true; st.requires = []; }
      if (st.supports === undefined) {
        const d = DEFAULT_STEPS[st.id];
        st.supports = d?.supports ? [...d.supports] : [];
        if (d?.apparatus) st.apparatus = [...d.apparatus];
      }
      delete st.sets; delete st.target;
      st.media = st.media || [];
      st.sources = st.sources || [];
    }
  }
  return s;
}

function loadLocal() {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (raw) {
      return migrate(JSON.parse(raw));
    }
  } catch (e) { console.warn('Lokale data niet leesbaar', e); }
  return emptyState();
}

function saveLocal(state) {
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(state)); }
  catch (e) { console.warn('Lokaal opslaan mislukt', e); }
}

export class Store {
  constructor() {
    this.state = loadLocal();
    this.user = null;
    this.listeners = new Set();
    this.fb = null;
  }

  onChange(fn) { this.listeners.add(fn); }
  emit() { this.listeners.forEach((fn) => fn(this.state, this.user)); }

  // ---------- Firebase ----------
  async initFirebase() {
    if (!firebaseEnabled) return;
    try {
      const [{ initializeApp }, auth, fs] = await Promise.all([
        import(fbUrl('app')), import(fbUrl('auth')), import(fbUrl('firestore')),
      ]);
      const app = initializeApp(firebaseConfig);
      const a = auth.getAuth(app);
      const db = fs.getFirestore(app);
      this.fb = { auth, fs, a, db };
      auth.getRedirectResult(a).catch(() => {});
      auth.onAuthStateChanged(a, (u) => this.handleUser(u));
    } catch (e) {
      console.warn('Firebase kon niet laden, lokaal verder', e);
    }
  }

  async signIn() {
    if (!this.fb) return;
    const { auth, a } = this.fb;
    const provider = new auth.GoogleAuthProvider();
    try {
      await auth.signInWithPopup(a, provider);
    } catch (e) {
      // Popups werken niet altijd in een geïnstalleerde PWA: val terug op redirect.
      await auth.signInWithRedirect(a, provider);
    }
  }

  async signOut() {
    if (!this.fb) return;
    await this.fb.auth.signOut(this.fb.a);
  }

  async handleUser(u) {
    this.user = u ? { uid: u.uid, name: u.displayName, email: u.email } : null;
    if (!u) { this.state = loadLocal(); this.emit(); return; }
    const { fs, db } = this.fb;
    const userRef = fs.doc(db, 'users', u.uid);
    const snap = await fs.getDoc(userRef);
    if (!snap.exists()) {
      // Eerste login: neem lokale data mee naar de cloud.
      const local = loadLocal();
      await fs.setDoc(userRef, { ...this.metaOf(local), updatedAt: Date.now() });
      await Promise.all(local.logs.map((l) => fs.setDoc(fs.doc(db, 'users', u.uid, 'logs', l.id), l)));
      this.state = local;
    } else {
      const d = snap.data();
      const logsSnap = await fs.getDocs(fs.collection(db, 'users', u.uid, 'logs'));
      const logs = logsSnap.docs.map((x) => ({ id: x.id, ...x.data() }));
      this.state = migrate({ ...d, logs });
    }
    saveLocal(this.state); // offline kopie
    this.emit();
  }

  async pushMeta() {
    saveLocal(this.state);
    if (!this.user || !this.fb) return;
    const { fs, db } = this.fb;
    await fs.setDoc(fs.doc(db, 'users', this.user.uid),
      { ...this.metaOf(this.state), updatedAt: Date.now() });
  }

  // ---------- mutaties ----------
  setSkills(skills) { this.state.skills = skills; this.emit(); return this.pushMeta(); }

  toggleDone(stepId) {
    if (this.state.done[stepId]) delete this.state.done[stepId];
    else this.state.done[stepId] = new Date().toISOString().slice(0, 10);
    this.emit();
    return this.pushMeta();
  }

  metaOf(st) {
    return { skills: st.skills, done: st.done, phase: st.phase, schedule: st.schedule, sessions: st.sessions, seen: st.seen };
  }

  setSchedule(schedule) { this.state.schedule = schedule; this.emit(); return this.pushMeta(); }

  toggleSession(date, dayId) {
    const i = this.state.sessions.findIndex((x) => x.date === date && x.day === dayId);
    if (i >= 0) this.state.sessions.splice(i, 1);
    else this.state.sessions.push({ date, day: dayId });
    this.emit();
    return this.pushMeta();
  }

  setPhase(stepId, index) {
    this.state.phase[stepId] = index;
    this.emit();
    return this.pushMeta();
  }

  async addLog(log) {
    this.state.logs.push(log);
    saveLocal(this.state);
    this.emit();
    if (this.user && this.fb) {
      const { fs, db } = this.fb;
      const { id, ...data } = log;
      await fs.setDoc(fs.doc(db, 'users', this.user.uid, 'logs', id), data);
    }
  }

  async deleteLog(id) {
    this.state.logs = this.state.logs.filter((l) => l.id !== id);
    saveLocal(this.state);
    this.emit();
    if (this.user && this.fb) {
      const { fs, db } = this.fb;
      await fs.deleteDoc(fs.doc(db, 'users', this.user.uid, 'logs', id));
    }
  }

  async replaceAll(state) {
    const old = this.state.logs;
    this.state = migrate(state);
    saveLocal(this.state);
    this.emit();
    if (this.user && this.fb) {
      const { fs, db } = this.fb;
      await this.pushMeta();
      await Promise.all(old.map((l) => fs.deleteDoc(fs.doc(db, 'users', this.user.uid, 'logs', l.id))));
      await Promise.all(this.state.logs.map(({ id, ...data }) =>
        fs.setDoc(fs.doc(db, 'users', this.user.uid, 'logs', id), data)));
    }
  }
}
