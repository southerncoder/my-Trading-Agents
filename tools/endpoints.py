"""Hosts, ports and addresses from docker/secrets/endpoints.env (gitignored; copy tools/endpoints.env.example).
Nothing is built in: a missing setting stops with an error that names it. The environment wins over the file."""
import os
import re
from pathlib import Path

FILE = Path(__file__).resolve().parent.parent / 'docker' / 'secrets' / 'endpoints.env'


def endpoint(name, file=FILE):
    value = os.environ.get(name)
    if not value and Path(file).is_file():
        match = re.search(r'^%s=(.+)$' % re.escape(name), Path(file).read_text(encoding='utf-8-sig'), re.M)
        value = match[1].strip() if match else None
    if not value or '<' in value:
        raise SystemExit('%s is not set. Add it to docker/secrets/endpoints.env (see tools/endpoints.env.example).' % name)
    return value


def fill(text, file=FILE):
    """The text with every ${NAME} replaced by its setting."""
    return re.sub(r'\$\{(\w+)\}', lambda match: endpoint(match[1], file), text)
