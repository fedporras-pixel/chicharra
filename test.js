// node test.js
const a = require('assert'), E = require('./engine.js');
const p = E.plan(E.PRESETS[0]);
a.equal(p.filter(s => s.t === 'run').length, 18);
a.deepEqual(p.filter(s => s.macro).map(s => s.dur), [150, 150]);
a.equal(p.filter(s => s.t === 'rest').reduce((n, s) => n + s.dur, 0), 10 + 5 * 60 + 5 * 40 + 5 * 20 + 300);
a.equal(p.at(-1).t, 'run');
// corredor simulado: acelera hasta v, GPS a 1 Hz con ruido
function sim(dist, v, { doppler = true, lag = 0 } = {}) {
  const m = new E.GpsMeter(), k = 1 / 111195; let x = 0, sp = 0;
  const rnd = s => (Math.random() + Math.random() + Math.random() - 1.5) * s;
  m.push({ t: 500, lat: 0, lon: 0, acc: 5, speed: 0 }); m.start(1000);
  for (let t = 1000; t < 200000; t += 100) {
    sp = Math.min(v, sp + .3); x += sp * .1;
    if (t % 1000 === 300) m.push({ t, lat: (x + rnd(doppler ? 4 : 1)) * k, lon: 0, acc: 5, speed: doppler ? Math.max(0, sp + rnd(.4)) : null });
    if (m.at(t) >= dist) return x;
  }
}
for (const [d, v] of [[300, 5], [200, 5.2], [100, 5.5]]) for (const doppler of [true, false]) {
  const e = Array.from({ length: 300 }, () => sim(d, v, { doppler }) - d).map(Math.abs).sort((x, y) => x - y);
  console.log(`${d} m ${doppler ? 'con velocidad' : 'solo posición'}: error mediano ${e[150].toFixed(1)} m, p95 ${e[285].toFixed(1)} m`);
  a(e[285] < 12);
}
const mk = (id, days, ms) => ({ id, wid: 'w', at: 1e12 + days * 864e5, blocks: [{ reps: 1, dist: 100 }], reps: [{ b: 0, ms }] });
const all = [mk('a', 0, 100000), mk('b', 25, 97000), mk('c', 30, 95000)];
a.equal(E.refs(all[2], all).month.id, 'a'); a.equal(E.refs(all[2], all).prev.id, 'b'); a.equal(E.better(95000, 100000), 5);
a.equal(E.restLeft(90, 58000), 32); a.equal(E.restLeft(90, 95000), 0);
a.equal(E.better(630, 600, true), 5);
const g = { blocks: [{ reps: 3, work: 30 }], reps: [{ b: 0, r: 0, m: 120 }, { b: 0, r: 2, m: 110 }] };
a.equal(E.repAt(g, 0, 1), undefined); a.equal(E.repAt(g, 0, 2).m, 110); a(!E.complete(g)); a.equal(E.metric(g), 230);
a.equal(E.yoyoList.length, 91); a.equal(E.yoyoAt(40), '5.1'); a.equal(E.yoyoAt(280), '12.3'); a.equal(E.yoyoAt(440), '13.4'); a.equal(E.yoyoAt(760), '14.8'); a.equal(E.yoyoAt(3640), '23.8');
a.equal(E.yoyoList[0].v, 10); a.equal(E.yoyoList[90].v, 19); a.equal(E.plan(E.PRESETS.at(-1)).length, 182);
console.log('ok');
