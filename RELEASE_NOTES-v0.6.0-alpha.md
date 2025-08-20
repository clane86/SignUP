Alpha v0.6.0 (2025-08-20)

Highlights
- Remote Control API (HTTP): list displays/signs, play by Sign ID, status.
- Live feedbacks: SSE + Socket.IO broadcast on play (Display, Editor, Mobile Switcher react instantly).
- Companion v4 module: Play Sign action + “Active Sign matches” feedback, variables.
- Dashboard: Restore Backup (upload .db with warning), existing Download Backup preserved.
- Editor: Name-first + sanitized Sign ID, live drag preview reordering, “Editor follows Play” toggle, centered titles, Back to Dashboard.
- Display: default centered text sizing/padding, no raw HTML.
- Docker/compose: clarified single-service prod, port conflict fixes.

Compatibility
- DB schema unchanged from v0.5.0-alpha; restore replaces entire DB file.
- RC API can be protected by RC_API_KEY env.

Artifacts
- companion-module-signup/pkg.tgz (offline module bundle for Companion v4)
