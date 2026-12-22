# Playbook: 3-Minute VC & Founder Due Diligence

Use this workflow right before a founder meeting, investment memo, or partnership call.

## Step 1 — 360° Parallel Sweep + Local Context Fusion
```bash
wind sweep "<company or founder name>" --deep --since 30d
wind whois <github-org-or-founder-handle>
wind recent --query "<company or founder>" --hours 720
wind ledger search "<company or founder>"
```
- Pulls public engineering velocity (GitHub stars/commits/issues), technical community skepticism (HN/Zhihu), and cross-references your own Chrome tabs & ingested WeChat/Slack drops!

## Step 2 — Separate Pitch Deck from Engineering Ground Truth
Build a crisp `.wind.md` Context Pack emphasizing:
1. **Verified Chronicle**: founding date, launch milestones, pivots, community turning points.
2. **Product vs. Hype Palette**: marketing claims vs. actual repo activity, license, user complaints, and prior art.
3. **3 Razor-Sharp Diligence Questions** to ask live in the meeting (derived directly from `open_unknowns[]`).

## Step 3 — Mount Context Pack for Live Call Prep
```bash
wind compile <dossier.json> --strict
wind packs show <slug>
```
