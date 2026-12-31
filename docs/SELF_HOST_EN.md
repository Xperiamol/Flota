# Self-host Flota

The self-hosted Flota server keeps a copy of your notes on your own server. Open it in a browser or on your phone.
The same server can also be the sync target for the desktop and Android apps.

## What you need

- A server that can run Docker Compose.
- A domain pointed at that server, with ports 80 and 443 reachable.

## Set it up in five minutes

```sh
git clone https://github.com/Xperiamol/Flota.git
cd Flota/server
cp .env.example .env
```

Edit `.env`: set `FLOTA_DOMAIN` and a `FLOTA_PASSWORD` with at least 10 characters. Then run:

```sh
docker compose up -d --build
```

Open `https://your-domain` in a browser and enter the password you set.

## Add it to your iPhone

Open the site in Safari, tap **Share**, then **Add to Home Screen**. This is a web app; it does not need to be listed in the App Store.

## Connect the desktop and Android apps

In Flota Settings, open Sync and enter:

- Address: `https://your-domain/dav`
- Username: `flota`
- Password: the `FLOTA_PASSWORD` you set above
- Sync folder: keep `/Flota/`

## Back up and update

Stop the services before archiving the `data` directory, then start them again:

```sh
docker compose stop
tar -czf flota-data-backup.tar.gz data
docker compose start
```

To update, pull the latest code from the repository, then rebuild and start:

```sh
git pull
cd server
docker compose up -d --build
```

## Without Docker

Use Node.js 22 or later. From the `server` directory, install dependencies, build the web app, and start the service:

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

## Security and data

There is one shared password and no separate users or accounts. Always use HTTPS.
Locked notes remain encrypted on the server. Other notes are stored as regular files that the server administrator can read.
