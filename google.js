// Zugverbindungen über die Google Routes API (travelMode TRANSIT). Die DB bietet keine öffentliche
// Verbindungssuche; Gleis und Verspätung kommen danach von der DB (live.js).
// Schlüssel: ~/.config/klarsicht/google-routes.env (GOOGLE_ROUTES_API_KEY), nur für routes.googleapis.com,
// Projekt „Klarsicht LLC“, Tagesgrenze 300 Abfragen (Gratismenge 10.000 je Monat, Stand 23.11.2026).
import { homedir } from 'node:os';
import { join } from 'node:path';
import { readKeyFile } from './live.js';

const KEY_FILE = join(homedir(), '.config', 'klarsicht', 'google-routes.env');
const URL = 'https://routes.googleapis.com/directions/v2:computeRoutes';
const FIELDS = [
  'routes.legs.steps.travelMode',
  'routes.legs.steps.staticDuration',
  'routes.legs.steps.transitDetails',
  'routes.localizedValues',
].join(',');

// Fernverkehr, der mit dem Deutschlandticket nicht fährt. Google nennt ICE/IC oft nur „HEAVY_RAIL“,
// deshalb zählt zusätzlich der Linienname.
const LONG_DISTANCE_TYPES = new Set(['HIGH_SPEED_TRAIN', 'LONG_DISTANCE_TRAIN']);
const LONG_DISTANCE_NAME = /^(ICE|IC|EC|ECE|RJ|RJX|NJ|EN|TGV|FLX|WB|THA|EST)\b/i;

export function isLongDistance(leg) {
  return LONG_DISTANCE_TYPES.has(leg.vehicleType) || LONG_DISTANCE_NAME.test(leg.line ?? '');
}

/**
 * Verbindungen von → nach. when: Date; mode: 'abfahrt' | 'ankunft'; regionalOnly: nur Nahverkehr.
 * Liefert nach Abfahrt sortierte, entdoppelte Verbindungen.
 */
export async function findConnections({ from, to, when, mode = 'abfahrt', regionalOnly = false }) {
  const { GOOGLE_ROUTES_API_KEY: key } = readKeyFile(KEY_FILE);
  if (!key) throw new Error(`Google-Schlüssel fehlt in ${KEY_FILE}`);
  const body = {
    origin: { address: from },
    destination: { address: to },
    travelMode: 'TRANSIT',
    computeAlternativeRoutes: true,
    languageCode: 'de',
    regionCode: 'de',
    transitPreferences: { allowedTravelModes: ['TRAIN', 'RAIL'] },
    [mode === 'ankunft' ? 'arrivalTime' : 'departureTime']: when.toISOString(),
  };
  const response = await fetch(URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': FIELDS },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Google HTTP ${response.status}: ${data.error?.message ?? 'ohne Meldung'}`);

  const all = (data.routes ?? []).map(toConnection).filter((c) => c.legs.length > 0);
  const filtered = regionalOnly ? all.filter((c) => !c.legs.some(isLongDistance)) : all;
  return dedupe(filtered).sort((a, b) => a.departure - b.departure);
}

function toConnection(route) {
  const steps = route.legs?.flatMap((leg) => leg.steps ?? []) ?? [];
  const legs = steps
    .filter((s) => s.travelMode === 'TRANSIT' && s.transitDetails)
    .map(({ transitDetails: t }) => ({
      line: t.transitLine?.nameShort ?? t.transitLine?.name ?? t.transitLine?.vehicle?.name?.text ?? 'Zug',
      vehicleType: t.transitLine?.vehicle?.type,
      headsign: t.headsign,
      tripNumber: t.tripShortText,
      from: t.stopDetails?.departureStop?.name,
      to: t.stopDetails?.arrivalStop?.name,
      departure: new Date(t.stopDetails?.departureTime),
      arrival: new Date(t.stopDetails?.arrivalTime),
      stops: t.stopCount,
    }));
  return {
    legs,
    departure: legs[0]?.departure,
    arrival: legs.at(-1)?.arrival,
    fare: route.localizedValues?.transitFare?.text ?? null,
  };
}

// Google liefert denselben Zug oft doppelt (einmal je Verkehrsverbund).
function dedupe(connections) {
  const seen = new Map();
  for (const c of connections) {
    const key = c.legs.map((l) => `${l.line}@${l.departure.getTime()}`).join('|');
    const known = seen.get(key);
    if (!known || (!known.fare && c.fare)) seen.set(key, c);
  }
  return [...seen.values()];
}
