# STATE – Fedo v0.3 autonomer Lauf (2026-12-04)

Branch: `feat/buddy-factcheck-platforms` · Basislinie: `main @ b6c4279` (15/15 Regression grün)

| Workstream | Wer | Status |
|---|---|---|
| Welle 0: Contracts, Flags, ein Key, Cross-Browser-Build | Organisator (Claude) | **fertig**, Tag `v0.3-g0`, check grün (15/15, 17 Scraper-, 10 UI-Tests) |
| G0 Gate-Review | Codex Astra (read-only) | **BLOCK → 8 Fixes committet** (`v0.3-g0-fixed`); 3 Punkte gehören zu B/C/D |
| A Eval & Kalibrierung | Codex Astra, `.worktrees/a-eval` | **gemerged**: Gold-Sets (128 Posts, 48 Claims), Metriken, SemEval-Importer, Kalibrierung (hinter Flag). Erstmessung lokale Engine: Macro-F1 0,415 |
| A2 Lokales Lexikon (Recall) | Codex Sol | **gemerged**: Dev 0,45 → 0,89, Holdout nur 0,335 → 0,356 (passt sich an Dev an; keine neuen Fehlalarme, 15/15) |
| E Fix 1: Themen generalisieren | Codex Sol | **gemerged**: Dev 0,92, Holdout 0,29 (ehrlich dokumentiert); in Cloud entscheiden Jev-Themenfragen |
| B Buddy UI | Claude-Subagent, `.worktrees/b-ui` | **gemerged** nach Fix-Runde (41/41), Buddy ist Standard-Layout, Tag `v0.3-g2` |
| C Fact-Check & KI-Medien | Claude-Subagent | **gemerged** nach 2 Fix-Runden (53/53 Tests); offen dokumentiert: Detektor-Anbieter löst private DNS-Namen selbst auf (kein Risiko fürs Heimnetz) |
| D Plattformen + Firefox-Video | Codex Sol, `.worktrees/d-platforms` | **gemerged**: Reddit, FB/IG (exp.), Web-Artikel, Plattform-Labels, Firefox-Audio, Video-Frames; 31/31 Tests; live auf den Seiten noch nicht geprüft |
| E Themen + Dashboard | Codex Sol, `.worktrees/e-topics` | **gemerged**: Klassifikator (75/75 eigene Fälle, echter Test folgt mit Team-A-Gold-Set), Themen-Dashboard; visuell noch nicht im Browser geprüft |
| Install-Anleitung alle Browser | Organisator | fertig: `docs/INSTALL.md` |

Rahmen: Laptop auf Akku, Disk 3,7 → 2,5 GB frei (1,6 GB Temp einer gestrigen Sitzung, nicht angefasst) → Worktrees teilen `node_modules` per Symlink, keine Browser-Downloads.
Nicht ohne Nutzer: Push, PR, `main` anfassen, Geld ausgeben, Keys anlegen.

| G2 Abschluss-Gate | Codex Astra | **BLOCK (10 Punkte)** → Glue-Fixes vom Organisator (Commit `170be50`), Scraper-Fixes von Codex Sol (`.worktrees/g2-scraper`), danach Re-Check |

| Sprachen (EN Quelle, DE komplett, Auswahl im Popup) | fertig, getestet, Commit `e4f366f` | Astra: BLOCK → 11 von 14 behoben, 3 bewusst gelassen (`reports/gate-g2-i18n-fixes.md`), Runde 2/2 |
