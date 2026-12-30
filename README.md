# SignUP v2.0

SignUP runs browser signs, switches them from Companion, and displays live API data and countdowns. Use this repository's main branch for development. See the [roadmap](PLAN.md) and [source module guide](docs/modules.md).

## Unraid installation

In Docker → Add Container, use these settings on a 64-bit Intel or AMD server.

| Setting | Value |
| --- | --- |
| Repository | `ghcr.io/clane86/signup:v2.0` |
| Network | Bridge |
| Container port | `3000/tcp`, mapped to an available host port |
| Path (read/write) | `/mnt/user/appdata/signup-v2` on Unraid → `/data` in container |
| Variable | `SIGNUP_DATA_DIR=/data` |
| Optional variable | `NEXGEN_FEED_URL` = Booth PC monitor URL ending in `/live`, reachable from the container |

Open the Unraid host and chosen port in a browser. The appdata mount stores the SQLite database and uploads across updates. The NexGen countdown uses `{{nexgen_break}}`. For hour fill, configure a JSON polling source mapping the Booth feed's `reading` field to `nexgen_hour_fill`. Use `{{nexgen_hour_fill}}` on the sign.

## Upgrade and rollback

Download a fresh database backup from the old dashboard. Keep the old container and its appdata. Start v2 with a separate appdata directory and host port, then restore the backup in v2. Copy any existing uploads into the new data directory's uploads folder. Verify display IDs, sign switching and Companion feedback. For cutover, stop the old container and give v2 its previous host port. To roll back, stop v2 and restart the old container on its original port and appdata.

## Development

Open a clone of this repository in Codex. Build and run a local instance with:

```sh
docker build -t signup-dev .
docker run --rm -p 127.0.0.1:5178:3000 -e SIGNUP_DATA_DIR=/data -v signup-dev-data:/data signup-dev
```
