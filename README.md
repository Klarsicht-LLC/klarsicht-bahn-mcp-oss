# klarsicht-bahn-mcp

MCP server (stdio) for live Deutsche Bahn station boards via the
[DB API Marketplace](https://developers.deutschebahn.com/): OpenStation (station search)
and OpenBoards (live departures/arrivals, platforms, delays, cancellations, notices).

Tools: `bahn_bahnhof_suchen` (station search), `bahn_abfahrten` (departures),
`bahn_ankuenfte` (arrivals). Read-only: no prices, no booking.

## Setup

1. Create an application in the DB API Marketplace and subscribe to OpenBoards (Free) and OpenStation.
2. Put the credentials in `~/.config/klarsicht/db-api.env`:
   ```
   DB_CLIENT_ID=...
   DB_CLIENT_SECRET=...
   ```
3. Install and register with Claude Code:
   ```
   npm install
   claude mcp add klarsicht-bahn -s user -- node $PWD/server.js
   ```

Live test: `npm test`

## Optional: connections via Google Routes

`cli.js` / `verbindung.js` add a `bahn` command line for train connections
(Google Routes API for the route, DB OpenBoards for platform and delay).
Key in `~/.config/klarsicht/google-routes.env` as `GOOGLE_ROUTES_API_KEY`.

## Deutsch

MCP-Server für Bahnhofstafeln der Deutschen Bahn: Bahnhof suchen, Abfahrten und Ankünfte live
mit Gleis, Verspätung, Ausfällen und Hinweisen. Nur lesend.

## License

MIT, © 2026 Klarsicht LLC
