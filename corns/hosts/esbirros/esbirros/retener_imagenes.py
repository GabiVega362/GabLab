"""Retira builds antiguas de Rakazo; nunca poda Docker globalmente."""

import json
import re
import subprocess
from datetime import datetime, timedelta, timezone
from pathlib import Path


APP = 'ghcr.io/elie222/rakazo/app'
COMPUTER = 'ghcr.io/elie222/rakazo/computer'
ENV = Path('/var/lib/rakazo/.env')
STATE = '''
const r = await fetch('http://127.0.0.1:7092/state', {
    headers: {authorization: 'Bearer ' + process.env.RAKAZO_UPDATER_TOKEN},
    signal: AbortSignal.timeout(5000)
});
if (!r.ok) process.exit(1);
const {running, currentTag, previousTag} = await r.json();
console.log(JSON.stringify({running, currentTag, previousTag}));
'''


def docker(*args):
    return subprocess.check_output(['docker', *args], text=True, timeout=120).strip()


def protected():
    state = json.loads(docker('exec', 'rakazo-updater-1', 'node', '--input-type=module', '-e', STATE))
    if state['running'] is not False:
        return None
    pins = set()
    env = ENV.read_text().splitlines()
    for repo, key in [(APP, 'RAKAZO_IMAGE_TAG'), (COMPUTER, 'RAKAZO_COMPUTER_IMAGE_TAG')]:
        for suffix, field in [('', 'currentTag'), ('_PREVIOUS', 'previousTag')]:
            prefix = key + suffix + '='
            matches = [line[len(prefix):] for line in env if line.startswith(prefix)]
            if len(matches) != 1 or not re.fullmatch(r'[\w.-]{1,128}', matches[0], re.ASCII):
                raise RuntimeError(f'Falta una referencia inequívoca: {key}{suffix}')
            if repo == APP and matches[0] != state[field]:
                raise RuntimeError('El updater y el entorno no coinciden')
            pins.add(docker('image', 'inspect', '--format', '{{.Id}}', repo + ':' + matches[0]))
    return pins


def eligible(image, cutoff):
    tags = image.get('RepoTags') or []
    # Un alias local, de release o reservado protege la imagen entera.
    for ref in tags:
        repo, _, tag = ref.rpartition(':')
        if repo not in (APP, COMPUTER):
            return False
        if re.fullmatch('sha-[0-9a-f]{40}', tag):
            continue
        if repo != COMPUTER or not re.fullmatch('cached-[0-9a-f]{16}-' + image['Id'][7:], tag):
            return False
    if not tags:
        return False
    tagged = datetime.fromisoformat(image['Metadata']['LastTagTime'].replace('Z', '+00:00'))
    return 1970 < tagged.year and tagged < cutoff


def main():
    pins = protected()
    if not pins:
        print('Actualización en curso; se aplaza la limpieza.')
        return
    cutoff = datetime.now(timezone.utc) - timedelta(days=1)
    ids = set()
    for repo in (APP, COMPUTER):
        ids.update(docker('image', 'ls', '-q', '--no-trunc', repo).splitlines())
    removed = 0
    for image_id in sorted(ids - pins):
        image, = json.loads(docker('image', 'inspect', image_id))
        if not eligible(image, cutoff):
            continue
        if docker('ps', '-aq', '--filter', 'ancestor=' + image_id):
            continue
        if protected() != pins:
            print('Cambio de versión o actualización en curso; se interrumpe la limpieza.')
            return
        refs = image['RepoTags']
        if any(docker('image', 'inspect', '--format', '{{.Id}}', ref) != image_id for ref in refs):
            raise RuntimeError('Una etiqueta ha cambiado de imagen')
        # Sin --force: Docker conserva su protección ante contenedores concurrentes.
        docker('image', 'rm', '--no-prune', *refs)
        print('Retirada', image_id, *refs, flush=True)
        removed += 1
    print(f'Imágenes retiradas: {removed}')


if __name__ == '__main__':
    main()
