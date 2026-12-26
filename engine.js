// Lógica pura: entrenamientos, medición por GPS y comparaciones. Sin DOM, se prueba con node.
const PRESETS = [
  { id: 'p-321', name: '300 · 200 · 100', gps: true, note: 'Pausa igual al tiempo objetivo, macro de 2:30 entre series.', blocks: [
    { reps: 6, dist: 300, target: 60, rest: 60, macro: 150 },
    { reps: 6, dist: 200, target: 40, rest: 40, macro: 150 },
    { reps: 6, dist: 100, target: 20, rest: 20, macro: 0 }] },
  { id: 'p-bronco', name: 'Bronco', gps: false, note: 'Ida y vuelta a 60, a 40 y a 20 m (0-60-0-40-0-20-0), 5 veces sin parar.', blocks: [
    { reps: 1, dist: 1200, target: 300, rest: 0, macro: 0, laps: 5 }] },
  { id: 'p-broncop', name: 'Bronco partido', gps: false, note: '0-60-0-40-0-20-0 y descansás lo que te sobre hasta 1:30. A 1:30 largás de nuevo, 5 veces.', blocks: [
    { reps: 5, dist: 240, target: 55, cycle: 90, rest: 0, macro: 0 }] },
  { id: 'p-shuttle', name: 'Shuttle por tiempo', gps: false, note: 'Conos a 5, 10, 15, 20 y 25 m. Ida y vuelta a cada uno, 150 m, y se toma el tiempo.', blocks: [
    { reps: 6, dist: 150, target: 40, rest: 40, macro: 0 }] },
  { id: 'p-shuttlem', name: 'Shuttle por metros', gps: false, note: 'Los mismos conos, pero corrés 30 segundos y anotás hasta dónde llegaste. Descansás 35.', blocks: [
    { reps: 6, work: 30, rest: 35, macro: 0 }] },
];

PRESETS.push({ id: 'p-yoyo', name: 'Yo-yo test', gps: false, note: 'Recuperación intermitente, nivel 1. Ida y vuelta de 20 m al ritmo de los pitidos, 10 segundos de trote y cada vez más rápido. Al segundo aviso termina.', blocks: [
  { reps: 1, yoyo: 1, work: 1, rest: 0, macro: 0 }] });
// Yo-Yo IR1: [nivel, idas y vueltas de 40 m]. Velocidad en km/h = 7,5 + nivel / 2. Total: 91 y 3640 m.
const YOYO = [[5, 1], [9, 1], [11, 2], [12, 3], [13, 4], ...[14, 15, 16, 17, 18, 19, 20, 21, 22, 23].map(l => [l, 8])];
const yoyoList = YOYO.flatMap(([lv, n]) => Array.from({ length: n }, (_, k) => ({ lv, k: k + 1, of: n, v: 7.5 + lv / 2 })));
const yoyoAt = m => { const s = yoyoList[Math.min(yoyoList.length, Math.floor(m / 40)) - 1]; return s ? s.lv + '.' + s.k : '' };
const yoyoVo2 = m => m * .0084 + 36.4; // Bangsbo 2008

// Aplana el entrenamiento: preparación, pasada, pausa, pasada...
function plan(w, prep = 10) {
  const steps = [{ t: 'rest', dur: prep, prep: true }];
  if (w.blocks[0].yoyo) {
    yoyoList.forEach((s, i) => { if (i) steps.push({ t: 'rest', dur: 10, yy: true }); steps.push({ t: 'run', yy: true, i, ...s, dur: 40 / (s.v / 3.6) }) });
    return steps;
  }
  w.blocks.forEach((b, bi) => {
    for (let r = 0; r < b.reps; r++) {
      steps.push({ t: 'run', b: bi, r, reps: b.reps, dist: b.dist, target: b.target, laps: b.laps || 1, work: b.work });
      const lastRep = r === b.reps - 1, lastBlock = bi === w.blocks.length - 1;
      if (!lastRep) steps.push(b.cycle ? { t: 'rest', dur: b.cycle, cycle: b.cycle } : { t: 'rest', dur: b.rest });
      else if (!lastBlock) steps.push({ t: 'rest', dur: b.macro, macro: true });
    }
  });
  return steps;
}

