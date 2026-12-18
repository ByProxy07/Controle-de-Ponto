#!/usr/bin/env bash
set -euo pipefail

release_dir=$(cd -- "$(dirname -- "$0")" && pwd -P)
target=/var/www/controle-ponto
case "$release_dir" in
  /home/moises.almeida/ponto-*) ;;
  *) echo 'Pasta de envio inesperada. Publicacao cancelada.' >&2; exit 1 ;;
esac
test -f "$release_dir/app/index.html"
test -d "$release_dir/app/assets"
test -f "$release_dir/checksums.sha256"
(cd "$release_dir/app" && sha256sum --check "$release_dir/checksums.sha256")

sudo -v
if ! sudo test -d "$target" || [ "$(sudo readlink -f -- "$target")" != "$target" ]; then
  echo 'O destino esperado nao existe ou e um link. Nenhum arquivo publicado.' >&2
  exit 1
fi
if sudo test -L "$target/index.html" || sudo test -L "$target/assets"; then
  echo 'Destino contem links simbolicos. Revise a instalacao antes de publicar.' >&2
  exit 1
fi
if sudo test -d "$target/assets" && [ -n "$(sudo find "$target/assets" -type l -print -quit)" ]; then
  echo 'A pasta de assets contem links simbolicos. Publicacao cancelada.' >&2
  exit 1
fi

release_name=$(basename -- "$release_dir")
backup="/var/backups/controle-${release_name}.tar.gz"
sudo test ! -e "$backup"
sudo install -d -m 755 /var/backups
sudo tar -czf "$backup" -C /var/www controle-ponto
sudo chmod 600 "$backup"
sudo tar -tzf "$backup" >/dev/null
echo "Backup criado: $backup"

# Mantem assets antigos para paginas ja abertas. O index entra por ultimo.
sudo install -d -m 755 "$target/assets"
sudo cp -R -- "$release_dir/app/assets/." "$target/assets/"
sudo find "$target/assets" -type d -exec chmod 755 {} +
sudo find "$target/assets" -type f -exec chmod 644 {} +
sudo install -m 644 "$release_dir/app/index.html" "$target/.index-${release_name}.html"
sudo mv -T -- "$target/.index-${release_name}.html" "$target/index.html"
(cd "$target" && sudo sha256sum --check "$release_dir/checksums.sha256")
echo 'Arquivos publicados e verificados. Nenhum container ou banco foi alterado.'
echo 'Confira o site: https://ponto.intranet.setre/'
echo "Backup para recuperacao: $backup"
