// what is built of timber in the game wears the game's cooler brown (kit.js, timber)
const all = Object.assign({}, ...require('fs').readdirSync(__dirname).filter(f => f.endsWith('.js') && f < '10').map(f => require('./' + f)));
for (const n of 'TC-dark TC-feudal TC-castle home-dark home-feudal home-castle HOUSE LCAMP MCAMP BARRACKS MARKET WALL GATE SGATE PTOWER MILL DOCK ferry ferry-sails barge fishingship fishingship-sails boat-in boat-out fishtrap ram tradecart trebuchet'.split(' ')) if (all[n]) all[n].wood = true; else throw Error('no picture ' + n);
