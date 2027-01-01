// Orders on the map, the Loom, a relic
const X = {}; module.exports = X;
const arrow = (k, c) => k.P('M20 -26H128V-56L190 0L128 56V26H20z', c, k.H('M20 -26H128V-56L190 0H176L132 -38V-14H20z', .28), 7);
// the sword (its guard at 0 0, the point up) and the shield (128 128 its middle) of every order
const sword = ({ P, S, H, G, rod }, t, more = 0) => G(P(`M-15 0V${-132 - more}L0 ${-162 - more}L15 ${-132 - more}V0z`, '#eef2f6>#aeb9c4', S(`M2 ${-170 - more}H20V4H2z`, .16), 7) + P('M-44 -2H44V20H-44z', '#e8b53c|#b97d1f', H('M-44 -2H44V5H-44z', .35), 7) + rod('M0 30V58', 15, '#7a4a2a', '#b98055') + P('M-15 68a15 15 0 1 0 30 0a15 15 0 1 0 -30 0z', '#f2c650/#b97d1f', '', 7), t);
const shield = ({ P, S, H, A, G }, t) => G(P('M70 62C92 62 112 56 128 44C144 56 164 62 186 62C190 124 172 176 128 208C84 176 66 124 70 62z', '#3f6cb8/#24447f', S('M128 40H200V220H128z', .2) + A('M116 40H140V220H116z', '#e9edf2') + A('M60 100H200V124H60z', '#e9edf2') + S('M128 40H140V220H128zM140 100H200V124H140z', .12) + H('M70 62C92 62 112 56 128 44V56C112 68 92 74 82 74C82 120 90 150 104 176C78 150 66 110 70 62z', .22), 8), t);
// Attack move: a sword laid over the way ahead
X.attackmove = k =>
  k.G(arrow(k, '#f0c04a/#c9802a'), 'translate(20 170)scale(1.13)')
    + sword(k, 'translate(92 160)rotate(38)scale(1.06)');
// Patrol: a shield, and the way there and back
X.patrol = k => { const { G } = k;
  return G(arrow(k, '#8ccb4e/#4a8f34'), 'translate(14 52)scale(1.18 .78)') + G(arrow(k, '#8ccb4e/#4a8f34'), 'translate(242 206)scale(-1.18 .78)')
    + shield(k, ''); };
// The stances: swords crossed; the shield alone; a sword struck out (the fourth, its feet: 04-crests.js)
X['stance-aggressive'] = k => sword(k, 'translate(182 178)rotate(-42)scale(.97)', 46) + sword(k, 'translate(74 178)rotate(42)scale(.97)', 46);
X['stance-defensive'] = k => shield(k, 'translate(-40 -37)scale(1.31)');
X['stance-passive'] = k => { const ring = (w, c) => k.L('M128 30a98 98 0 1 0 .1 0z', w, c) + k.L('M60 60L196 196', w, c); return sword(k, 'translate(103 153)rotate(45)scale(.74 .78)') + ring(29) + ring(19, '#dc4038'); };
// Loom: its warp hung from the beam, the cloth woven halfway up, the shuttle on its thread
X['up-loom'] = k => { const { P, A, S, H, L, el, rod } = k, CL = 'M56 136H200V222C188 230 178 218 164 224C152 230 140 218 128 224C116 230 104 218 92 224C78 230 68 218 56 222z';
  const post = x => rod(`M${x} 34V230`, 20, '#8f5932', '#c98f5c') + P(el(x, 26, 13), '#f2c650/#b97d1f', '', 6);
  return A('M48 50H208V150H48z', '#2a1d1a', .6) + [68, 92, 116, 140, 164, 188].map(x => L(`M${x} 56V140`, 9, '#f6ecd2')).join('')
    + P(CL, '#3f6cb8/#2b5296', A('M48 150H208V162H48z', '#f5d77a') + [72, 100, 128, 156, 184].map(x => A(`M${x} 168L${x + 13} 185L${x} 202L${x - 13} 185z`, '#f3f0e6')).join('') + A('M48 208H208V214H48z', '#f5d77a') + S('M150 120H208V236H150z', .16) + H('M50 136H206V143H50z', .3), 7)
    + post(36) + post(220) + rod('M28 54H228', 22, '#a2653b', '#d6a06c')
    + L('M168 104C186 106 192 120 190 134', 14) + L('M168 104C186 106 192 120 190 134', 6, '#e0574a') + P('M72 102C96 80 148 80 172 102C148 124 96 124 72 102z', '#f4d09a/#b9773d', P('M98 102C110 92 134 92 146 102C134 112 110 112 98 102z', '#e0574a|#a22f2a', '', 4), 7); };
// A group: its banner, with its number (who.n; 0: a sword, for groups in general)
const DIGIT = [, , 'M104 118C106 86 154 86 154 118C154 146 104 168 102 198H158', 'M104 106C116 88 152 90 152 118C152 138 136 144 122 144C140 144 156 152 156 172C156 204 112 206 100 184', 'M140 200V94L98 166H160', 'M152 94H110L106 138C126 126 156 136 156 166C156 204 110 204 100 184',
  'M148 98C112 100 100 136 102 164C104 208 156 208 156 168C156 134 110 132 103 160', 'M100 96H156L122 200', 'M128 94C98 94 98 142 128 144C162 146 162 202 128 202C94 202 94 146 128 144C158 142 158 94 128 94z', 'M108 198C144 196 156 160 154 132C152 88 100 88 100 128C100 162 146 164 153 136'];
X.group = k => { const { P, A, S, H, L, rod, el } = k, n = DIGIT[k.who.n];
  return P('M62 54H194V196L128 232L62 196z', '#3f6cb8/#2b4f97', A('M62 54H194V74H62z', '#f5d77a') + S('M128 74H200V240H128z', .18) + H('M62 74H76V205H62z', .22), 8)
    + (k.who.n === 0 ? sword(k, 'translate(128 166)scale(.56)') : n ? L(n, 32) + L(n, 19, '#f7ebcb') : P('M94 112L126 92H142V180H158V202H98V180H116V122L102 130z', '#fff6df|#e6d3a6', '', 7))
    + rod('M40 46H216', 17, '#a2653b', '#d09a68') + P(el(36, 46, 13), '#f2c650/#b97d1f', '', 6) + P(el(220, 46, 13), '#f2c650/#b97d1f', '', 6) + L('M128 40V16', 9, '#c98a2c'); };
