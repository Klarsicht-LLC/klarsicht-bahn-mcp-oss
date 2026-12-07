// Zugriff auf die DB-API (DB API Marketplace): Bahnhofssuche über OpenStation,
// Abfahrts- und Ankunftstafeln über OpenBoards. Nur lesend.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const BASE = 'https://apis.deutschebahn.com/db-api-marketplace/apis';
const KEY_FILE = join(homedir(), '.config', 'klarsicht', 'db-api.env');
const TIMEOUT_MS = 20000;

function loadCredentials() {
  let text;
  try {
    text = readFileSync(KEY_FILE, 'utf8');
  } catch {
    throw new Error(`Schlüsseldatei fehlt: ${KEY_FILE} (DB_CLIENT_ID, DB_CLIENT_SECRET).`);
  }
  const values = Object.fromEntries(
    text.split('\n').map((line) => line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/)).filter(Boolean).map((m) => [m[1], m[2]]),
  );
  if (!values.DB_CLIENT_ID || !values.DB_CLIENT_SECRET) {
    throw new Error(`In ${KEY_FILE} fehlen DB_CLIENT_ID oder DB_CLIENT_SECRET.`);
  }
  return { id: values.DB_CLIENT_ID, secret: values.DB_CLIENT_SECRET };
}

async function call(path, { method = 'GET', body } = {}) {
  const { id, secret } = loadCredentials();
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'DB-Client-ID': id,
      'DB-Api-Key': secret,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await response.text();
  if (!response.ok) {
    let detail = text.slice(0, 300);
    try {
      const parsed = JSON.parse(text);
      detail = parsed.detail || parsed.moreInformation || parsed.title || detail;
    } catch {
      // Antwort war kein JSON, Rohtext reicht.
    }
    throw new Error(`DB-API antwortet mit HTTP ${response.status}: ${detail}`);
  }
  return text;
}

function decodeXml(s) {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** Sucht Bahnhöfe nach Namen. Liefert Name, EVA-Nummer und Stada-Nummer. */
export async function searchStations(name, limit = 8) {
  const query = new URLSearchParams({ stopPlaceName: name, limit: String(limit) });
  const xml = await call(`/open-station/v1/netex?${query}`);
  const stations = [];
  for (const block of xml.split('<StopPlace ').slice(1)) {
    const stopPlace = block.split('</StopPlace>')[0];
    const nameMatch = stopPlace.match(/<Name[^>]*>([^<]+)/);
    const evaMatch = stopPlace.match(/<Key>EVA<\/Key>\s*<Value>(\d+)<\/Value>/);
    const stadaMatch = stopPlace.match(/<PrivateCode type="https:\/\/daten\.bahnhof\.de\/namespace\/stada\/">(\d+)</);
    if (nameMatch && evaMatch) {
      stations.push({ name: decodeXml(nameMatch[1].trim()), eva: evaMatch[1], stada: stadaMatch?.[1] });
    }
  }
  return stations;
}

/** Nimmt eine EVA-Nummer direkt oder sucht den Bahnhof per Namen (bester Treffer). */
export async function resolveStation(input) {
  const trimmed = String(input).trim();
  if (/^\d{6,8}$/.test(trimmed)) return { name: trimmed, eva: trimmed };
  const hits = await searchStations(trimmed);
  if (hits.length === 0) throw new Error(`Kein Bahnhof gefunden für „${trimmed}“.`);
  const lower = trimmed.toLowerCase();
  return hits.find((h) => h.name.toLowerCase() === lower) ?? hits[0];
}

function berlinTime(iso) {
  return new Date(iso).toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });
}

function berlinDate(iso) {
  return new Date(iso).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', weekday: 'short', day: '2-digit', month: '2-digit' });
}

function stopName(stopPlaces, eva) {
  const stop = stopPlaces.get(eva);
  return stop?.localizedNames?.find((n) => n.language === 'deu')?.name ?? stop?.localizedNames?.[0]?.name ?? eva;
}

