#!/usr/bin/env python3
"""Stops private values, machine details and collected data from reaching the public repository.

    python tools/privacy_check.py --staged         what `git commit` is about to record (pre-commit hook)
    python tools/privacy_check.py --message FILE   a commit message (commit-msg hook)
    python tools/privacy_check.py --push           what `git push` is about to send (pre-push hook, refs on stdin)
    python tools/privacy_check.py --range A..B     the commits in a range
    python tools/privacy_check.py --text FILE      any text before posting it, such as a PR body (- reads stdin)
    python tools/privacy_check.py --all            every tracked file as it is now

Findings name the setting a value belongs to and never print the value. Runs on this computer only and
sends nothing anywhere. A fresh clone has no private files or collected data yet, so those two checks have
nothing to compare with there. A line that is fine as it is can carry the words "privacy-ok"; that silences
the pattern checks only, never a private value or gitleaks.
"""
import argparse
import glob
import json
import os
import re
import shutil
import socket
import subprocess
import sys
from collections import namedtuple

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GITLEAKS_IMAGE = 'zricethezav/gitleaks:latest'
OK_MARK = 'privacy-ok'
# The names and addresses of this computer, written in pieces so this file passes its own check.
LOCAL_HOST = r'\blocal' r'host\b|(?<![\d.])127\.0\.' r'0\.\d+|(?<![\d.])0\.0\.' r'0\.0(?![\d.])|\bhost\.docker\.' r'internal\b'
Line = namedtuple('Line', 'where text')


def git(*args):
    done = subprocess.run(['git', '-c', 'core.quotepath=off', *args], cwd=ROOT, capture_output=True)
    if done.returncode:
        raise SystemExit('[privacy] git %s failed: %s' % (args[0], done.stderr.decode('utf-8', 'replace').strip()))
    return done.stdout.decode('utf-8', 'replace')


def read(path):
    with open(path, encoding='utf-8-sig', errors='replace') as f:
        return f.read()


def file_of(where):
    return re.sub(r':\d+$', '', where)


def added_lines(diff):
    """The added lines of a unified diff, each with its file and line number."""
    out, name, number, in_hunk = [], '', 0, False
    for raw in diff.split('\n'):
        hunk = re.match(r'@@ -\S+ \+(\d+)', raw)
        if raw.startswith('diff --git '):
            in_hunk = False
        elif hunk:
            number, in_hunk = int(hunk[1]), True
        elif not in_hunk:
            if raw.startswith('+++ '):
                name = re.sub(r'^b/', '', raw[4:].strip().strip('"'))
        elif raw.startswith('+'):
            out.append(Line('%s:%d' % (name, number), raw[1:]))
            number += 1
        elif raw.startswith(' '):
            number += 1
    return out


# --- 1. private values of this installation ---

def private_values(root=ROOT):
    """{value: setting name} from the gitignored settings, minus anything the public templates already show."""
    found = {}

    def add(name, value, shortest=8):
        value = value.strip().strip('"\'')
        if len(value) >= shortest and not re.search(r'^<|' + LOCAL_HOST, value):
            found.setdefault(value, name)

    def add_model(name, value):
        add(name, value, 5)
        add(name, re.split(r'[:@]', value.split('/')[-1])[0], 5)  # the same model without its tag

    def walk(node, name):
        if isinstance(node, dict):
            for key, value in node.items():
                if not key.startswith('_'):
                    walk(value, name + ': ' + key)
        elif isinstance(node, list):
            for value in node:
                walk(value, name)
        elif isinstance(node, str) and not name.endswith(': default'):  # the name of a profile, not a model
            add_model(name, node)

    for path in glob.glob(os.path.join(root, 'docker', 'secrets', '*.txt')):
        add('docker/secrets/' + os.path.basename(path), read(path))
    for path in glob.glob(os.path.join(root, 'docker', 'secrets', '*.json')):
        try:
            walk(json.loads(read(path)), os.path.basename(path))
        except ValueError:
            print('[privacy] NOTE: could not read %s, its values are not checked' % os.path.basename(path))
    for path in glob.glob(os.path.join(root, 'docker', 'secrets', '*.env')) + glob.glob(os.path.join(root, '.env*')) + glob.glob(os.path.join(root, 'services', '*', '.env*')):
        if path.endswith('.example') or not os.path.isfile(path):
            continue
        for line in read(path).splitlines():
            match = re.match(r'\s*(?:export\s+)?([A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASS|CLIENT_ID|MODEL|_LLM|HOST|URL))\s*=\s*["\']?([^"\'#\s]+)', line)
            if match:
                (add_model if re.search('MODEL$|_LLM$', match[1]) else add)('%s in %s' % (match[1], os.path.basename(path)), match[2])

    public = ''
    for pattern in ('.env*.example', 'docker-compose*.yml', 'services/*/.env*.example', 'tools/*.example.json', 'tools/*.env.example'):
        public += '\n'.join(read(p) for p in glob.glob(os.path.join(root, pattern)))
    return {value: name for value, name in found.items() if value not in public}


