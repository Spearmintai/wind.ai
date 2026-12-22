# Playbook: Breaking Tech / Model Launch Audit (15-Minute Deep Check)

Use this workflow when a frontier AI lab, startup, or developer drops a viral model, framework, or claim (e.g. GPT-Ada, DeepSeek-R1, Claude 5.x, viral GitHub tool).

## Step 1 — Deep Federated Sweep + Automatic Sentiment Pulse
```bash
wind sweep "<model or product name>" --deep --since 72h
```
- `--deep` automatically extracts top HN comment trees, GitHub Issue threads, OpenReview forums, and full article text, AND calculates `sentiment_pulse`.
- **Read `sentiment_pulse` FIRST**: if the room mood is `fear_despair` ("two-tier AI", "depressing"), `skepticism_critique`, or `polarized`, lead your **Narrative / Sentiment (风向/媒体向)** lens with that exact emotion—never wait for the user to point it out!

## Step 2 — Pull Primary Technical Artifacts (Hop 2)
- Found a hot HN or GitHub discussion? Run:
  ```bash
  wind thread <hn-id-or-url> --limit 25
  ```
- Found a System Card, critic blog post, or pricing page? Run:
  ```bash
  wind read <url>
  wind diff <url-or-owner/repo>   # snapshot it now so stealth edits get caught later!
  ```
- Separate **Vendor Claims (unverified single-party benchmarks)** from **Independent Replications / Real API Access**.

## Step 3 — Compile Chronicle-First Dual Payloads
1. Put every milestone in strict UTC order in `timeline[]` (Launch → Community Backlash → Expert Critique → Independent Replication).
2. Contrast **Facts (`tldr_facts`)** vs **Narrative & Room Mood (`tldr_narrative`)**.
3. Run `wind compile <dossier.json> --strict --open`.
