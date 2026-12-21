# WASL production deployment

```
Android app ──HTTPS/WSS──> Caddy :443 ──> API :4000 ──> PostgreSQL 16
                           (public)       (Docker only)  (internal network only)
```

One dedicated Ubuntu LTS server. Never install WASL on a server that belongs to another project.
Redis is not deployed because the code does not use it. Run a single API instance: media is on local disk
and Socket.IO has no shared adapter.

## First deployment

1. Create the server with an SSH key and Hetzner backups enabled. In the Hetzner firewall allow TCP 22, 80, 443 and UDP 443.
2. Point an `A` record for the API domain at the server.
3. On the server, as root:

```bash
git clone --branch <branch> https://github.com/animosalaya-maker/WhatsApp.git /opt/wasl
cd /opt/wasl/deploy
./server-setup.sh
./init-env.sh <api domain>
./deploy.sh
```

4. Check `https://<api domain>/api/health/ready`.
5. In GitHub set the repository variable `WASL_API_URL` to `https://<api domain>/api` and run the **WASL Android APK** workflow.

## Updates

`git pull --ff-only && ./deploy.sh`. It backs up, builds, migrates, then replaces the API.

## Secrets

`deploy/.env` is generated on the server, has mode 600 and is ignored by Git. The API address is not a secret.

## Backups

`backup.sh` runs nightly into `/var/backups/wasl` and keeps 14 days (database and media). These copies are on
the same disk, so Hetzner server backups must also be enabled. `restore.sh <directory> --yes` replaces current data.
CI performs a real backup and restore on every pull request update.

## Health

- `/api/health`: the process answers.
- `/api/health/ready`: PostgreSQL answers too. Used by Docker.