def machine_values():
    """{value: what it is}: this computer's name and its own network addresses."""
    found = {}
    name = socket.gethostname()
    if len(name) >= 6:
        found[name] = 'the name of this computer'
    try:
        for info in socket.getaddrinfo(name, None):
            address = info[4][0].split('%')[0]
            if not re.match(r'127\.|::1$', address):
                found[address] = 'a network address of this computer'
    except OSError:
        pass
    return found


def value_findings(lines, values):
    everything = '\n'.join(line.text for line in lines).lower()
    out = []
    for value, name in values.items():
        if value.lower() in everything:
            matcher = re.compile(r'(?<![A-Za-z0-9])' + re.escape(value) + r'(?![A-Za-z0-9])', re.I)
            out += [(line.where, 'private value: ' + name) for line in lines if matcher.search(line.text)]
    return out


# --- 2. patterns that never belong in a public file ---

MODEL_FAMILY = (r'(?:gpt-?(?:\d|oss)|claude-|llama-?\d|qwen|gemma-?\d|mistral|mixtral|deepseek|glm-?\d|phi-?\d|kimi|minimax|'
                r'nemotron|gemini-\d|granite-?\d|nomic-embed|bge-|stable-diffusion|flux)')
CODE = r'\.(?:[cm]?[jt]sx?|py|ps1|sh|json|ya?ml)$'
PATTERNS = [
    ('a key or token', re.compile(
        r'\bsk-[A-Za-z0-9_-]{40,}|\bAKIA[0-9A-Z]{16}\b|\bAIza[0-9A-Za-z_-]{35}|\bxox[abp]-[0-9]{10,}-[A-Za-z0-9-]{20,}|'
        r'\bgh[pousr]_[A-Za-z0-9]{36}|-----BEGIN [A-Z ]*PRIVATE KEY-----\s*(?:$|\\n)'), None),
    ('a personal folder path', re.compile(
        r'[\\/]Users[\\/]{1,2}(?!(?:Public|you|user|username|name|runner)\b|your|[<$%{*.\[(])[A-Za-z0-9._-]{2,}|'
        r'/home/(?!(?:you|user|username|node|app|runner)\b|your|[<$%{*.\[(])[a-z0-9._-]{2,}/', re.I), None),
    ('a private network address', re.compile(
        r'(?<![\d.])(?:192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(?![\d.])'), None),
    ('a host of this computer (hosts belong in docker/secrets/endpoints.env)', re.compile(LOCAL_HOST, re.I), None),
    ('a port (ports belong in docker/secrets/endpoints.env)', re.compile(
        r'(?:https?|wss?|bolt|redis|postgres(?:ql)?)://[^\s/\'"`]*[\w}]:\d{2,5}\b|'          # scheme://name:<digits>
        r'\b(?:[A-Z0-9]+_)*PORT[\'"\]]*\s*(?:\|\||\?\?|:-|-|=|:|,)\s*[\'"]?\d{2,5}\b|'     # a port setting with a number
        r'\b(?:[a-z]+P|p)ort\s*[:=]\s*[\'"]?\d{2,5}\b|\.listen\(\s*\d{2,5}|^\s*EXPOSE\s+\d|'
        r'@[\w.-]+:\d{2,5}\b|\s-p\s+(?:[\d.]+:)?\d{2,5}:\d|\b(?:on|start on) port \d{4,5}\b|'  # user@name:<digits>, docker run -p
        r'^\s*-\s*[\'"]?(?:[\d.]+:)?\d{2,5}:\d{2,5}[\'"]?\s*$'), None),                     # a Compose port mapping
    ('a model name', re.compile(r'[\'"`]' + MODEL_FAMILY + r'[\w.:/-]*[\'"`]', re.I), CODE),
    ('a built-in default for a required setting', re.compile(
        r'(?:env\.|env\[[\'"]|env(?:iron)?\.get\([\'"]|getenv\([\'"])\w*(?:MODEL|_LLM|API_KEY|PASSWORD|SECRET|TOKEN)'
        r'(?:[\'"]\s*,|[\'"]?\]?\s*(?:\|\||\?\?))\s*[\'"`](?!your|test|dummy|not-needed|sk-fake|<)[^\'"`]+[\'"`]'), r'\.(?:[cm]?[jt]sx?|py)$'),
]
MESSAGE_PATTERN = re.compile(r'(?:password|api[_-]?key)\s*=\s*[^\s<]+', re.I)
GENERATED = re.compile(r'(?:package-lock\.json|\.lock|\.svg|\.min\.js)$')


