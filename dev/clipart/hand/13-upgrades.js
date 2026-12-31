// What an upgrade does, shown on what it changes
const X = {}; module.exports = X;
const { SWALL } = require('./03-things');
// Fortified Wall: the walls stand taller — the old height beside the new
X['up-fortified_wall'] = k => SWALL.with(k, [0, .5, 30, 2], [.5, 1, 100, 2]);
// Auto Reseed: an ear of wheat, and round it two arrows that go round and round
X['up-auto_reseed'] = ({ P, L, G, S, H }) => {
  const rad = d => d * Math.PI / 180, pt = (r, d) => `${(128 + r * Math.cos(rad(d))).toFixed(1)} ${(128 + r * Math.sin(rad(d))).toFixed(1)}`;
  const arrow = a => { const b = a + 118, [o, i, m] = [110, 78, 94];
    return P(`M${pt(o, a)}A${o} ${o} 0 0 1 ${pt(o, b)}L${pt(o + 17, b)}L${pt(m, b + 34)}L${pt(i - 17, b)}L${pt(i, b)}A${i} ${i} 0 0 0 ${pt(i, a)}z`, '#8ccb4e/#4a8f34', '', 7); };
  const grain = (x, y, r, z = 1) => G(P('M0 0C-17 -11 -17 -35 0 -52C17 -35 17 -11 0 0z', '#ffd65a/#e09a26', S('M2 -54C22 -35 20 -8 2 2z', .16), 5.5), `translate(${x} ${y})rotate(${r})scale(${z})`);
  return arrow(-78) + arrow(102) + L('M128 200V92', 14) + L('M128 200V92', 7, '#c98a2c')
    + [168, 138, 108].map(y => grain(122, y, -38, .92) + grain(134, y, 38, .92)).join('') + grain(128, 98, 0, 1);
};
