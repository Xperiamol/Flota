# Self-host Flota

Run Flota on your own server and open it in a browser. The desktop and Android apps can use the same server for sync, so every device sees the same notes.

| Opened from | What you get |
| --- | --- |
| Desktop browser | The full app, with the same interface as the desktop version: notes, todos, canvas, timeline, calendar, AI |
| Phone browser | A light version for reading and writing notes and managing todos, with offline support |

To use the light version on a computer, open `https://your-domain/?light`.

## What you need

- A server that can run Docker Compose, x86 or ARM. Flota uses about 100 MB of memory while running. The image takes about 900 MB on disk.
- A domain pointed at that server, with ports 80 and 443 reachable.

## Set it up in five minutes

```sh
git clone https://github.com/Xperiamol/Flota.git
cd Flota/server
cp .env.example .env
```

Edit `.env`: set `FLOTA_DOMAIN` and a `FLOTA_PASSWORD` with at least 10 characters. Then run:

```sh
docker compose up -d
```

This downloads a prebuilt image. Once it is running, open `https://your-domain` in a browser and enter the password you set.

For AI, enter your own model address and key in **Settings → AI**. Requests are sent from your server.

## Add it to your iPhone

Open the site in Safari, tap **Share**, then **Add to Home Screen**. This is a web app; it does not need to be listed in the App Store.

## Connect the desktop and Android apps

In Flota Settings, open Sync and enter:

- Address: `https://your-domain/dav`
- Username: `flota`
- Password: the `FLOTA_PASSWORD` you set above
- Sync folder: keep `/Flota/`

## Reminders and time zone

When a todo is due, the full app shows a reminder in the top-right corner. Turn on **System notifications** in **Settings → Todos** to get them while the page is in the background.

"Today" and scheduled AI tasks follow the time zone of the desktop browser that connected most recently. Set the `TZ` environment variable to pin it, for example `Europe/London`.

## Desktop-only for now

Long-term memory, custom widgets, the vault, plugins, desktop cards, global shortcuts, speech-to-text, and Obsidian import/export.

## Back up and update

Stop the services before archiving the `data` directory, then start them again:

```sh
docker compose stop
tar -czf flota-data-backup.tar.gz data
docker compose start
```

To update, download the new image from the `server` directory and restart:

```sh
docker compose pull
docker compose up -d
```

To stay on a specific version, set `FLOTA_VERSION=<version>` in `.env`.

## Build the image yourself

Build on the server if downloads are slow or you have changed the code. This needs about 3 GB of available memory (RAM plus swap) and at least 10 GB of free disk space:

```sh
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
```

## Without Docker

Use Node.js 22 or later. These steps run the light version and the sync service. The full app also needs a compiled Rust module, so Docker is the recommended way to run it.

From the `server` directory, install dependencies, build the web app, and start the service:

```sh
npm install
npm run build
FLOTA_PASSWORD='at-least-ten-characters' FLOTA_DATA=./data npm start
```

Without HTTPS, offline use and unlocking notes are unavailable. `localhost` is an exception.

## Environment variables

| Variable | Default | Description |
| --- | --- | --- |
| `FLOTA_PASSWORD_FILE` | none | Read the password from a file; takes precedence over `FLOTA_PASSWORD` |
| `FLOTA_PASSWORD` | none | Login and WebDAV password; at least 10 characters |
| `FLOTA_USER` | `flota` | WebDAV username |
| `PORT` | `8787` | Server port |
| `HOST` | `0.0.0.0` | Listen address |
| `FLOTA_DATA` | `./data` | Data directory |
| `FLOTA_FOLDER` | `Flota` | Sync folder name; surrounding slashes are removed |
| `FLOTA_TRUST_PROXY` | `0` | Set to `1` only behind a trusted reverse proxy |
| `FLOTA_MAX_UPLOAD_MB` | `200` | Maximum size of one uploaded file, in MB |
| `FLOTA_SESSION_DAYS` | `90` | Login session lifetime in days |
| `FLOTA_FULL` | `1` | Set to `0` to turn off the full app; desktop browsers then use the light version |
| `TZ` | follows the browser | Pin the time zone, for example `Europe/London` |

## Security and data

Built for one person: the whole service shares a single password. Anyone who knows it can read all notes and see the AI key in Settings. Use a long password and keep HTTPS on.
Locked notes remain encrypted on the server. Other notes are stored as regular files that the server administrator can read.
