## SignUP

Control your SignUP Display Server from Bitfocus Companion.  
Switch the currently playing **Sign** on a **Display**, and get **live feedback** when the active sign changes.

---

### Requirements
- SignUP server reachable over HTTP (default `http://<host>:5173`).
- Optional: `RC_API_KEY` set on the server. If set, you must enter the same key in the connection config.

---

### Configuration (Connection settings)
- **Host**: IP/DNS of your SignUP server (e.g. `192.168.1.50`).
- **Port**: HTTP port mapped to the app (`5173` by default).
- **RC API Key** *(optional)*: Only if your server sets `RC_API_KEY`.

> The module connects via **Socket.IO** for live events (`display_play`) and uses HTTP for actions.

---

### Actions
**Play Sign**  
Switch a Display to a specific Sign (by **Sign ID**).

- **Display**: Display **ID** or **exact Display Name** (e.g. `Traffic Light`).
- **Sign**: **Sign ID** (sanitized: letters, numbers, `_` or `-`).

---

### Feedbacks
**Active Sign matches** *(boolean)*  
True (colors the button) when the Display’s active sign equals the configured **Sign ID**.

- **Display**: Display **ID** or **exact name**  
- **Sign**: **Sign ID** to match

---

### Variables
- **`$(signup.last_display_id)`** – last event’s display id  
- **`$(signup.last_display_name)`** – last event’s display name  
- **`$(signup.last_active_sign_id)`** – last event’s active sign id  
- **`$(signup.last_active_sign_name)`** – last event’s active sign name

---

### Tips
- Use the Dashboard/Editor to look up **Sign IDs** (we sanitize them to letters, numbers, `_`, `-`).
- For security, set `RC_API_KEY` on the server and the same key in this connection.

---

### Troubleshooting
- **No feedbacks updating**: Ensure your server is reachable and `display_play` events are emitted (module uses Socket.IO).
- **401 Unauthorized**: Add the correct **RC API Key** to the connection (or unset it on the server for open LAN use).
- **Can’t find display by name**: Use the **exact** Display Name or the Display **ID**.

---

### Change log
- **0.1.0** – Initial release: Play Sign action, Active Sign feedback, live events, variables.
