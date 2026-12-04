# Übergabe: Fedo v0.3, 2026-12-04

_Wird während des Laufs gefüllt. Stand: Lauf gestartet._

## Braucht dich (max. drei, jeweils ja/nein)

## Fertig und geprüft

## Fertig, nicht geprüft

## Hat nicht geklappt

## Entscheidungen, die ich für dich getroffen habe
- Neue Features sind standardmäßig **an** (Fact-Check, KI-Banner, Reddit, „Seite prüfen“), Facebook/Instagram **aus** (experimentell). Grund: einfache Demo, und alles bleibt im Lokal-Modus offline.
- Ein Key für alles: `OPENROUTER_API_KEY` in `.env` füllt alle Cloud-Endpunkte. Der Key aus deiner Shell wird **nicht** automatisch verwendet, damit er nicht versehentlich in einen Build kompiliert wird.
- Fact-Checks und Video-Audio laufen nur im Cloud-Modus. Lokal-Modus = nichts verlässt den Browser (Fix nach Astra-Review).
- Webseiten nur auf Klick („Diese Seite prüfen“ / Rechtsklick „Mit Fedo prüfen“), keine Dauer-Rechte für alle Seiten.
- Release-ZIPs werden verweigert, wenn ein Key im Build steckt.

## Wo alles liegt
- Branch `feat/buddy-factcheck-platforms`, Plan: `docs/plan/AGENT_PLAN.md`, Status: `docs/plan/STATE.md`
