// What the later ages build, each as it stands in the game: Feudal plaster and timber under blue tiles, Castle stone below.
const { hut, drum, tube, cone, parapet, loop, RST } = require('../solid');
const { MILL, wood: WOOD } = require('./07-reworked'), { BARRACKS, SWALL, MCAMP } = require('./03-things'), { DOCK } = require('./05-rest');
const X = {}; module.exports = X;
const PL = '#f7ead0/#e2cfa9', PR = '#d3bd94/#b9a077', BEAM = '#6d4a30', BEAMR = '#573923', TRIM = ['#33609f', '#5b86c4', '#24447f'], tiled = { tile: true, trim: TRIM, wall: PL, wallR: PR, pw: 0 };
const SL = '#e6e1d7/#c9c2b5', SR = '#b9b1a4/#978f83';
const box = ({ P }, at, [s0, s1], [q0, q1], [z0, z1], [l, r, t], w = 4.6) => P(loop([at(s1, q0, z0), at(s0, q0, z0), at(s0, q0, z1), at(s1, q0, z1)]), l, '', w) + P(loop([at(s0, q0, z0), at(s0, q1, z0), at(s0, q1, z1), at(s0, q0, z1)]), r, '', w) + P(loop([at(s0, q0, z1), at(s0, q1, z1), at(s1, q1, z1), at(s1, q0, z1)]), t, '', w);
const grid = (x, Y, t = .5) => (s, q, z = 0) => [x - s + q, Y - (s + q) * t - z];
// a brick chimney with a stone cap, standing on the roof where its foot is
const chimney = (k, at, s, q, z0, z1) => box(k, at, [s - 8, s + 8], [q - 8, q + 8], [z0, z1], ['#c8604a/#a84836', '#8e3a2c/#742c22', '#5a231c']) + box(k, at, [s - 11, s + 11], [q - 11, q + 11], [z1, z1 + 9], ['#d8d4ca', '#a49d90', '#efece4']) + k.A(loop([at(s - 5, q - 5, z1 + 9), at(s - 5, q + 5, z1 + 9), at(s + 5, q + 5, z1 + 9), at(s + 5, q - 5, z1 + 9)]), '#2b2029');
// flat on a side (x along it from the near corner, y up from the ground as minus): a window, courses of stone
const pane = (k, x, y, w, h) => k.P(`M${x} ${y}v${-h}h${w}v${h}z`, '#33303c', k.L(`M${x + w / 2} ${y}v${-h}M${x} ${y - h / 2}h${w}`, 2.4, '#d9b98a'), 4);
const stones = (k, x0, x1, h, n, c) => { const g = h / n, W = x1 - x0; return k.L(Array.from({ length: n }, (_, r) => `M${x0} ${-g * r}H${x1}` + [0, 1, 2, 3, 4, 5].map(i => x0 + (i + (r % 2 ? .25 : .75)) * 25).filter(v => v < x0 + W - 5).map(v => `M${v} ${-g * r}V${-g * (r + 1)}`).join('')).join(''), 2.6, c, .85); };
const base = (k, at, a, b, h, n, on = '') => { const [x, Y] = at(0, 0), L2 = (s, m) => k.G(s, `matrix(1 ${m} 0 1 ${x} ${Y})`); return k.P(loop([at(a, 0), at(0, 0), at(0, 0, h), at(a, 0, h)]), SL, L2(stones(k, -a, 0, h, n, '#a49c90'), .5), 5) + k.P(loop([at(0, 0), at(0, b), at(0, b, h), at(0, 0, h)]), SR, L2(stones(k, 0, b, h, n, '#7f776c'), -.5) + '', 5) + L2(on, -.5); };

