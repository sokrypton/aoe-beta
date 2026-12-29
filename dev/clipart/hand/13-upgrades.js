// What an upgrade does, shown on what it changes
const X = {}; module.exports = X;
const { SWALL } = require('./03-things');
// Fortified Wall: the walls stand taller — the old height beside the new
X['up-fortified_wall'] = k => SWALL.with(k, [0, .5, 30, 2], [.5, 1, 100, 2]);
for (const n in X) X[n].wood = true;
