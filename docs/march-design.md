# Plan: Source UX Polish and First-Pass LED Graphics

## Summary

This plan has two coordinated tracks:

1. Make source management much easier to understand by replacing the current dense inline editor with a guided wizard plus presets.
2. Add first-pass static LED graphics support using the current `rpi-led-matrix` stack, without changing libraries.

Key product decisions already locked:
- Source UX direction: `Wizard + Presets`
- First presets: `Weather + Time`
- Time preset implementation: `Built-in Clock`
- Wizard depth: `Advanced toggle` available
- LED graphics scope: `Static Icons`
- Graphics asset model: `Upload Library`
- First graphics layout: support `Icon Only` and `Icon + Text`

The graphics conclusion is: we do **not** need a new LED library for this first phase. The current Pi-side renderer is already on a low-level matrix library capable of pixel/buffer drawing, so static icons are feasible. We only need to extend the renderer and payload schema.

## Goals

- Reduce confusion when creating and managing variable sources.
- Make common sources fast to create without needing to understand URL/mapping internals.
- Preserve advanced power for custom JSON sources.
- Add static icon rendering on the LED matrix in a way that fits sports ticker / YD-style use cases.
- Keep the implementation incremental and compatible with the current working text pipeline.

## Out of Scope

- No animation engine yet.
- No full scene/layout compositor beyond basic icon + text.
- No replacement of `rpi-led-matrix`.
- No browser-display image rendering in this pass unless explicitly needed later.
- No external asset CDN/URL image fetching in v1.
- No generic asset editing/cropping UI beyond simple upload and preview.

## Track 1: Source UX Polish

## Product Design

Replace the current “Sources” tab editing experience in the Dashboard modal with two modes:

- `Presets` mode (default)
- `Advanced` mode (hidden behind an explicit toggle)

The current raw source list remains visible below the preset-creation area, but the creation flow becomes guided.

### Presets to include

- `Weather`
- `Time`

### Weather preset behavior

The Weather preset creates a standard `json_poll` source targeting Open-Meteo.

Preset form fields:
- Source name
- ZIP code or city text input
- Refresh interval (default `300`)
- Output variable key prefix (default `weather`)
- Unit choice:
  - Fahrenheit default
  - Celsius option

Generated variables:
- `<prefix>_temp`
- `<prefix>_humidity`
- `<prefix>_code`

Generated formatting defaults:
- temperature gets `decimals: 0` and suffix `°F` or `°C`
- humidity gets suffix `%`
- weather code is raw numeric for now

Implementation choice:
- For the first pass, resolve ZIP/city to coordinates in the frontend using Open-Meteo geocoding, then create a normal `json_poll` source with fixed lat/lon.
- Do not add a new backend source type for weather.
- Save the resolved coordinates into the source URL so future polling stays simple and deterministic.

### Time preset behavior

The Time preset creates a **built-in generated source**, not an external API source.

Preset form fields:
- Source name
- Time zone selector/input
- Refresh interval (default `1`)
- Format choice:
  - `HH:MM:SS` default
  - `HH:MM`
  - `h:mm A`
- Output variable key (default `clock_now`)

Generated variable:
- chosen key only

Implementation choice:
- Add a new backend source type: `clock_local`
- This source does not fetch remotely; it generates the value locally on the SignUP backend at the configured interval.

This avoids confusing users with third-party time APIs and provides an excellent fast-refresh test source.

### Advanced mode behavior

The `Advanced` toggle reveals the existing raw source editor, but with clearer grouping and labels.

Advanced fields shown:
- Name
- Type
- Enabled
- URL
- Method
- Interval
- Mapping rows

Advanced fields hidden by default in v1:
- headers
- request body

Reason:
- keep the common path simple
- avoid UI sprawl
- keep raw power available later

## Dashboard UI Changes

File primarily affected:
- [frontend/src/Dashboard.js](../frontend/src/Dashboard.js)

### Modal structure

Keep a single Dashboard modal with tabs:
- `Variables`
- `Sources`

Inside `Sources`, replace the current top-heavy inline form with this structure:

1. Preset creation panel
2. Advanced toggle
3. Existing sources list

### Preset creation panel

Top of `Sources` tab:
- two preset cards/buttons:
  - `Weather`
  - `Time`
- selecting a preset opens a small guided form inline in the modal
- `Create Source` button submits the generated source
- `Cancel` dismisses the preset form

### Existing sources list

Below presets:
- one compact card per source
- collapsed by default
- shows:
  - name
  - type
  - enabled/disabled
  - last run
  - last status
  - latest error (if present)
- card actions:
  - `Run Now`
  - `Edit`
  - `Disable/Enable`
  - `Delete`

Expanded edit state:
- only one source card expanded at a time
- editing uses the advanced form
- mappings shown in a clearer table-like row layout

### Copy / variable discoverability

Keep the current copy-to-clipboard behavior in the `Variables` tab:
- copy button copies `{{variable_name}}`

Add one improvement:
- if a source creates variables, the source card should show the keys it owns or recently updates as small chips after a successful run

This makes the relationship between source and variable more obvious.