def pattern_findings(lines):
    out = []
    for line in lines:
        name = file_of(line.where)
        if OK_MARK in line.text or GENERATED.search(name):
            continue
        out += [(line.where, what) for what, pattern, only in PATTERNS
                if (only is None or re.search(only, name)) and pattern.search(line.text)]
        if 'message' in name and '/' not in name and MESSAGE_PATTERN.search(line.text):
            out.append((line.where, 'a password or key being set'))
    return out


BLOCKED_PATHS = re.compile(
    r'^docker/secrets/(?!\.gitignore$)|(?:^|/)\.env(?!.*example)[^/]*$|^(?:data|logs|results|exports)/|^\.mcp\.json$|^\.claude/(?!skills/)', re.I)


def path_findings(paths):
    return [(path, 'a file that must stay on this computer') for path in paths if BLOCKED_PATHS.search(path)]


# --- 3. collected data copied into tests and examples ---

SMALL_WORDS = set('a an and as at be but by for from has if in into is it its of on or so than that the then this to was we while with'.split())


def runs(text, size=10):
    """Ten-word runs of prose. Field names, CSV headers and lists of dates or numbers are not prose."""
    words = re.sub(r'[^a-z0-9]+', ' ', re.sub(r'\w+_\w+|"\w+"\s*:', ' ', text.lower())).split()
    for i in range(len(words) - size + 1):
        run = words[i:i + size]
        if sum(w in SMALL_WORDS for w in run) >= 3 and sum(w.isalpha() for w in run) >= 7:
            yield ' '.join(run)


def load_collected(root=ROOT):
    """({price: tickers}, ten-word runs of text) from the decision ledger and the saved nights."""
    prices, texts = {}, set()

    def walk(node):
        if isinstance(node, dict):
            for value in node.values():
                walk(value)
        elif isinstance(node, list):
            for value in node:
                walk(value)
        elif isinstance(node, str) and len(node) > 30:
            texts.add(node)

    ledger = os.path.join(root, 'data', 'ledger', 'decisions.jsonl')
    for line in read(ledger).splitlines() if os.path.isfile(ledger) else ():
        try:
            row = json.loads(line)
        except ValueError:
            continue
        walk(row)
        for value in row.values():
            if isinstance(value, float) and value > 5 and abs(value - round(value)) > 0.004:
                prices.setdefault(round(value, 2), set()).add(str(row.get('ticker')))
    for name in ('pipeline.json', 'brief-data.json'):
        for path in glob.glob(os.path.join(root, 'logs', 'nightly', '*', name)):
            try:
                walk(json.loads(read(path)))
            except ValueError:
                continue
    return prices, {hash(run) for text in texts for run in runs(text)}


def is_fixture(where):
    name = file_of(where)
    return bool(re.search(r'test|fixture|spec|mock|sample|example', name, re.I)) and not re.search(r'\.md$', name) and not GENERATED.search(name)


def collected_findings(lines, prices, grams, root=ROOT):
    """A price counts only when its ticker is in the same file; ordinary numbers match prices by chance."""
    fixtures = [line for line in lines if is_fixture(line.where)]
    texts = {}
    for line in fixtures:
        texts[file_of(line.where)] = texts.get(file_of(line.where), '') + line.text + '\n'
    for name in texts:
        path = os.path.join(root, name)
        if os.path.isfile(path):
            texts[name] += read(path)
    out = []
    for line in fixtures:
        if any(hash(run) in grams for run in runs(line.text)):
            out.append((line.where, 'text from a real run'))
            continue
        for number in re.findall(r'(?<![\d.])\d+\.\d{2}(?![\d.])', line.text):
            tickers = prices.get(round(float(number), 2), ())
            if any(re.search(r'\b' + re.escape(t) + r'\b', texts[file_of(line.where)]) for t in tickers):
                out.append((line.where, 'a price recorded in the decision ledger'))
                break
    return out


# --- 4. gitleaks ---

