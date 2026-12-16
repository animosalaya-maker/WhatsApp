# WASL Media Storage

## Local development

Set `MEDIA_STORAGE_DIR=./data/wasl-media` in the root `.env`. The API creates this directory when the first file is uploaded. Keep it outside source control and back it up with the database.

## Coolify / Hetzner production

On the API service in Coolify:

1. Add a persistent storage mount with host/persistent volume mapped to `/var/lib/wasl/media` inside the API container.
2. Set `MEDIA_STORAGE_DIR=/var/lib/wasl/media`.
3. Ensure the API process user can create directories and files there.
4. Deploy the API and apply Prisma migrations before enabling uploads.
5. Include this volume in backup and restore procedures. Database metadata and media files must be backed up consistently.

The upload endpoint currently accepts one JPEG, PNG, WebP or PDF file up to 10 MiB per request. Files are stored on the API filesystem with random storage names; database metadata stores the original display name, detected MIME type, byte size and SHA-256 digest. Downloads require an authenticated conversation participant.

This is single-host filesystem storage, not distributed object storage. Do not run multiple API replicas with independent local disks. A shared storage layer or S3-compatible self-hosted service and a Socket.IO Redis adapter are required before horizontally scaling the API.

## Operational safeguards still required

- Configure disk usage monitoring and backups on the server.
- Add per-user and per-conversation storage quotas and attachment deletion/retention workflows.
- Test restore of both PostgreSQL and the media volume.
- Do not expose the media directory as a public static directory.
