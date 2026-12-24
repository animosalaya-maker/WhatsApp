#!/bin/sh
trap 'exit 0' TERM INT
while true; do
  if backup.sh; then pause=86400; else echo "Backup failed; retrying in 10 minutes." >&2; pause=600; fi
  sleep "$pause" & wait $!
done