## Backend Changes for Sources

File primarily affected:
- [backend/server.js](../backend/server.js)

## New/changed source types

### Existing
- `json_poll`

### New
- `clock_local`

### `clock_local` execution model

Scheduler behavior:
- use the same existing source polling infrastructure
- at each interval:
  - compute current time using the configured timezone and format
  - upsert the target variable
  - only refresh dependent active displays if the rendered value changed

Required source payload fields for `clock_local`:
- `timezone`
- `format`
- single mapping target key or direct `variableKey`

Recommended backend normalization:
- store `timezone` and `format` inside `body` or add explicit DB columns later
- for this pass, keep schema changes minimal by storing type-specific config in `body` as JSON text

## API/interface changes

### `POST /api/variable-sources`
Add support for:
- `type: "clock_local"`

For `clock_local`, expected request body:
- `name`
- `type`
- `enabled`
- `intervalSec`
- `body` or structured fields containing:
  - `timezone`
  - `format`
  - `variableKey`

### `PUT /api/variable-sources/:id`
Allow editing of `clock_local` config with the same shape.

### `GET /api/variable-sources`
Return enough normalized data for the UI to distinguish:
- `json_poll`
- `clock_local`

Recommendation:
- augment the serialized response with a parsed `config` object for type-specific fields so the frontend does not need to parse `body` manually.

### No breaking changes
Keep existing `json_poll` behavior unchanged.

## Data model notes

Current `variable_sources` table can remain the main store.

For v1:
- reuse `type`
- reuse `body` for type-specific config JSON for `clock_local`
- keep `mappingsJson` for `json_poll`
- for `clock_local`, either:
  - use a one-item mapping-like structure, or
  - store `variableKey` in the type config JSON

Chosen default:
- store `clock_local` config in `body` as JSON:
  - `{ "timezone": "...", "format": "HH:mm:ss", "variableKey": "clock_now" }`

This avoids a DB migration while staying explicit.

## Track 2: Static LED Graphics

## Feasibility Conclusion

Proceed with the current library.

The current Pi renderer is already built on a low-level matrix drawing stack, which is sufficient for:
- decoding small images
- resizing to matrix dimensions
- converting to RGB pixel data
- drawing a full icon buffer
- drawing icon + text in a fixed layout

No library swap is required for:
- small logos
- team icons
- simple weather glyphs
- sports-ticker style static symbols

A future library review is only needed if you want:
- complex compositing
- advanced animation timelines
- image formats or hardware acceleration beyond what the current stack handles comfortably

## Product Design for Graphics

First-pass sign-level LED graphics options:

- `Text Only` (existing default)
- `Icon Only`
- `Icon + Text`

This is a per-sign LED mode, not a global display mode.

### Sign editor UX

In [frontend/src/EditSign.js](../frontend/src/EditSign.js), under LED Overrides for a sign, add:

- `Content Mode`
  - `text`
  - `icon`
  - `icon_text`

If mode is `icon` or `icon_text`, show:
- `Icon` selector (from uploaded asset library)
- `Icon Alignment`
  - `left`
  - `center`
  - `right`
- If `icon_text`:
  - `Text Position`
    - `right of icon`
    - `below icon`

For v1, constrain `icon_text`:
- only `right of icon` on single-line displays
- `below icon` optional only if layout fits, otherwise omit from v1

Chosen default:
- v1 supports:
  - `icon`
  - `icon_text` with icon on left and text on right only

This keeps layout deterministic.

## Asset Library Design

Graphics assets should be managed in SignUP as an upload library.

### Asset management UI

Add a new Dashboard-level tool:
- `Assets` button in the top toolbar (next to `Variables`, or grouped with it)

Asset modal capabilities:
- upload image
- list assets
- preview asset
- rename asset
- delete asset

Supported file types in v1:
- PNG only

Reason:
- easiest format for transparency and predictable preprocessing

### Asset storage

Store uploaded files on the SignUP server, not only on the Pi.

Recommended storage:
- a new backend-managed folder under the project data area, e.g. `backend/uploads/led-assets`
- metadata stored in SQLite

### New DB table

Add a new table:
- `led_assets`

Columns:
- `id TEXT PRIMARY KEY`
- `name TEXT`
- `filename TEXT`
- `mimeType TEXT`
- `width INTEGER`
- `height INTEGER`
- `createdAt INTEGER`
- `updatedAt INTEGER`

## Backend Changes for LED Assets

Primary file:
- [backend/server.js](../backend/server.js)

DB file:
- [backend/db.js](../backend/db.js)

### New asset APIs

Add:

- `GET /api/led-assets`
- `POST /api/led-assets`
- `PUT /api/led-assets/:id`
- `DELETE /api/led-assets/:id`

Response shape for list:
- `{ assets: [...] }`

Asset object fields:
- `id`
- `name`
- `url`
- `width`
- `height`
- `createdAt`
- `updatedAt`

### LED play payload changes

When sending to the Pi, extend the current LED payload with optional graphics fields:

- `contentMode`
- `assetId`
- `assetUrl` or resolved `assetDataUrl` reference
- `iconAlign`
- `textPosition`