X['HOUSE-feudal'] = k => { const { P, A, S, L } = k, x = 96, Y = 220, a = 76, b = 124, h = 56, r = 46, at = grid(x, Y), e = 34, w = 60, rw = 42, d = 10;   // a wing stands out at the near corner, its gable to the right
  const top = h + rw + d, back = rw / (2 * r / a), roof = [at(-e - 6, w / 2, top), at(back, w / 2, top), at(-2, -7, h + d - 8), at(-e - 6, -7, h + d - 8)], far = at(-e - 6, w + 7, h + d - 8), up = (p, z) => [p[0], p[1] - z], line = (p, q) => `M${p.join(' ')}L${q.join(' ')}`, mix = (p, q, t) => p.map((c, i) => c + (q[i] - c) * t), g = (s, z) => at(-e, s, z);
  return hut(k, { x, Y, a, b, h, r, t: .5, ...tiled, gable: L(`M-${a} -4H0M-${a} -${h - 2}H0M-${a / 2} 0V-110M-${a - 3} 0V-60`, 7, BEAM), side: L(`M0 -4H${b}M${b - 4} 0V-60M${w + 28} 0V-60`, 7, BEAMR) + pane(k, w + 38, -20, 18, 22) }) + chimney(k, at, a * .4, b * .82, h + 22, h + r + 26)
    + P(loop([at(0, 0), at(-e, 0), at(-e, 0, h), at(0, 0, h)]), PL, L(line(at(0, 0, 4), at(-e, 0, 4)) + line(at(-e + 3, 0), at(-e + 3, 0, h)), 7, BEAM), 5)
    + P(loop([g(0, 0), g(w, 0), g(w, h), g(w / 2, h + rw), g(0, h)]), PR, L(line(g(0, 4), g(w, 4)) + line(g(0, h), g(w, h)) + line(g(3, 0), g(3, h)) + line(g(w - 3, 0), g(w - 3, h)) + line(g(w / 2, h), g(w / 2, h + rw)), 6.5, BEAMR) + S(loop([g(0, h - 8), g(w / 2, h + rw - 12), g(w, h - 8), g(w, h + 30), g(w / 2, h + rw + 30), g(0, h + 30)]), .2), 5)
    + P(loop([g(20, 14), g(40, 14), g(40, 42), g(20, 42)]), '#33303c', L(line(g(30, 14), g(30, 42)) + line(g(20, 28), g(40, 28)), 2.4, '#d9b98a'), 4)
    + P(loop([...roof, up(roof[3], -9), up(roof[2], -9)].slice(0, 4)), '#6496d8/#3665ab', L([.27, .52, .77].map(t => line(mix(roof[0], roof[3], t), mix(roof[1], roof[2], t))).join('') + [.3, .65].map(t => line(mix(mix(roof[0], roof[1], t), mix(roof[3], roof[2], t), .0), mix(mix(roof[0], roof[1], t), mix(roof[3], roof[2], t), .27))).join('') + [.45, .8].map(t => line(mix(mix(roof[0], roof[1], t), mix(roof[3], roof[2], t), .52), mix(mix(roof[0], roof[1], t), mix(roof[3], roof[2], t), .77))).join(''), 2, '#24447f', .8), 5)
    + P(loop([roof[0], far, up(far, -9), up(roof[0], -11), up(roof[3], -9), roof[3]]), '#33609f', '', 4.6); };

const upper = (k, x, Y, a, b, h, r, more = {}) => hut(k, { x, Y, a, b, h, r, t: .5, ...tiled, gable: k.L(`M-${a} -4H0M-${a} -${h - 2}H0M-${a / 2} 0V-120M-${a - 3} 0V-${h}M-3 0V-${h}`, 6.5, BEAM), side: k.L(`M0 -4H${b}M${b - 3} 0V-${h}M${b * .5} 0V-${h}M3 0V-${h}`, 6.5, BEAMR) + (more.win || [.18, .67]).map(f => pane(k, b * f, -12, 17, 21)).join(''), ...more });
X['HOUSE-castle'] = k => { const x = 112, Y = 238, at = grid(x, Y), a = 78, b = 100, h = 44, d = ({ P, L }) => P('M36 0V-26Q47 -38 58 -26V0z', '#8a5530/#5b351d', L('M47 0V-34', 2.6, '#38200f'), 4.4);   // a stone floor, the timbered one standing out over it
  return base(k, at, a, b, h, 3, d(k)) + upper(k, x, Y - h + 5, a + 8, b + 8, 42, 44) + chimney(k, grid(x, Y - h), a * .42, b * .8, 64, 118); };

