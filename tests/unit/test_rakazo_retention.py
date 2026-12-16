import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from corns.hosts.esbirros.esbirros import retener_imagenes as retention


class Retention(unittest.TestCase):
    def setUp(self):
        self.sha = 'sha-' + 'a' * 40
        self.old = 'sha-' + 'b' * 40
        self.cached = 'cached-' + 'c' * 16 + '-' + 'd' * 64
        self.image = {
            'Id': 'sha256:' + 'd' * 64,
            'RepoTags': [retention.COMPUTER + ':' + t for t in (self.old, self.cached)],
            'Metadata': {'LastTagTime': '2026-01-01T10:00:00Z'},
        }

    def test_only_old_official_builds(self):
        cutoff = datetime(2026, 1, 2, tzinfo=timezone.utc)
        self.assertTrue(retention.eligible(self.image, cutoff))
        self.assertFalse(retention.eligible(self.image, cutoff - timedelta(days=1)))
        for extra in ['local/app:' + self.old, retention.APP + ':v0.16.0',
                      retention.COMPUTER + ':latest', retention.COMPUTER + ':' + self.cached[:-1] + '0']:
            with self.subTest(extra=extra):
                mixed = dict(self.image, RepoTags=self.image['RepoTags'] + [extra])
                self.assertFalse(retention.eligible(mixed, cutoff))

    @patch.object(retention, 'docker')
    @patch.object(retention, 'ENV')
    def test_previous_computer_protected_by_cached_id(self, env, docker):
        env.read_text.return_value = (f'RAKAZO_IMAGE_TAG={self.sha}\nRAKAZO_IMAGE_TAG_PREVIOUS={self.old}\n'
                                      f'RAKAZO_COMPUTER_IMAGE_TAG={self.sha}\nRAKAZO_COMPUTER_IMAGE_TAG_PREVIOUS={self.cached}')
        state = f'{{"running":false,"currentTag":"{self.sha}","previousTag":"{self.old}"}}'
        docker.side_effect = [state, 'app', 'previous', 'computer', self.image['Id'], self.image['Id'], '']
        retention.main()
        self.assertEqual(docker.call_args_list[4].args[-1], self.image['RepoTags'][1])
        self.assertEqual(docker.call_count, 7)
        env.read_text.return_value = ''
        docker.side_effect = [state]
        with self.assertRaises(RuntimeError):
            retention.main()
        docker.side_effect = ['{"running":true}']
        retention.main()

    @patch.object(retention, 'protected')
    @patch.object(retention, 'docker')
    def test_recheck_before_removal(self, docker, protected):
        import json
        image_id = self.image['Id']
        for container, final_pins, remove in [('stopped', {'pin'}, False), ('', None, False),
                                              ('', {'changed'}, False), ('', {'pin'}, True)]:
            with self.subTest(container=container, pins=final_pins):
                docker.reset_mock()
                protected.side_effect = [{'pin'}, final_pins]
                docker.side_effect = ['', image_id, json.dumps([self.image]), container, image_id, image_id, '']
                retention.main()
                self.assertEqual(docker.call_args_list[3].args, ('ps', '-aq', '--filter', 'ancestor=' + image_id))
                deletes = [c.args for c in docker.call_args_list if c.args[:2] == ('image', 'rm')]
                self.assertEqual(deletes, [('image', 'rm', '--no-prune', *self.image['RepoTags'])] if remove else [])