Chosen default:
- send `assetUrl` from SignUP to Pi
- Pi fetches and caches the image locally

Reason:
- avoids embedding binary/image blobs into every sign payload
- keeps the payload readable
- allows asset reuse

### Pi callback / compatibility

Keep all existing LED playback and callback fields untouched:
- `jobId`
- `callbackUrl`
- etc.

Graphics should be additive and optional.

If the Pi receives no graphics fields, it should continue rendering text exactly as it does now.

## Pi Client / Renderer Changes

Primary Pi files (when the mounted repo is available again):
- `index.js`
- `matrix.js`

### `index.js` changes

Accept new payload fields:
- `contentMode`
- `assetUrl`
- `iconAlign`
- `textPosition`

Add simple asset caching:
- cache downloaded PNGs by `assetUrl`
- re-download if the URL changes or cache is missing

Recommended cache location:
- inside the existing Pi app directory under a dedicated cache folder

### `matrix.js` changes

Add a rendering branch before text rendering:

- `text` mode:
  - existing behavior unchanged
- `icon` mode:
  - draw scaled icon to fit display
- `icon_text` mode:
  - draw icon on left
  - reserve the remaining width for text
  - render text in the remaining region

### Image processing approach

Use a small image processing dependency on the Pi app:
- preferred: `sharp` if installable on the Pi environment
- fallback: `pngjs` + manual scaling if `sharp` is too heavy

Chosen default:
- plan for `sharp` first
- if Pi install constraints make it painful, fall back to `pngjs`

### Scaling rules

For v1:
- preserve aspect ratio
- fit inside the LED matrix bounds
- no cropping
- transparent pixels render as background
- no dithering controls exposed yet

## Public Interfaces / Types to Add

## Frontend source preset models

New UI-only state types (conceptually):
- `sourcePresetType = "weather" | "time" | null`
- `weatherPresetDraft`
- `timePresetDraft`

## Backend source types

Supported source types become:
- `"json_poll"`
- `"clock_local"`

## LED per-sign config additions

Extend per-sign LED config JSON with optional fields:
- `contentMode: "text" | "icon" | "icon_text"`
- `assetId: string`
- `iconAlign: "left" | "center" | "right"`
- `textPosition: "right"`

Default when absent:
- `contentMode: "text"`

## Test Cases and Scenarios

## Source UX

- Opening Dashboard `Variables` modal and switching to `Sources` shows:
  - Presets area
  - existing source list
  - Advanced toggle
- Creating a Weather preset with ZIP/city successfully:
  - resolves location
  - creates a `json_poll` source
  - source appears in list
- Running Weather `Run Now`:
  - variables are created
  - values populate
  - dependent active signs refresh only if they use those variables
- Creating a Time preset:
  - creates `clock_local` source
  - updates every configured interval
  - active signs using that variable refresh
- Advanced toggle:
  - reveals full source editing form
  - existing `json_poll` sources can still be edited
- Deleting a source:
  - removes only the source
  - leaves variables intact

## Variable refresh correctness

- Updating an unrelated variable does not restart active signs that do not reference it
- Updating a referenced variable does refresh the active sign
- Updating only variable metadata does not refresh signs
- Re-saving the same variable value does not refresh signs

## LED graphics

- Upload PNG asset successfully
- Asset appears in asset library list
- Delete asset removes it from selection
- LED sign with `contentMode: text` behaves exactly as before
- LED sign with `contentMode: icon` displays the icon centered and stable
- LED sign with `contentMode: icon_text` displays icon left, text right
- LED scroll callback behavior remains intact for text signs
- Non-graphics signs remain backward compatible

## Failure and edge cases

- Weather geocoding failure:
  - user sees clear error
  - source is not created
- Remote weather API returns error:
  - source card shows last error
  - existing variables remain unchanged
- `clock_local` invalid timezone:
  - validation error on save
- Missing/deleted asset referenced by a sign:
  - Pi falls back to text-only rendering if text exists
  - or blank safe state if icon-only
  - backend should not crash
- Pi cannot fetch asset URL:
  - logs error
  - falls back safely
- Oversized icons:
  - scale down to fit
  - preserve aspect ratio

## Rollout Order

1. Source UX polish in Dashboard
2. `clock_local` backend source type
3. Weather preset creation flow
4. Asset library backend + Dashboard UI
5. LED sign config additions in editor
6. Pi support for `icon`
7. Pi support for `icon_text`
8. Final cross-device validation

## Assumptions and Defaults

- Keep source management global in the Dashboard only.
- Keep the `EditSign` page free of full source-management UI.
- Use Open-Meteo for the first Weather preset.
- Use a built-in generated clock for the first Time preset.
- Keep advanced source editing available behind an `Advanced` toggle.
- Keep `json_poll` fully supported and backward compatible.
- Use uploaded PNG assets as the only supported graphics format in v1.
- Use the current LED library; do not replace it in this phase.
- Restrict first mixed graphics layout to `icon left + text right`.
- Preserve all current automation and LED callback behavior unless a sign explicitly uses the new graphics options.
