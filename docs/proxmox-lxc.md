# Running Liteflix in a Proxmox LXC

A plain Debian container running Node under systemd. No Docker layer.

The one-command [installer](../README.md#proxmox-one-command) needs Git on
the Proxmox host. It checks tags before creating a container. If only legacy
tags such as `v1.19.4` exist, enter `main` at the Version prompt or set
`REF=main` for an unattended install to opt into the development branch.
The manual steps below build the default branch directly.

## 1. Create the container

On the Proxmox host — unprivileged is fine, Liteflix needs no special capabilities:

```bash
pveam update && pveam download local debian-12-standard_12.7-1_amd64.tar.zst

pct create 120 local:vztmpl/debian-12-standard_12.7-1_amd64.tar.zst \
  --hostname liteflix \
  --cores 1 --memory 2048 --swap 512 \
  --rootfs local-lvm:4 \
  --net0 name=eth0,bridge=vmbr0,ip=dhcp \
  --unprivileged 1 --features nesting=1 \
  --onboot 1

pct start 120 && pct enter 120
```

The example allows 2 GB for the local build. Serving the built files uses
less memory. Jellyfin handles transcoding.

## 2. Install Node and Liteflix

Inside the container:

```bash
apt update && apt install -y curl git ca-certificates
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs

adduser --system --group --no-create-home --home /opt/liteflix liteflix
git clone https://github.com/KGBos/liteflix-web.git /opt/liteflix
cd /opt/liteflix

# Set JELLYFIN_TARGET to the Jellyfin URL reachable from the container.
nano .env

npm ci
npm run build
```

## 3. Run it under systemd

```bash
cp /opt/liteflix/liteflix.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now liteflix
systemctl status liteflix --no-pager
```

Liteflix is now on `http://<container-ip>:4173`.

The root-owned checkout stays read-only to the service. systemd creates
`/var/lib/liteflix` for writable settings in `liteflix.runtime.json`.

## 4. Updating

**Migrate old service-owned installations first.** Do not run the old updater
as root or reuse the old Git directory, dependencies or scripts. Stop the
service, move the old checkout aside for backup, and repeat steps 2 and 3
from a trusted source in a fresh root-owned directory. Recreate the settings
in `.env` from verified values. Re-enter the Jellyseerr address through the
dashboard. Keep any custom port in the new unit. Remove the obsolete Git
trust exception with `git config --global --unset-all safe.directory '^/opt/liteflix$'`
if present. Verify the new installation before retiring the backup.

By default the updater selects the highest stable `vMAJOR.MINOR.PATCH` tag
that includes `StateDirectory=liteflix` in its unit and the Jellyfin `/jf` proxy. If none qualify,
it stops before checkout. To use the development branch, run
`/opt/liteflix/scripts/update.sh --edge` inside the container. Repeat the flag
for each development update, including the first upgrade from an older
updater that still selects legacy tags. A local build needs extra memory.

To install the latest compatible release from the Proxmox host:

```bash
pct exec <ctid> -- /opt/liteflix/scripts/update.sh
```

Or inside the container, as root:

```bash
/opt/liteflix/scripts/update.sh
```

The updater stages a downloaded or locally built client, restarts Liteflix
and checks that it serves the new page before recording success. On failure
it restores the previous client when available. This does not roll back the
server checkout or systemd unit. Check `journalctl -u liteflix` if startup fails.

Two things worth knowing if you ever do it by hand. A minimal Debian container
has **no `sudo`**, so `sudo -u liteflix …` will not work; you are already root.
`.env` is gitignored and `/var/lib/liteflix/liteflix.runtime.json` lives outside the checkout,
so an update never overwrites your configuration.

## 5. Jellyfin connectivity

The container forwards `/jf` to `JELLYFIN_TARGET`, including any base path.
Older installs can keep `VITE_JELLYFIN_SERVER`. Restart the service after changing
the address. Use HTTPS for public access.

## 6. Optional: reverse proxy

Anything works, since Liteflix is a normal HTTP server. Example nginx:

```nginx
server {
    listen 443 ssl http2;
    server_name liteflix.example.com;

    location = /jf/socket {
        proxy_pass http://<container-ip>:4173;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
    }

    location / {
        proxy_pass http://<container-ip>:4173;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Liteflix already forwards `/jellyseerr` itself, so no extra rule is needed for it.
