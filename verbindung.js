// Zugverbindung von A nach B: Google rechnet die Verbindung, die DB ergänzt Gleis, Verspätung und Ausfall.
// Ausgabe als knapper Text für Telegram/Claude.
import { findConnections, isLongDistance } from './google.js';
import { liveDeparture } from './live.js';

const BERLIN = 'Europe/Berlin';
const time = (d) => d.toLocaleTimeString('de-DE', { timeZone: BERLIN, hour: '2-digit', minute: '2-digit' });
const day = (d) => d.toLocaleDateString('de-DE', { timeZone: BERLIN, weekday: 'short', day: '2-digit', month: '2-digit' });
const station = (name) => String(name ?? '').replace(/Hauptbahnhof/i, 'Hbf');

function duration(from, to) {
  const minutes = Math.round((to - from) / 60_000);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')} h`;
}

/** „2026-12-14T07:00“ ohne Zeitzone gilt als Berliner Zeit; leer = jetzt. */
export function parseBerlin(value) {
  if (!value) return new Date();
  if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(value)) return new Date(value);
  const asUtc = new Date(`${value}Z`);
  if (Number.isNaN(asUtc.getTime())) throw new Error(`Zeit nicht lesbar: ${value}`);
  const berlinWall = new Date(asUtc.toLocaleString('en-US', { timeZone: BERLIN }));
  const utcWall = new Date(asUtc.toLocaleString('en-US', { timeZone: 'UTC' }));
  return new Date(asUtc.getTime() - (berlinWall - utcWall));
}

async function live(leg) {
  try {
    return await liveDeparture({ stationName: leg.from, scheduledIso: leg.departure.toISOString(), line: leg.line, tripNumber: leg.tripNumber });
  } catch {
    return null;
  }
}

/**
 * from/to: Orte wie in Google Maps; when: Date; mode 'abfahrt' | 'ankunft'; regional: nur Deutschlandticket.
 * Liefert Text: beste Verbindung mit Gleis/Verspätung je Zug, danach Alternativen.
 */
export async function connectionText({ from, to, when, mode = 'abfahrt', regional = false, count = 3 }) {
  const connections = await findConnections({ from, to, when, mode, regionalOnly: regional });
  const list = mode === 'ankunft'
    ? connections.filter((c) => c.arrival <= when).sort((a, b) => b.departure - a.departure)
    : connections.filter((c) => c.departure >= new Date(when.getTime() - 60_000));

  if (!list.length) {
    return regional
      ? `KEINE Deutschlandticket-Verbindung gefunden ${from} → ${to}. Google schlägt auf dieser Strecke nur Fernverkehr vor; reine Nahverkehrsketten kann diese Auskunft dann nicht sicher rechnen (Hinweis: DB Navigator, „Nur Nahverkehr“).`
      : `Keine Verbindung gefunden ${from} → ${to}.`;
  }

  const [best, ...rest] = list;
  const infos = await Promise.all(best.legs.map(live));
  const changes = best.legs.length - 1;
  const lines = [
    `${station(best.legs[0].from)} → ${station(best.legs.at(-1).to)} · ${day(best.departure)}${best.legs.some(isLongDistance) ? '' : ' · gilt mit Deutschlandticket'}`,
    `BESTE: ${time(best.departure)} → ${time(best.arrival)} · ${duration(best.departure, best.arrival)} · ${changes ? `${changes}× umsteigen` : 'direkt'}`,
  ];
  best.legs.forEach((leg, i) => {
    const info = infos[i];
    let line = `- ${leg.line} ${time(leg.departure)} ab ${station(leg.from)}`;
    if (info?.platform) {
      const moved = info.platformScheduled && info.platformScheduled !== info.platform;
      line += ` · Gleis ${info.platform}${moved ? ` (GEÄNDERT, statt ${info.platformScheduled})` : ''}`;
    }
    if (info?.cancelled) line += ' · FÄLLT AUS';
    else if (info?.delayMin > 0) line += ` · +${info.delayMin} Min`;
    else if (info) line += ' · pünktlich';
    else line += ' · (noch keine Live-Daten der DB)';
    line += ` → an ${time(leg.arrival)} ${station(leg.to)}`;
    lines.push(line);
  });
  if (best.fare) lines.push(`Preis laut Google: ${best.fare}`);
  const others = rest.slice(0, Math.max(0, count - 1));
  if (others.length) {
    lines.push(mode === 'ankunft' ? 'FRÜHERE:' : 'DANACH:');
    for (const c of others) {
      const n = c.legs.length - 1;
      const ticket = c.legs.some(isLongDistance) ? '' : ' · Deutschlandticket';
      lines.push(`- ${time(c.departure)} → ${time(c.arrival)} · ${n ? `${n}× um` : 'direkt'} · ${c.legs.map((l) => l.line).join(', ')}${ticket}`);
    }
  }
  return lines.join('\n');
}
