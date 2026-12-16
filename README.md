# WASL — وَصْل

WASL is a cross-platform communication application defined by the approved Arabic specification supplied by the project owner.

## Source of truth
- Product requirements: `WASL_Complete_Specifications_AR_FIXED(1).pdf` (13 pages).
- This repository is the only codebase for WASL: `animosalaya-maker/WhatsApp`.
- Do not import code, assets, configuration, or history from unrelated projects.

## Product scope
The approved specification covers accounts and identity, messaging, privacy and security, availability and calls, Stories, WASL LIVE, WASL REELS, communities and channels, business accounts, AI assistant, administration, and operations.

## Confirmed infrastructure constraints
- Hosting must be on Hetzner only.
- The specification names Coolify, PostgreSQL, Redis, WebSocket, WebRTC, and STUN/TURN as infrastructure components.
- Mobile push notifications must account for Apple APNs and Firebase/FCM.
- Deployment, monitoring, backups, and security must be designed before production launch.

## Current delivery phase
Phase 1 — Foundation and accounts.

## Engineering rules
- Follow the approved specification; do not silently add or remove product requirements.
- Keep secrets out of Git.
- Never commit real credentials, tokens, private keys, or production connection strings.
- Prefer small, reviewable changes and test each phase before moving forward.
- Record unresolved technical choices rather than guessing.
