const {
  InstanceBase,
  runEntrypoint,
  InstanceStatus,
} = require('@companion-module/base')
const io = require('socket.io-client')

class SignUpInstance extends InstanceBase {
  constructor(internal) {
    super(internal)
    this.config = {}
    this.socket = null
    this.displayNameById = new Map()
    this.displayIdByName = new Map()
    this.activeByDisplayId = new Map() // displayId -> { signId, name }
  }

  /*** Companion lifecycle ***/
  async init(config) {
    this.config = config
    this.updateStatus(InstanceStatus.Connecting)

    await this.refreshDisplays()
    this.initActions()
    this.initFeedbacks()
    this.initVariables()

    this.connectSocket()
    // initial active states
    await this.refreshAllStatuses().catch(() => {})
  }

  async destroy() {
    if (this.socket) {
      try { this.socket.close() } catch {}
      this.socket = null
    }
  }

  async configUpdated(config) {
    this.config = config
    await this.refreshDisplays().catch(() => {})
    this.connectSocket()
    this.checkFeedbacks('active_sign')
  }

  getConfigFields() {
    return [
      { type: 'static-text', id: 'info', label: 'Info', value: 'Control SignUP displays (actions + live feedback via Socket.IO). Host & port should point to your SignUP server.' },
      { type: 'textinput', id: 'host', label: 'Host', width: 6, default: 'localhost', regex: this.REGEX_SOMETHING },
      { type: 'number', id: 'port', label: 'Port', width: 3, default: 5173, min: 1, max: 65535 },
      { type: 'textinput', id: 'apiKey', label: 'RC API Key (optional)', width: 6 },
    ]
  }

  /*** Actions ***/
  initActions() {
    this.setActionDefinitions({
      play_sign: {
        name: 'Play Sign',
        options: [
          { type: 'textinput', id: 'display', label: 'Display (id or exact name)', default: '' },
          { type: 'textinput', id: 'sign', label: 'Sign ID', default: '' },
        ],
        callback: async (evt) => {
          const display = (evt.options.display || '').trim()
          const sign = (evt.options.sign || '').trim()
          if (!display || !sign) return
          try {
            const url = this.url('/api/rc/v1/play')
            const headers = { 'Content-Type': 'application/json' }
            if (this.config.apiKey) headers['X-API-Key'] = this.config.apiKey
            const resp = await fetch(url, {
              method: 'POST',
              headers,
              body: JSON.stringify({ display, sign }),
            })
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
            // optimistic: if we just played, feedback will update via socket shortly
          } catch (e) {
            this.log('error', `Play failed: ${e}`)
            this.updateStatus(InstanceStatus.UnknownError, `Play failed: ${e}`)
          }
        },
      },
    })
  }

  /*** Feedbacks ***/
  initFeedbacks() {
    this.setFeedbackDefinitions({
      active_sign: {
        name: 'Active Sign matches',
        type: 'boolean',
        description: 'Turns true when the display’s active sign matches Sign ID',
        options: [
          { type: 'textinput', id: 'display', label: 'Display (id or exact name)', default: '' },
          { type: 'textinput', id: 'sign', label: 'Sign ID to match', default: '' },
        ],
        defaultStyle: { color: 0xFFFFFF, bgcolor: 0x007A3D }, // bright green
        callback: (fb) => {
          const displaySel = (fb.options.display || '').trim()
          const signWanted = (fb.options.sign || '').trim()
          if (!displaySel || !signWanted) return false

          const did = this.normalizeDisplaySelector(displaySel)
          if (!did) return false

          const cur = this.activeByDisplayId.get(did)
          return !!(cur && cur.signId === signWanted)
        },
      },
    })
  }

  /*** Variables ***/
  initVariables() {
    this.setVariableDefinitions([
      { variableId: 'last_display_id', name: 'Last event display id' },
      { variableId: 'last_display_name', name: 'Last event display name' },
      { variableId: 'last_active_sign_id', name: 'Last event active sign id' },
      { variableId: 'last_active_sign_name', name: 'Last event active sign name' },
    ])
  }

  /*** Socket.IO live events ***/
  connectSocket() {
    try {
      if (this.socket) {
        try { this.socket.close() } catch {}
        this.socket = null
      }
      const url = `http://${this.config.host}:${this.config.port}`
      const sock = io(url, { transports: ['websocket', 'polling'] })
      this.socket = sock

      sock.on('connect', () => {
        this.updateStatus(InstanceStatus.Ok)
      })

      sock.on('connect_error', (err) => {
        this.log('warn', `socket connect error: ${err?.message || err}`)
        this.updateStatus(InstanceStatus.ConnectionFailure, `${err?.message || err}`)
      })

      sock.on('display_play', (payload) => {
        // payload: { displayId, sign: { id, signId, name, ... } | null }
        if (!payload || !payload.displayId) return
        const did = payload.displayId
        const name = this.displayNameById.get(did) || did
        if (payload.sign) {
          this.activeByDisplayId.set(did, { signId: payload.sign.signId, name: payload.sign.name })
          this.setVariableValues({
            last_display_id: did,
            last_display_name: name,
            last_active_sign_id: payload.sign.signId,
            last_active_sign_name: payload.sign.name,
          })
        } else {
          this.activeByDisplayId.delete(did)
          this.setVariableValues({
            last_display_id: did,
            last_display_name: name,
            last_active_sign_id: '',
            last_active_sign_name: '',
          })
        }
        this.checkFeedbacks('active_sign')
      })
    } catch (e) {
      this.updateStatus(InstanceStatus.UnknownError, `socket init failed`)
      this.log('error', `socket init failed: ${e}`)
    }
  }

  /*** Helpers ***/
  url(pathname) {
    return `http://${this.config.host}:${this.config.port}${pathname}`
  }

  normalizeDisplaySelector(sel) {
    // If it's a known name, return id; if it looks like an id, return as is.
    const maybeId = this.displayIdByName.get(sel) || sel
    // UUID-ish or existing id map
    if (this.displayNameById.has(maybeId)) return maybeId
    // try hard-refresh layouts
    return null
  }

  async refreshDisplays() {
    try {
      const headers = {}
      if (this.config.apiKey) headers['X-API-Key'] = this.config.apiKey
      const r = await fetch(this.url('/api/rc/v1/displays'), { headers })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const rows = await r.json()
      this.displayNameById.clear()
      this.displayIdByName.clear()
      for (const d of rows) {
        this.displayNameById.set(d.id, d.name)
        this.displayIdByName.set(d.name, d.id)
      }
    } catch (e) {
      this.log('warn', `refreshDisplays failed: ${e}`)
    }
  }

  async statusForDisplay(displaySel) {
    try {
      const headers = {}
      if (this.config.apiKey) headers['X-API-Key'] = this.config.apiKey
      const r = await fetch(this.url(`/api/rc/v1/status?display=${encodeURIComponent(displaySel)}`), { headers })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return await r.json()
    } catch {
      return null
    }
  }

  async refreshAllStatuses() {
    // Seed feedback state on startup so buttons color immediately
    for (const [did, name] of this.displayNameById.entries()) {
      const st = await this.statusForDisplay(did)
      if (st && st.active) {
        this.activeByDisplayId.set(did, { signId: st.active.signId, name: st.active.name })
      } else {
        this.activeByDisplayId.delete(did)
      }
    }
    this.checkFeedbacks('active_sign')
  }
}

runEntrypoint(SignUpInstance)
