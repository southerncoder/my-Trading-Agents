"""python -m unittest tools/test_privacy_check.py   (made-up values only; secrets are put together at run time)"""
import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import privacy_check as pc  # noqa: E402

TOKEN = 'ghp_' + 'aB3dE6gH9j' * 3 + 'kL2mN5'


def line(text, where='src/a.ts:1'):
    return [pc.Line(where, text)]


def found(text, where='src/a.ts:1'):
    return [what for _, what in pc.pattern_findings(line(text, where))]


class AddedLines(unittest.TestCase):
    def test_only_added_lines_with_their_place(self):
        diff = ('diff --git a/x.ts b/x.ts\n--- a/x.ts\n+++ b/x.ts\n@@ -3,0 +4,2 @@ fn\n+one\n+++two\n'
                '@@ -9 +11 @@\n-old\n+new\ndiff --git a/y b/y\n--- /dev/null\n+++ b/y\n@@ -0,0 +1 @@\n+why')
        self.assertEqual(pc.added_lines(diff), [('x.ts:4', 'one'), ('x.ts:5', '++two'), ('x.ts:11', 'new'), ('y:1', 'why')])


class Values(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.put('docker/secrets/news_key.txt', 'q7w8e9r0t1\n')
        self.put('docker/secrets/model-profiles.json', json.dumps(
            {'_note': 'some long note', 'default': 'evenings', 'profiles': {'evenings': {'fast': 'acme-brain:7b', 'decision': '<model>'}}}))
        self.put('.env.local', 'OTHER_API_KEY=publicvalue1\nPRIVATE_URL=http://box.example.net:9\nCOLOR=turquoise-blue\nLOCAL_URL=http://local' 'host:1\n')
        self.put('.env.example', 'OTHER_API_KEY=publicvalue1\n')
        self.values = pc.private_values(self.tmp.name)

    def put(self, name, text):
        path = os.path.join(self.tmp.name, name)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'w', encoding='utf-8') as f:
            f.write(text)

    def test_collects_private_settings_only(self):
        self.assertEqual(set(self.values), {'q7w8e9r0t1', 'acme-brain:7b', 'acme-brain', 'http://box.example.net:9'})

    def test_names_the_setting_and_never_the_value(self):
        hits = pc.value_findings(line('use Acme-Brain here'), self.values)
        self.assertEqual(len(hits), 1)
        self.assertIn('model-profiles.json', hits[0][1])
        self.assertNotIn('acme', hits[0][1].lower())

    def test_part_of_a_longer_word_is_not_a_hit(self):
        self.assertEqual(pc.value_findings(line('acme-brainstorm'), self.values), [])

    def test_a_fresh_clone_has_nothing_to_compare(self):
        with tempfile.TemporaryDirectory() as empty:
            self.assertEqual(pc.private_values(empty), {})
            self.assertEqual(pc.load_collected(empty), ({}, set()))


HOST = 'a host of this computer (hosts belong in docker/secrets/endpoints.env)'
PORT = 'a port (ports belong in docker/secrets/endpoints.env)'


class Patterns(unittest.TestCase):
    def test_caught(self):
        for text, what in [
            ('k = "%s"' % TOKEN, 'a key or token'),
            ('C:' + r'\Users' + r'\somebody\code', 'a personal folder path'),
            ('/home' + '/somebody/code', 'a personal folder path'),
            ('http://192.168' + '.7.20', 'a private network address'),
            ("const m = 'qwen" + "9:1b';", 'a model name'),  # privacy-ok
            ("const m = process.env.QUICK_LLM_MODEL || 'some" + "thing';", 'a built-in default for a required setting'),  # privacy-ok
            ("password: process.env.DB_PASSWORD ?? 'pass" + "word'", 'a built-in default for a required setting'),  # privacy-ok
            ('server_name local' + 'host;', HOST), ('bind 127.0.' + '0.1', HOST), ('listen(p, "0.0.' + '0.0")', HOST), ('host.docker.' + 'internal', HOST),
            ('http://prices' + ':3002/x', PORT), ('const p = process.env.PO' + 'RT || 3001', PORT), ('${WEB_PO' + 'RT:-3001}', PORT),
            ("po" + "rt: 5432", PORT), ('    - "3001' + ':3001"', PORT), ('EXP' + 'OSE 3001', PORT), ('app.lis' + 'ten(3001)', PORT),
            ('postgresql://${U:?set it}:${P}@db' + ':5432/x', PORT), ('docker run -p' + ' 3001:3001 x', PORT),
        ]:
            self.assertEqual(found(text), [what], text)

    def test_left_alone(self):
        for text in ['C:' + r'\Users\<you>\code', '/home/node/app', 'http://192.0.2.10:1', 'version 10.2.3', 'http://<host>:<port>/x', 'PORT=<port>', 'http://prices:${PRICES_PORT}', 'a report: 2026', 'port: 0', "x = env.API_KEY || 'your-key'",
                     "x = process.env.LLM_MAX_TOKENS || '1000'", "x = process.env.NEWS_API_KEY || ''"]:
            self.assertEqual(found(text), [], text)

    def test_marker_and_lock_files_are_skipped(self):
        self.assertEqual(found('http://192.168' + '.7.20 // ' + pc.OK_MARK), [])
        self.assertEqual(found('http://192.168' + '.7.20', 'package-lock.json:5'), [])

    def test_model_names_in_prose_are_fine(self):
        self.assertEqual(found("runs 'qwen" + "9'", 'README.md:3'), [])  # privacy-ok

    def test_passwords_in_messages(self):
        self.assertEqual(found('password = hunter22', 'commit message:1'), ['a password or key being set'])

    def test_paths(self):
        bad = ['docker/secrets/model-profiles.json', 'services/a/.env.local', 'data/ledger/decisions.jsonl', '.mcp.json',
               '.claude/settings.json', '.claude/worktrees/x/a.ts']
        fine = ['docker/secrets/.gitignore', '.claude/skills/x/SKILL.md', '.env.example', 'services/a/.env.local.example', 'services/a/src/data/x.ts']
        self.assertEqual([p for p, _ in pc.path_findings(bad + fine)], bad)


class Collected(unittest.TestCase):
    text = 'The stock is still below its average and we wait for a close over the line before buying'

    def check(self, text, where='tests/a.test.ts:1'):
        return [what for _, what in pc.collected_findings(line(text, where), {41.37: {'ZZZ'}}, {hash(r) for r in pc.runs(self.text)})]

    def test_copied_text_and_prices_in_tests(self):
        self.assertEqual(self.check('x = "%s"' % self.text[10:]), ['text from a real run'])
        self.assertEqual(self.check("{ ticker: 'ZZZ', price: 41.37 }"), ['a price recorded in the decision ledger'])

    def test_chance_matches_are_fine(self):
        self.assertEqual(self.check('{ price: 41.37 }'), [])
        self.assertEqual(self.check(self.text, 'src/a.ts:1'), [])
        self.assertEqual(list(pc.runs('Date,Open,High,Low,Close,Adj Close,Volume 2026-01-02 2026-01-05 2026-01-06')), [])


class Gitleaks(unittest.TestCase):
    def test_the_config_has_rules(self):
        leaks = pc.gitleaks([pc.Line('a:1', 'fine'), pc.Line('a:2', 'token = "%s"' % TOKEN)])
        if leaks is None:
            self.skipTest('gitleaks is not available')
        self.assertEqual([where for where, _ in leaks], ['a:2'])


if __name__ == '__main__':
    unittest.main()
