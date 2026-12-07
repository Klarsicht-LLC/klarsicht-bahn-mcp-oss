// DB API Marketplace (nur lesend): Bahnhofssuche über OpenStation, Abfahrtstafeln über OpenBoards.
// Liefert Gleis, Ist-Zeit und Ausfall zu einer Abfahrt, die Google als Verbindung vorgeschlagen hat.
// Schlüssel: ~/.config/klarsicht/db-api.env (DB_CLIENT_ID, DB_CLIENT_SECRET), Anwendung „Claude“ im Marketplace.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const BASE = 'https://apis.deutschebahn.com/db-api-marketplace/apis';
const KEY_FILE = join(homedir(), '.config', 'klarsicht', 'db-api.env');
const TIMEOUT_MS = 15_000;

export function readKeyFile(file) {
  return Object.fromEntries(
    readFileSync(file, 'utf8')
      .split('\n')
      .map((line) => line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/))
      .filter(Boolean)
      .map((m) => [m[1], m[2]]),
  );
}

async function call(path, { method = 'GET', body } = {}) {
  const { DB_CLIENT_ID: id, DB_CLIENT_SECRET: secret } = readKeyFile(KEY_FILE);
  if (!id || !secret) throw new Error(`DB-Schlüssel fehlen in ${KEY_FILE}`);
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'DB-Client-ID': id, 'DB-Api-Key': secret, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`DB-API HTTP ${response.status}: ${text.slice(0, 200)}`);
  return text;
}

const decodeXml = (s) =>
  s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** Bahnhöfe nach Namen: [{ name, eva }]. */
export async function searchStations(name, limit = 5) {
  const query = new URLSearchParams({ stopPlaceName: name, limit: String(limit) });
  const xml = await call(`/open-station/v1/netex?${query}`);
  const stations = [];
  for (const block of xml.split('<StopPlace ').slice(1)) {
    const stopPlace = block.split('</StopPlace>')[0];
    const nameMatch = stopPlace.match(/<Name[^>]*>([^<]+)/);
    const evaMatch = stopPlace.match(/<Key>EVA<\/Key>\s*<Value>(\d+)<\/Value>/);
    if (nameMatch && evaMatch) stations.push({ name: decodeXml(nameMatch[1].trim()), eva: evaMatch[1] });
  }
  return stations;
}

/** Google nennt „Hamburg Hauptbahnhof“, die DB „Hamburg Hbf“. */
export function dbStationName(googleName) {
  return googleName.replace(/Hauptbahnhof/i, 'Hbf').replace(/\s+/g, ' ').trim();
}

/** Linienname vergleichbar machen: „RE 7“, „RE7“ → „RE7“; „ICE 583“ → „ICE583“. */
export function lineKey(name) {
  return String(name ?? '').replace(/\s+/g, '').toUpperCase();
}

/**
 * Sucht die passende Abfahrt auf der DB-Tafel: gleiche Soll-Zeit (±1 Min) und gleiche Linie oder Zugnummer.
 * Rückgabe { platform, platformScheduled, delayMin, cancelled } oder null, wenn die DB nichts Passendes kennt.
 */
export async function liveDeparture({ stationName, scheduledIso, line, tripNumber }) {
  const hits = await searchStations(dbStationName(stationName));
  if (!hits.length) return null;
  const wanted = dbStationName(stationName).toLowerCase();
  const station = hits.find((h) => h.name.toLowerCase() === wanted) ?? hits[0];
  const scheduled = new Date(scheduledIso).getTime();
  const body = {
    stopPlaceOrStation: { evaNumbers: [station.eva] },
    timeWindow: { timeStart: new Date(scheduled - 2 * 60_000).toISOString(), timeEnd: new Date(scheduled + 2 * 60_000).toISOString() },
    maxViaStops: 0,
    languages: ['deu'],
  };
  const data = JSON.parse(await call('/open-boards/v1/departures', { method: 'POST', body }));
  const key = lineKey(line);
  const number = String(tripNumber ?? '').replace(/^0+/, '');
  const match = (data.departures ?? []).find((d) => {
    if (Math.abs(new Date(d.timeSchedule).getTime() - scheduled) > 60_000) return false;
    const t = d.transport ?? {};
    return (
      lineKey(t.journeyDescription) === key ||
      lineKey(t.line?.name) === key ||
      (number && String(t.journeyNumber) === number)
    );
  });
  if (!match) return null;
  return {
    platform: match.platform?.name ?? match.platformSchedule?.name ?? null,
    platformScheduled: match.platformSchedule?.name ?? null,
    delayMin: Math.round((new Date(match.time) - new Date(match.timeSchedule)) / 60_000),
    cancelled: Boolean(match.cancelled),
  };
}
