// The Castle, looked down on with its gate side to us: a tower at each corner, walls between them round a yard, the keep in the yard.
const { ring, drum, cone, parapet, RST } = require('../solid');
const X = {}; module.exports = X;
X.CASTLE = k => { const { P, S, H, L, A, G } = k, q = .46, course = (x0, x1, ...ys) => L(ys.map(y => `M${x0} ${y}H${x1}`).join(''), 2.6, '#8a847a', .6);
  const tower = (x, y, r, b) => drum(k, x, r, y + 14, b, 4, q) + parapet(k, x, y, r + 8, r - 3, 15, 15, '', 4.4, 8, q, '#ffffff/#e4e0d8');
  // a wall's battlements, seen from in front and above: each block's face and its lit top
  const blocks = (xs, y, w, h) => xs.map(x => P(`M${x} ${y}V${y - h}L${x + 3} ${y - h - 8}H${x + w - 3}L${x + w} ${y - h}V${y}z`, '#d8d3c8/#b5afa3', A(`M${x - 4} ${y - h}H${x + w + 4}V${y - h - 12}H${x - 4}z`, '#f8f5ee'), 4)).join('');
  const side = s => { const f = x => 128 + s * x; return P(`M${f(64)} 84L${f(82)} 84L${f(94)} 160L${f(70)} 160z`, '#efebe2/#d3cdc2', S(`M${f(64)} 84L${f(70)} 84L${f(77)} 160L${f(70)} 160z`, .22), 4.6); };
  return P('M62 84H194L204 176H52z', '#b9a27e/#94795a', S('M50 80H206V106H50z', .22), 4.6)                                   // the yard
    + P('M62 70H194V96H62z', '#a8a297/#8d877c', '', 4.6) + blocks([88, 150], 72, 20, 9) + side(-1) + side(1)
    + tower(58, 62, 19, 112) + tower(198, 62, 19, 112)
    + drum(k, 128, 25, 84, 146, 3, q) + parapet(k, 128, 76, 34, 21, 15, 15, cone(k, 128, 80, 26, 66), 4.4, 8, q)
    + P('M52 150H204V222H52z', RST, course(50, 206, 176, 200) + L('M86 152V176M170 152V176M74 176V200M182 176V200', 2.6, '#8a847a', .6) + S('M50 146H88V226H50z', .12) + S('M50 148H206V158H50z', .1), 5)
    + P('M50 138H206V153H50z', '#f8f5ee/#dcd6ca', '', 4.4) + blocks([82, 105, 131, 154], 151, 20, 11)
    + P('M103 222V192A25 25 0 0 1 153 192V222z', '#8a5530/#5b351d', L('M115 160V226M128 160V226M141 160V226M98 200H158', 4.4, '#38200f'), 6)
    + tower(46, 132, 25, 220) + tower(210, 132, 25, 220); };
X.CASTLE.ink = .8;