function meters(a, b) {
  const R = 6371000, q = Math.PI / 180;
  const x = Math.sin((b.lat - a.lat) * q / 2) ** 2 + Math.cos(a.lat * q) * Math.cos(b.lat * q) * Math.sin((b.lon - a.lon) * q / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

// Integra la velocidad del GPS (Doppler), bastante más estable que sumar saltos entre posiciones.
// Si el teléfono no informa velocidad, usa las posiciones. Entre lecturas, estima con la última velocidad.
class GpsMeter {
  constructor(factor = 1) { this.factor = factor; this.d = 0; this.last = null; this.fix = null; this.top = 0; this.on = false; }
  start(t) {
    this.d = 0; this.top = 0; this.on = true;
    this.last = { t, v: 0, lat: this.fix?.lat, lon: this.fix?.lon };
  }
  stop() { this.on = false; }
  push(f) { // {t, lat, lon, acc, speed}
    if (this.fix && f.t <= this.fix.t) return;
    this.fix = f;
    const l = this.last;
    if (!this.on || f.t <= l.t) return;
    const dt = (f.t - l.t) / 1000;
    if (f.speed != null && f.speed >= 0) {
      this.d += (l.v + f.speed) / 2 * dt;
      this.last = { t: f.t, v: f.speed, lat: f.lat, lon: f.lon };
    } else if (f.acc <= 25) {
      if (l.lat == null) { this.last = { ...l, lat: f.lat, lon: f.lon }; return; }
      const h = meters(l, f);
      if (h < 1.5) { l.v = 0; return; }        // quieto: ruido del GPS
      if (h / dt > 12) return;                  // salto imposible corriendo
      this.d += h; this.last = { t: f.t, v: h / dt, lat: f.lat, lon: f.lon };
    }
  }
  at(now) {
    if (!this.last) return 0;
    const ahead = Math.min(Math.max(now - this.last.t, 0), 2500) / 1000;
    return this.top = Math.max(this.top, (this.d + this.last.v * ahead) * this.factor);
  }
  ready(now) { return !!this.fix && now - this.fix.t < 4000 && this.fix.acc <= 25; }
}

// Solo se comparan sesiones completas de la misma estructura.
// Una serie con `work` dura un tiempo fijo y se anotan metros (r.m). Las demás tienen distancia fija y se toma el tiempo (r.ms).
const sig = blocks => blocks.map(b => b.reps + 'x' + (b.yoyo ? 'yoyo' : b.work ? 't' + b.work : b.dist) + (b.cycle ? 'c' + b.cycle : '')).join('+');
const byM = s => !!s.blocks[0].work;
const val = r => r.m || r.ms || 0;
const repAt = (s, b, i) => s.reps.find(x => x.b === b && x.r === i) ?? s.reps.filter(x => x.b === b && x.r == null)[i];
// Lo que queda de pausa cuando se larga cada `cycle` segundos.
const restLeft = (cycle, ms) => Math.max(0, cycle - ms / 1000);
const complete = s => s.reps.length > 0 && s.reps.every(r => val(r) > 0) && s.reps.length === s.blocks.reduce((n, b) => n + b.reps, 0);
// b = null: suma de todas las pasadas. b = índice: promedio por pasada de esa serie.
function metric(s, b = null) {
  const r = b == null ? s.reps : s.reps.filter(x => x.b === b);
  const sum = r.reduce((n, x) => n + val(x), 0);
  return b == null ? sum : sum / r.length;
}
const better = (now, ref, m) => (m ? now - ref : ref - now) / ref * 100; // positivo = mejor
function refs(s, all) {
  const past = all.filter(x => x.id !== s.id && x.wid === s.wid && sig(x.blocks) === sig(s.blocks) && complete(x) && x.at < s.at).sort((a, b) => a.at - b.at);
  if (!past.length) return {};
  const day = 864e5, goal = s.at - 30 * day;
  const near = past.filter(x => s.at - x.at >= 21 * day && s.at - x.at <= 45 * day).sort((a, b) => Math.abs(a.at - goal) - Math.abs(b.at - goal))[0];
  return { prev: past.at(-1), first: past[0], month: near, best: past.reduce((a, b) => better(metric(b), metric(a), byM(s)) > 0 ? b : a) };
}

if (typeof module !== 'undefined') module.exports = { PRESETS, plan, GpsMeter, meters, sig, complete, metric, better, refs, val, byM, repAt, restLeft, yoyoList, yoyoAt, yoyoVo2 };
