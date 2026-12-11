# AGENTS.md – klarsicht-bahn-mcp-oss

Gilt für Codex und (über `@AGENTS.md` in CLAUDE.md) für Claude Code.

## Zweck
MCP server for live Deutsche Bahn station boards (departures, arrivals, platforms, delays) via DB API Marketplace

Bereich: Kunden- oder Produktprojekt. Zugriff laut Rollen-Matrix: Balthasar (Owner), Sina verwaltet.

## Regeln
- GitHub ist die einzige Quelle der Wahrheit. Firmenwissen gehört nach `Klarsicht-LLC/klarsicht-brain` (per PR), nie nur in Claude- oder Codex-Memory.
- Änderungen nur über Branch und Pull Request, kein direkter Push auf den Default-Branch.
- Keine Secrets, Passwörter, Tokens oder Kontoauszüge committen. Fundstellen nur mit Datei und Zeile melden.
- Privates (Familie, Gesundheit, private Finanzen) gehört nie in dieses Repo.

## Firmenregeln
Es gelten zusätzlich die Firmenregeln aus `Klarsicht-LLC/klarsicht-brain/AGENTS.md` (Quelle der Wahrheit, PR-Pflicht, keine Secrets, Privates nie in Firmen-Repos, nichts nach außen ohne Freigabe zum Wortlaut). Bei Widerspruch gelten die Firmenregeln.