function messageTexts(messages) {
  // Alle Kategorien außer den reinen Ausstattungsmerkmalen (attributes) sind Hinweise für Reisende.
  const texts = new Map();
  for (const [category, list] of Object.entries(messages ?? {})) {
    if (category === 'attributes' || !Array.isArray(list)) continue;
    for (const message of list) {
      const text = message.descriptions?.find((d) => d.language === 'deu')?.text ?? message.descriptions?.[0]?.text;
      if (text && message.messageID !== undefined) texts.set(message.messageID, text);
    }
  }
  return texts;
}

/**
 * Abfahrts- oder Ankunftstafel.
 * kind: 'departures' | 'arrivals'; start: ISO-Zeit oder leer (jetzt); minutes: Länge des Zeitfensters.
 */
export async function board(kind, stationInput, { start, minutes = 60, onlyLongDistance = false } = {}) {
  const station = await resolveStation(stationInput);
  const from = start ? new Date(start) : new Date();
  if (Number.isNaN(from.getTime())) throw new Error(`Ungültige Startzeit: ${start}`);
  const to = new Date(from.getTime() + Math.min(Math.max(minutes, 5), 240) * 60000);

  const body = {
    stopPlaceOrStation: { evaNumbers: [station.eva] },
    timeWindow: { timeStart: from.toISOString(), timeEnd: to.toISOString() },
    maxViaStops: 3,
    languages: ['deu'],
  };
  if (onlyLongDistance) body.transportTypes = ['HIGH_SPEED_TRAIN', 'INTERCITY_TRAIN', 'INTER_REGIONAL_TRAIN'];

  const data = JSON.parse(await call(`/open-boards/v1/${kind}`, { method: 'POST', body }));
  const entries = data[kind] ?? [];
  const stopPlaces = new Map((data.stopPlaces ?? []).map((s) => [s.evaNumber, s]));
  const hints = messageTexts(data.messages);
  const isDeparture = kind === 'departures';

  const lines = entries.map((e) => {
    const delay = Math.round((new Date(e.time) - new Date(e.timeSchedule)) / 60000);
    const t = e.transport ?? {};
    const name = t.journeyDescription ?? `${t.category ?? ''} ${t.journeyNumber ?? ''}`.trim();
    const endpointEvas = isDeparture
      ? (t.direction?.stopPlaces ?? []).map((s) => s.evaNumber)
      : [e.journeyInfo?.origin?.evaNumber];
    if (isDeparture && endpointEvas.length === 0) endpointEvas.push(e.journeyInfo?.destination?.evaNumber);
    const endpoint = endpointEvas.filter(Boolean).map((eva) => stopName(stopPlaces, eva)).join(' / ');
    const platform = e.platform?.name ?? e.platformSchedule?.name;
    const platformChanged = e.platform?.name && e.platformSchedule?.name && e.platform.name !== e.platformSchedule.name;
    const via = (t.via ?? []).slice(0, 3).map((v) => stopName(stopPlaces, v.evaNumber));

    let line = `${berlinTime(e.timeSchedule)}`;
    if (e.cancelled) line += ' FÄLLT AUS';
    else if (delay > 0) line += ` (+${delay}, jetzt ${berlinTime(e.time)})`;
    line += ` ${name} ${isDeparture ? '→' : '←'} ${endpoint || '?'}`;
    if (platform) line += ` · Gleis ${platform}${platformChanged ? ` (statt ${e.platformSchedule.name})` : ''}`;
    if (via.length) line += ` · über ${via.join(', ')}`;
    if (e.additional) line += ' · Zusatzhalt';
    for (const r of e.replacedBy ?? []) line += ` · Ersatz: ${r.journeyDescription ?? r.category ?? 'Ersatzzug'}`;
    const notes = (e.messages ?? []).map((id) => hints.get(id)).filter(Boolean);
    if (notes.length) line += `\n    Hinweis: ${[...new Set(notes)].join(' | ')}`;
    return line;
  });

  const stationName = data.stations?.[0]?.localizedNames?.[0]?.name ?? stopName(stopPlaces, station.eva) ?? station.name;
  const head = `${isDeparture ? 'Abfahrten' : 'Ankünfte'} ${stationName}, ${berlinDate(from.toISOString())} ${berlinTime(from.toISOString())}–${berlinTime(to.toISOString())}`;
  return entries.length ? `${head}\n${lines.join('\n')}` : `${head}\nKeine Züge in diesem Zeitfenster.`;
}
