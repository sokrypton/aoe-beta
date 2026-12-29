// The three towers and the Stone Gate: round, as the game builds them
const { ring, tube, drum, cone, parapet, RST, RSD } = require('../solid');
const X = {}; module.exports = X;
// The game's three towers, seen well from above: a shaft a little wider at the foot, and on it a ring of fat stakes, a thick rim or
// battlements
const D = Math.PI / 180, f1 = v => +v.toFixed(1), q = .5, bottom = 214, neck = 40, foot = 46, r = 60, FLOOR = '#ffffff/#e4e0d8';
const shaft = (k, top, c, on) => k.P(`M${128 - neck} ${top - 6}C${128 - neck} ${top + 40} ${126 - neck} ${bottom - 28} ${128 - foot} ${bottom}A${foot} ${foot * q} 0 0 0 ${128 + foot} ${bottom}C${130 + neck} ${bottom - 28} ${128 + neck} ${top + 40} ${128 + neck} ${top - 6}z`, c, on + k.S(tube(128, neck + 6, top - 8, top + 14, q), .2), 6);
// a few broken courses round a stone shaft, each with a joint or two
const stone = (k, top) => { const w = v => neck + (foot - neck) * ((v - top) / (bottom - top)) ** 2, at = (v, a) => [128 + w(v) * Math.cos(a * D), v + w(v) * q * Math.sin(a * D)].map(f1), g = (bottom - top - 10) / 3, [a, b, c] = [14, 14 + g, 14 + 2 * g].map(v => top + v);
  const arc = (v, m, n) => `M${at(v, m).join(' ')}A${f1(w(v))} ${f1(w(v) * q)} 0 0 0 ${at(v, n).join(' ')}`, jt = (v, m, h) => `M${at(v, m).join(' ')}v${f1(h)}`;
  return shaft(k, top, '#fbf9f5>#ebe7df>#bdb7ab', k.L(arc(a, 178, 100) + arc(a, 60, 2) + arc(b, 140, 40) + arc(c, 178, 105) + arc(c, 70, 2) + jt(a, 130, g - 2) + jt(a, 42, g - 2) + jt(b, 92, g - 2) + jt(c, 125, g - 4) + jt(c, 50, g - 4), 3.4, '#8a847a', .6)); };
// the wooden one: a log of the palisade's brown with the player's band, under the same thick rim as the Feudal tower
X.PTOWER = k => { const { P, A, H, L } = k, y = 68, WOOD = '#a2653b>#8a4f2d>#5b2f19', band = `M${128 - neck} 138A${neck} ${neck * q} 0 0 0 ${128 + neck} 138V156A${neck} ${neck * q} 0 0 1 ${128 - neck} 156z`;
  const joints = L([150, 120, 90, 60, 30].map(a => `M${f1(128 + r * Math.cos(a * D))} ${f1(y + r * q * Math.sin(a * D))}v27`).join(''), 2.6, '#4a2614', .6);
  return shaft(k, 92, WOOD, L('M104 154V200M104 210V236M150 158V184M150 196V238M124 164V192M126 206V240M160 160V214M94 170V212', 2.8, '#4a2614', .6) + P(k.el(138, 206, 5, 7), '#6b3d22', L(k.el(138, 206, 1.6, 2.6), 1.8, '#3f2412'), 2.4)) + P(band, '#5b8fd4>#3f6cb8>#24447f', '', 5)
    + P(tube(128, r, y, y + 26, q), WOOD, joints + H(tube(128, r, y, y + 5, q), .2), 6) + P(ring(128, y, r, q), '#ffd9a8/#e6b47c', '', 5.4) + P(ring(128, y + 1, 43, q), '#6f4428/#8f5a34', A(ring(128, y + 11, 43, q), '#b67c4a/#96602f'), 5.4); };
X['WT-feudal'] = k => { const { P, H, A } = k, y = 68; return stone(k, 92) + P(tube(128, r, y, y + 26, q), RST, H(tube(128, r, y, y + 6, q), .5), 6) + P(ring(128, y, r, q), '#fdfcf9', '', 5.4) + P(ring(128, y + 1, 43, q), RSD, A(ring(128, y + 11, 43, q), FLOOR), 5.4); };
X['WT-castle'] = k => stone(k, 106) + parapet(k, 128, 82, r, 41, 24, 24, '', 5, 8, q, FLOOR);
X.SGATE = k => { const { P, A, S, H, L } = k, tw = x => drum(k, x, 38, 96, 224, 5) + cone(k, x, 100, 47, 88);
  return P('M84 138H172V214H84z', '#a2653b/#7a4a2a', L('M99 138V216M114 138V216M129 138V216M144 138V216M159 138V216', 3.6, '#5b2f19') + S('M80 138H176V152H80z', .24), 5.5) + P('M82 126H174V141H82z', '#c08a5c/#94603a', H('M82 126H174V130H82z', .3), 5) + P('M84 188H172V200H84z', '#b07a4c/#86583a', '', 4.4) + tw(50) + tw(206); };
