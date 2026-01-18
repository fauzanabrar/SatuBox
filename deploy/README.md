# SatuBox Worker Deployment (Ubuntu VPS)

This worker runs URL uploads in the background. It must run on a VPS or other
long-running server (not Vercel).

## Prerequisites

- Ubuntu VPS with Node.js 20+
- pnpm (via corepack)
- Redis reachable by both the web app and the worker (Upstash recommended)

## 1) Install Node.js + pnpm

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs
sudo corepack enable
corepack prepare pnpm@9 --activate
```

## 2) Place the app on the VPS

```bash
git clone <your-repo> /opt/satubox
cd /opt/satubox
pnpm install
```

If you use a different folder, update `WorkingDirectory` in the service file.

## 3) Create the worker env file

```bash
sudo cp deploy/satubox-worker.env.example /etc/satubox-worker.env
sudo nano /etc/satubox-worker.env
```

Required variables:
- `REDIS_URL` (use Upstash if your app runs on Vercel)
- `SHARED_FOLDER_ID_DRIVE`
- Google auth:
  - `GOOGLE_OAUTH_CLIENT_ID`
  - `GOOGLE_OAUTH_CLIENT_SECRET`
  - `GOOGLE_OAUTH_REFRESH_TOKEN`
  - or `GOOGLE_SERVICE_ACCOUNT`
- Supabase:
  - `NEXT_PUBLIC_SUPABASE_URL`
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY`

## 4) Install the systemd service

```bash
sudo cp deploy/satubox-worker.service /etc/systemd/system/satubox-worker.service
sudo systemctl daemon-reload
sudo systemctl enable --now satubox-worker
```

## 5) Check logs

```bash
sudo journalctl -u satubox-worker -f
```

## Notes

- If the web app is on Vercel, it must use the same `REDIS_URL` as the worker.
- URL uploads are limited by the slowest network link (source -> VPS -> Drive).
- To stop the worker:

```bash
sudo systemctl stop satubox-worker
```