X['MILL-feudal'] = MILL.with(k => k.P('M74 96V214Q74 240 127 240Q180 240 180 214V96z', '#f7ead0>#e6d4b0>#b9a077', k.L('M72 212Q74 232 127 233Q180 232 182 212M72 158Q76 176 127 177Q178 176 182 158M92 100V232M127 110V240M162 100V232', 7, BEAM) + k.S('M150 90H190V250H150z', .12), 6) + MILL.cap(k, '#cc8d60/#8f5638', '#d8a878', '#6b3a20'));
X['MILL-castle'] = MILL.with(k => drum(k, 127, 53, 96, 222, 5, .32) + MILL.cap(k, '#6496d8/#2f5da3', '#ffd86a', '#24447f'));

// the later camps, as they stand in the game: a beam on two pairs of legs
const frame = (k, goods) => { const { rod, L } = k, to = (p, q, t) => p.map((c, i) => +(c + (q[i] - c) * t).toFixed(1)), ln = (p, q) => `M${p.join(' ')}L${q.join(' ')}`;
  const legs = (top, feet) => feet.map(f => rod(ln(to(top, f, -.09), f), 12, '#8f5a38', '#c08a5c') + L(ln(to(top, f, .1), to(top, f, .22)), 21) + L(ln(to(top, f, .1), to(top, f, .22)), 13, '#3f6cb8')).join('');
  return legs([58, 34], [[96, 142], [18, 184]]) + goods + rod('M38 24L218 86', 13, '#8f5a38', '#c08a5c') + legs([200, 80], [[240, 188], [164, 236]]); };
// (the goods big, behind the beam and the front legs, clear of the price along a button's foot)
X['LCAMP-feudal'] = k => frame(k, WOOD.pile(k, 7, 37, .81));
X['MCAMP-feudal'] = k => frame(k, k.G(MCAMP.stock(k, 66), 'translate(24 -36)scale(1.02)'));

X['BARRACKS-feudal'] = BARRACKS.with((k, o) => upper(k, ...o, 50, 108, 50, 34, { d: 9, win: [.14] }));
X['BARRACKS-castle'] = BARRACKS.with((k, o) => base(k, grid(...o), 50, 108, 32, 2) + upper(k, o[0], o[1] - 29, 54, 112, 36, 32, { d: 9, win: [.14] }));

X['DOCK-feudal'] = DOCK.with(() => ({ tile: true, trim: TRIM }));
X['DOCK-castle'] = DOCK.with(k => ({ ...tiled, gable: k.L('M-60 -4H0M-60 -40H0M-57 0V-42M-3 0V-42M-30 -40V-84', 6, BEAM), side: k.L('M0 -4H62M3 0V-42M59 0V-42M31 0V-42', 6, BEAMR) }));

X['SWALL-castle'] = k => SWALL.with(k, [0, 1, 75, 4]);
X['SGATE-castle'] = k => { const { P, S, H, L } = k, tw = x => drum(k, x, 35, 112, 224, 5, .4) + parapet(k, x, 96, 43, 29, 18, 18, cone(k, x, 97, 27, 72), 5, 8, .4);
  return P('M84 138H172V214H84z', '#a2653b/#7a4a2a', L('M99 138V216M114 138V216M129 138V216M144 138V216M159 138V216', 3.6, '#5b2f19') + S('M80 138H176V152H80z', .24), 5.5) + P('M82 126H174V141H82z', '#c08a5c/#94603a', H('M82 126H174V130H82z', .3), 5) + P('M84 188H172V200H84z', '#b07a4c/#86583a', '', 4.4) + tw(50) + tw(206); };
for (const n in X) X[n].wood = true;
