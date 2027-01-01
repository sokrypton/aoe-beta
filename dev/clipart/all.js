// Every button, by name: one function a button, a later file's drawing over an earlier one's
const all = Object.assign({}, require('./hand/01-units'), require('./hand/02-town'), require('./hand/03-things'), require('./hand/04-crests'), require('./hand/05-rest'), require('./hand/06-towers'),
  require('./hand/07-reworked'), require('./hand/08-traced'), require('./hand/09-wizard'));
// what is built of timber in the game wears the game's cooler brown (kit.js, timber)
for (const n of 'TC-dark TC-feudal TC-castle home-dark home-feudal home-castle HOUSE LCAMP MCAMP BARRACKS MARKET WALL GATE SGATE PTOWER MILL DOCK ferry ferry-sails barge fishingship fishingship-sails boat-in boat-out fishtrap ram tradecart trebuchet'.split(' ')) if (all[n]) all[n].wood = true; else throw Error('no picture ' + n);
module.exports = Object.assign(all, require('./hand/11-castle'), require('./hand/12-ages'), require('./hand/13-upgrades'), require('./hand/14-orders'));
