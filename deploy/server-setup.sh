#!/usr/bin/env bash
# Prepares a NEW Ubuntu LTS server that is dedicated to WASL. Run once, as root.
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo "Run as root." >&2; exit 1; }
. /etc/os-release
[[ "$ID" == ubuntu ]] || { echo "Ubuntu LTS is required." >&2; exit 1; }
case "$(hostname)" in
  dismo-main|alaya-web|dismo-voice) echo "$(hostname) belongs to another project. Stopping." >&2; exit 1 ;;
esac
# Never touch a server that is already running something else.
if command -v docker >/dev/null && docker ps -aq --filter "label=com.docker.compose.project" | grep -q . \
  && ! docker ps -aq --filter "label=com.docker.compose.project=wasl" | grep -q .; then
  echo "This server already runs other containers. Stopping." >&2; exit 1
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get upgrade -y
apt-get install -y ca-certificates curl git openssl ufw fail2ban unattended-upgrades
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $VERSION_CODENAME stable" > /etc/apt/sources.list.d/docker.list
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker fail2ban

ufw default deny incoming
ufw default allow outgoing
ufw limit OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

cat > /etc/apt/apt.conf.d/20auto-upgrades <<'APT'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT

# Turn password logins off only when a key is installed, so nobody is locked out.
if [[ -s /root/.ssh/authorized_keys ]]; then
  printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin prohibit-password\nX11Forwarding no\n' > /etc/ssh/sshd_config.d/00-wasl.conf
  sshd -t && systemctl reload ssh
else
  echo "WARNING: no SSH key found; password login was left enabled." >&2
fi

if [[ ! -e /swapfile ]]; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

here="$(cd "$(dirname "$0")" && pwd)"
cat > /etc/cron.d/wasl-backup <<CRON
20 3 * * * root $here/backup.sh >> /var/log/wasl-backup.log 2>&1
CRON
echo "Server is ready. Next: ./init-env.sh <api domain> && ./deploy.sh"
