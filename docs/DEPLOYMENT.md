# WASL production deployment

WASL is its own Coolify project on the existing Hetzner server. It has its own containers, database, volumes
and password, publishes no host ports, and has memory limits so it cannot starve the other projects.

```
Android app ──HTTPS/WSS──> Coolify proxy ──> wasl-api :4000 ──> wasl-db (PostgreSQL 16)
```

## Setup in Coolify

1. New project `wasl`. Never add WASL to another project's environment.
2. New resource from the public repository `animosalaya-maker/WhatsApp`; build pack **Docker Compose**,
   base directory `/`, compose file `/docker-compose.coolify.yml`.
3. Set the domain of `wasl-api` to `https://<api domain>:4000` (4000 is the container port; the public address has no port).
   Leave the other services without a domain.
4. Point an `A` record for the API domain at the server, deploy, and check `https://<api domain>/api/health/ready`.
5. In GitHub set the repository variable `WASL_API_URL` to `https://<api domain>/api`, then run **WASL Android APK**.

Coolify generates `SERVICE_PASSWORD_WASLDB`. Never copy it into Git or a chat.

## Backups

`wasl-backup` stores the database and media in the `wasl-backups` volume at start and then daily, and keeps 14 days.
Those copies are on the same server. In the `wasl-backup` terminal, `restore.sh <name> --yes` replaces current data.
CI performs a real backup and restore.
