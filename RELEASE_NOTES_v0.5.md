<PASTE THE NOTES BELOW>
Release notes (copy/paste)

Alpha v0.5

Big changes

Displays (formerly “signs” at top level). Each Display can have a playlist of Signs.

Edit page playlist: Play (live update), Edit (inline editor), drag-and-drop reordering.

Mobile Switcher (/mobile/:id): one-tap, large rounded buttons to switch the active sign; current sign highlights.

Display page now shows the active sign for a display and updates instantly on Play.

Editor & UI

Centered editor title; controls row (Text Color, Background, Font) on one line, left-aligned.

Cmd/Ctrl + Enter to Save.

Quill toolbar styled for dark UI (white icons, improved contrast).

Open Display button from the editor; supports Cmd/Ctrl-click to open in a new tab.

Display rendering

Always renders plain text (no raw HTML). Converts Quill HTML to real line breaks.

Default look: centered, bold, 10vw font in an 80vw container, fullscreen toggle.

Dashboard

Now manages Displays (create/rename/delete).

Better card styling; quick preview; Download Backup button.

Backend & persistence

SQLite schema:

displays(id, name, activeSignId, updatedAt)

display_signs(id, displayId, signId, name, message, textColor, bgColor, fontFamily, orderIndex, updatedAt)

New routes:

Displays: GET/POST/PUT/DELETE /api/displays, GET /api/displays/:displayId

Playlist: POST /api/displays/:displayId/signs, PUT/GET/DELETE /api/displays/:displayId/signs/:id

Reorder: POST /api/displays/:displayId/reorder (body { order: ["signId1","signId2",...] })

Play: POST /api/displays/:displayId/play/:id and GET /api/displays/:displayId/active

Socket.IO events: displays_update, playlist_update, display_play.

Backup: GET /api/backup (download SQLite snapshot).

Notes

If you had the earlier single-sign DB, this release uses new tables. (No automatic migration in this alpha.)

public/index.html title set to SignUP; pages set titles dynamically (Dashboard, Editor, Display, Switcher).