# STATE – Fedo v0.3 autonomer Lauf (2026-12-04)

Branch: `feat/buddy-factcheck-platforms` · Basislinie: `main @ b6c4279` (15/15 Regression grün)

| Workstream | Wer | Status |
|---|---|---|
| Welle 0: Contracts, Flags, ein Key, Cross-Browser-Build | Organisator (Claude) | **fertig**, Tag `v0.3-g0`, check grün (15/15, 17 Scraper-, 10 UI-Tests) |
| G0 Gate-Review | Codex Astra (read-only) | **BLOCK → 8 Fixes committet** (`v0.3-g0-fixed`); 3 Punkte gehören zu B/C/D |
| A Eval & Kalibrierung | Codex Astra, `.worktrees/a-eval` | läuft seit 13:35 |
| B Buddy UI | Claude-Subagent, `.worktrees/b-ui` | läuft seit 13:38 |
| C Fact-Check & KI-Medien | Claude-Subagent, `.worktrees/c-truth` | fertig (40/40 Tests), **Review durch Codex Astra läuft** |
| D Plattformen + Firefox-Video | Codex Sol, `.worktrees/d-platforms` | **gemerged**: Reddit, FB/IG (exp.), Web-Artikel, Plattform-Labels, Firefox-Audio, Video-Frames; 31/31 Tests; live auf den Seiten noch nicht geprüft |
| E Themen + Dashboard | Codex Sol, `.worktrees/e-topics` | **gemerged**: Klassifikator (75/75 eigene Fälle, echter Test folgt mit Team-A-Gold-Set), Themen-Dashboard; visuell noch nicht im Browser geprüft |
| Install-Anleitung alle Browser | Organisator | fertig: `docs/INSTALL.md` |

Rahmen: Laptop auf Akku, Disk 3,7 → 2,5 GB frei (1,6 GB Temp einer gestrigen Sitzung, nicht angefasst) → Worktrees teilen `node_modules` per Symlink, keine Browser-Downloads.
Nicht ohne Nutzer: Push, PR, `main` anfassen, Geld ausgeben, Keys anlegen.