def gitleaks(lines):
    """Findings, or None when gitleaks cannot run here. It reads stdin, and the container has no network."""
    lines = [line for line in lines if not GENERATED.search(file_of(line.where))]
    config = os.path.join(ROOT, '.github', '.gitleaks.toml')
    options = ['stdin', '--no-banner', '--redact=100', '--exit-code', '3', '--log-level', 'error',
               '--report-format', 'json', '--report-path', '-']
    docker = shutil.which('docker')
    if shutil.which('gitleaks'):
        command = ['gitleaks', *options, '--config', config]
    elif docker and not subprocess.run([docker, 'image', 'inspect', GITLEAKS_IMAGE], capture_output=True).returncode:
        command = [docker, 'run', '-i', '--rm', '--network', 'none', '-v', config + ':/config.toml:ro', GITLEAKS_IMAGE,
                   *options, '--config', '/config.toml']
    else:
        return None
    done = subprocess.run(command, input='\n'.join(line.text for line in lines).encode('utf-8'), capture_output=True)
    if done.returncode == 0:
        return []
    if done.returncode == 3:
        try:
            return [(lines[leak['StartLine'] - 1].where, 'gitleaks: ' + leak['RuleID']) for leak in json.loads(done.stdout)]
        except (ValueError, KeyError, IndexError):
            return [('the checked text', 'a secret found by gitleaks')]
    print('[privacy] gitleaks failed: ' + done.stderr.decode('utf-8', 'replace').strip()[-300:])
    return None


# --- what to check ---

def message_lines(text, where):
    """Commit message lines without git's own comments and the attribution trailers."""
    return [Line('%s:%d' % (where, i), line) for i, line in enumerate(text.splitlines(), 1)
            if not line.startswith('#') and not re.match(r'(?:Co-Authored-By|Signed-off-by):', line, re.I)]


def commits_in(revisions):
    """The messages, added lines and file names of the commits; a merge counts only its own changes."""
    lines, paths = [], set()
    for commit in git('rev-list', *revisions).split():
        lines += message_lines(git('log', '-1', '--format=%B', commit), 'message of ' + commit[:8])
        lines += added_lines(git('show', '--format=', '--no-color', '--no-ext-diff', '--unified=0', commit))
        paths.update(git('show', '--format=', '--name-only', '--diff-filter=d', commit).split('\n'))
    return lines, sorted(paths - {''})


def pushed(refs):
    """Everything the remote does not have yet, with the branch names it would show."""
    lines, paths = [], []
    for entry in refs.splitlines():
        _local_ref, local_sha, remote_ref, _remote_sha = entry.split()
        if not local_sha.strip('0'):
            continue  # deleting a branch
        more, names = commits_in([local_sha, '--not', '--remotes'])
        lines += [Line('branch name', remote_ref)] + more
        paths += names
    return lines, paths


def tracked():
    lines, paths = [], [p for p in git('ls-files', '-z').split('\0') if p]
    for name in paths:
        path = os.path.join(ROOT, name)
        if os.path.isfile(path):
            text = read(path)
            if '\0' not in text:
                lines += [Line('%s:%d' % (name, i), line) for i, line in enumerate(text.splitlines(), 1)]
    return lines, paths


def check(lines, paths=(), use_gitleaks=True):
    findings = path_findings(paths) + value_findings(lines, {**machine_values(), **private_values()}) + pattern_findings(lines)
    if any(is_fixture(line.where) for line in lines):
        findings += collected_findings(lines, *load_collected())
    if use_gitleaks and lines:
        leaks = gitleaks(lines)
        if leaks is None:
            print('[privacy] NOTE: gitleaks did not run. Install it, or start Docker and run: docker pull ' + GITLEAKS_IMAGE)
        findings += leaks or []
    return sorted(set(findings))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--staged', action='store_true')
    mode.add_argument('--message', metavar='FILE')
    mode.add_argument('--push', action='store_true')
    mode.add_argument('--range', metavar='A..B')
    mode.add_argument('--text', metavar='FILE')
    mode.add_argument('--all', action='store_true')
    args = parser.parse_args(argv)

    paths = []
    if args.staged:
        lines = added_lines(git('diff', '--cached', '--no-color', '--no-ext-diff', '--unified=0'))
        lines.append(Line('branch name', git('branch', '--show-current').strip()))
        paths = [p for p in git('diff', '--cached', '--name-only', '--diff-filter=d').split('\n') if p]
    elif args.message:
        lines = message_lines(read(args.message), 'commit message')
    elif args.push:
        lines, paths = pushed(sys.stdin.read())
    elif args.range:
        lines, paths = commits_in([args.range])
    elif args.all:
        lines, paths = tracked()
    else:
        text = sys.stdin.read() if args.text == '-' else read(args.text)
        lines = [Line('text:%d' % i, line) for i, line in enumerate(text.splitlines(), 1)]

    findings = check(lines, paths, use_gitleaks=not args.message)
    for where, what in findings:
        print('[privacy] %s  %s' % (where, what))
    if findings:
        print('[privacy] Stopped: %d finding(s). Remove them or use a placeholder.' % len(findings))
        return 1
    print('[privacy] clean, %d lines checked' % len(lines))
    return 0


if __name__ == '__main__':
    sys.exit(main())
