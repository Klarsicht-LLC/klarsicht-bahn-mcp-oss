#!/usr/bin/env node
// Kommandozeile „bahn“ für den Telegram-Claude (@Klarsicht_bot) und für Skripte.
import { board, searchStations } from './bahn.js';
import { connectionText, parseBerlin } from './verbindung.js';

const HELP = `bahn – Bahnauskunft (Verbindungen: Google; Gleis/Verspätung live: DB)

  bahn verbindung "<von>" "<nach>" [--ab ZEIT | --an ZEIT] [--dticket] [--anzahl N]
      Beste Verbindung mit Gleis und Verspätung je Zug, danach Alternativen.
      --ab: Abfahrt ab (Standard jetzt), --an: Ankunft spätestens, --dticket: nur Nahverkehr (Deutschlandticket).
      Später: --ab = Abfahrt der bisher besten + 1 Minute. Früher: --an = Ankunft der bisher besten - 1 Minute.
  bahn abfahrten "<bahnhof>" [--ab ZEIT] [--minuten N] [--fern]
  bahn ankuenfte "<bahnhof>" [--ab ZEIT] [--minuten N] [--fern]
  bahn suche "<name>"

  ZEIT: 2026-12-14T07:00 (Berliner Zeit) oder mit Zeitzone. Orte wie in Google Maps, Städte am besten mit „Hbf“.`;

function options(args) {
  const out = { positional: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--dticket' || a === '--fern') out[a.slice(2)] = true;
    else if (a.startsWith('--')) out[a.slice(2)] = args[++i];
    else out.positional.push(a);
  }
  return out;
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const o = options(rest);
  switch (command) {
    case 'verbindung': {
      const [from, to] = o.positional;
      if (!from || !to) throw new Error('Start und Ziel fehlen.');
      const mode = o.an ? 'ankunft' : 'abfahrt';
      const when = parseBerlin(o.an ?? o.ab);
      return connectionText({ from, to, when, mode, regional: Boolean(o.dticket), count: Number(o.anzahl ?? 3) });
    }
    case 'abfahrten':
    case 'ankuenfte': {
      const [stationName] = o.positional;
      if (!stationName) throw new Error('Bahnhof fehlt.');
      const kind = command === 'abfahrten' ? 'departures' : 'arrivals';
      return board(kind, stationName, { start: o.ab ? parseBerlin(o.ab).toISOString() : undefined, minutes: Number(o.minuten ?? 60), onlyLongDistance: Boolean(o.fern) });
    }
    case 'suche': {
      const hits = await searchStations(o.positional.join(' '));
      return hits.map((h) => `${h.name} · EVA ${h.eva}`).join('\n') || 'Kein Bahnhof gefunden.';
    }
    default:
      return HELP;
  }
}

main().then(
  (text) => console.log(text),
  (err) => {
    console.error(`Fehler: ${err.message}`);
    process.exit(1);
  },
);
