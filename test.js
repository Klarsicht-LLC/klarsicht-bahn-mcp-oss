// Live-Test gegen die DB-API: Suche, Abfahrten, Ankünfte, Fernverkehrsfilter, Fehlerfall.
import { board, searchStations } from './bahn.js';

const hits = await searchStations('Rendsburg');
console.log('Suche Rendsburg:', hits.slice(0, 3));
console.log('\n' + (await board('departures', 'Stuttgart Hbf', { start: '2026-11-23T07:00:00+01:00', minutes: 15 })));
console.log('\n' + (await board('arrivals', '8000312', { start: '2026-11-23T08:00:00+01:00', minutes: 60 })));
console.log('\n' + (await board('departures', 'Hamburg Hbf', { start: '2026-12-14T07:00:00+01:00', minutes: 30, onlyLongDistance: true })));
try {
  await board('departures', 'Xyzabcdorf');
  console.log('FEHLER: unbekannter Bahnhof hätte scheitern müssen');
} catch (error) {
  console.log('\nErwarteter Fehler:', error.message);
}
