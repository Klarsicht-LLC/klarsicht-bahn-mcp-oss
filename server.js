#!/usr/bin/env node
// MCP-Server (stdio) für Bahnhofstafeln der Deutschen Bahn. Schlüssel: ~/.config/klarsicht/db-api.env
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { board, searchStations } from './bahn.js';

const server = new McpServer({ name: 'klarsicht-bahn', version: '0.1.0' });

function wrap(fn) {
  return async (args) => {
    try {
      return { content: [{ type: 'text', text: await fn(args) }] };
    } catch (error) {
      return { content: [{ type: 'text', text: `Fehler: ${error.message}` }], isError: true };
    }
  };
}

const boardInput = {
  bahnhof: z.string().describe('Bahnhofsname (z. B. "Stuttgart Hbf", "Rendsburg") oder EVA-Nummer.'),
  ab: z
    .string()
    .optional()
    .describe('Startzeit ISO 8601 mit Zeitzone, z. B. "2026-12-14T07:00:00+01:00". Leer = jetzt.'),
  minuten: z.number().int().optional().describe('Länge des Zeitfensters in Minuten (5 bis 240, Standard 60).'),
  nur_fernverkehr: z.boolean().optional().describe('Nur ICE, IC/EC und IRE. Standard: alle Schienenzüge inkl. S-Bahn.'),
};

server.registerTool(
  'bahn_bahnhof_suchen',
  {
    title: 'Bahnhof suchen',
    description: 'Sucht Bahnhöfe der DB nach Namen und liefert Name, EVA-Nummer und Stada-Nummer.',
    inputSchema: { name: z.string().describe('Bahnhofsname oder Teil davon.') },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  wrap(async ({ name }) => {
    const hits = await searchStations(name);
    return hits.length
      ? hits.map((h) => `${h.name} · EVA ${h.eva}${h.stada ? ` · Stada ${h.stada}` : ''}`).join('\n')
      : `Kein Bahnhof gefunden für „${name}“.`;
  }),
);

server.registerTool(
  'bahn_abfahrten',
  {
    title: 'Abfahrtstafel',
    description:
      'Live-Abfahrtstafel eines Bahnhofs (DB OpenBoards): Soll- und Ist-Zeit, Verspätung, Gleis und Gleiswechsel, Ausfälle, Ersatzzüge, Hinweise. Nur Anzeige, keine Verbindungssuche, keine Preise, keine Buchung.',
    inputSchema: boardInput,
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  wrap(({ bahnhof, ab, minuten, nur_fernverkehr }) =>
    board('departures', bahnhof, { start: ab, minutes: minuten, onlyLongDistance: nur_fernverkehr }),
  ),
);

server.registerTool(
  'bahn_ankuenfte',
  {
    title: 'Ankunftstafel',
    description: 'Live-Ankunftstafel eines Bahnhofs (DB OpenBoards), Aufbau wie bahn_abfahrten.',
    inputSchema: boardInput,
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  wrap(({ bahnhof, ab, minuten, nur_fernverkehr }) =>
    board('arrivals', bahnhof, { start: ab, minutes: minuten, onlyLongDistance: nur_fernverkehr }),
  ),
);

await server.connect(new StdioServerTransport());
process.stdin.on('close', () => process.exit(0));
