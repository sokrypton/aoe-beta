// The drawing kit of the buttons: 256 px, thick dark ink, soft light from the upper left. An icon is a function of the kit giving a string.
const K = '#23171c'; let defs, seq, fine = 1;
// a fill 'a>b' runs left to right, 'a|b' top to bottom, 'a/b' from the upper left corner; three colours too
const fill = f => { const m = /[>|/]/.exec(f); if (f.startsWith('url')) return f; if (!m) return own(f); const c = f.split(m[0]), id = 'g' + seq++, at = { '>': 'x2="1" y2="0"', '|': 'x2="0" y2="1"', '/': 'x2="1" y2="1"' }[m[0]];
  defs.push(`<linearGradient id="${id}" x1="0" y1="0" ${at}>${c.map((k, i) => `<stop offset="${i / (c.length - 1)}" stop-color="${own(k)}"/>`).join('')}</linearGradient>`); return `url(#${id})`; };
const hsl = h => { const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255), M = Math.max(r, g, b), m = Math.min(r, g, b), d = M - m, l = (M + m) / 2; return [d ? (M === r ? (g - b) / d + 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 % 360 : 0, d ? d / (1 - Math.abs(2 * l - 1)) : 0, l]; };
let wood = false; // the picture shows timber built in the game: red browns go to the game's cooler ones
const timber = c => { if (!wood || !/^#[0-9a-f]{6}$/.test(c)) return c; const [h, s, l] = hsl(c); return h > 16 && h < 33 && s > .22 && s < .66 && l < .66 ? `hsl(${(h + 5).toFixed(0)} ${(s * 78).toFixed(0)}% ${(l * 101).toFixed(0)}%)` : c; };
// What belongs to the one shown is painted at drawing time: their player's colour, and a person's skin and hair. Each is drawn in the
// shades listed here and moved to the wanted colour, every shade keeping its distance from the first of its list.
const DYES = { team: '3f6cb8 24447f 2b4f97 2b5296 2f5da3 33609f 3665ab 3a69ab 3b6ab2 4f7ecb 4f8ad0 5b86c4 5b8ccf 5b8fd4 5f92d2 6496d8 7fabe8',
  skin: 'ffc6a0 f4a67c ffcaa6 f2a47c ffc49c f3a47c f3a880 f6b088 ffc8a4 f0a078', hair: '8a4c2a 54290f 5a2d13', fair: 'f5b944 f7be49 f3b440 b9772f e2a751 bd7c2c' };
const DYE = {}; for (const d in DYES) for (const c of DYES[d].split(' ')) DYE['#' + c] = [d === 'fair' ? 'hair' : d, '#' + DYES[d].slice(0, 6)];
let shown = {};   // { team, skin, hair, eq, man }: whose picture this is
const dyed = (c, [d, base]) => { const to = shown[d]; if (!to) return c; const [h, s, l] = hsl(c), [h0, s0, l0] = hsl(base), [h1, s1, l1] = hsl(to), L1 = d === 'team' ? Math.max(.4, Math.min(.64, l1)) : l1;
  const nl = l < l0 ? L1 * l / l0 : L1 + (1 - L1) * (l - l0) / (1 - l0); return `hsl(${((h1 + (s1 ? (h - h0) * .6 : 0) + 360) % 360).toFixed(0)} ${(Math.min(1, s1 * (s0 ? s / s0 : 1)) * 100).toFixed(0)}% ${(nl * 100).toFixed(1)}%)`; };
const own = c => DYE[c] && shown[DYE[c][0]] ? dyed(c, DYE[c]) : timber(c);
const ink = (w, c = K) => w ? ` stroke="${own(c)}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"` : '';
// a part: its colour, what lies within its edges, its ink
const P = (d, f, inside = '', w = 6, more = '') => { w *= fine; if (!inside) return `<path d="${d}" fill="${fill(f)}"${ink(w)}${more}/>`; const id = 'c' + seq++; defs.push(`<clipPath id="${id}"><path d="${d}"/></clipPath>`);
  return `<g${more}><path d="${d}" fill="${fill(f)}"/><g clip-path="url(#${id})">${inside}</g><path d="${d}" fill="none"${ink(w)}/></g>`; };
const A = (d, f, o = 1) => `<path d="${d}" fill="${fill(f)}"${o < 1 ? ` opacity="${o}"` : ''}/>`;        // a plain area
const S = (d, o = .2) => A(d, '#1c0f28', o), H = (d, o = .3) => A(d, '#fff', o);                         // shade, light
const L = (d, w = 4, c = K, o = 1) => `<path d="${d}" fill="none"${ink(w, c)}${o < 1 ? ` opacity="${o}"` : ''}/>`;
const el = (x, y, a, b = a) => `M${x - a} ${y}a${a} ${b} 0 1 0 ${2 * a} 0a${a} ${b} 0 1 0 ${-2 * a} 0z`;   // an ellipse as a path
const poly = (...p) => 'M' + p.map(q => q.join(' ')).join('L') + 'z';
const G = (s, t) => `<g transform="${t}">${s}</g>`;
const rod = (d, w, c, hi, o = .5) => L(d, w + 10 * fine) + L(d, w, c) + (hi ? L(d, w * .3, hi, o) : '');           // an inked bar along a line
const eye = (x, y, a = 5, b = 8) => A(el(x, y, a, b), K);
const kit = { K, P, A, S, H, L, el, poly, G, rod, eye };
const svg = (f, who = {}) => { shown = who; wood = !!f.wood; defs = []; seq = 0; fine = f.ink || .76; const s = f.cut ? `<clipPath id="cut"><path d="M0 0H256V${f.cut}H0z"/></clipPath><g clip-path="url(#cut)">${f({ ...kit, who })}</g>` : f({ ...kit, who }); return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256"><defs>${defs.join('')}</defs>${s}</svg>`; };
module.exports = { svg, kit };
