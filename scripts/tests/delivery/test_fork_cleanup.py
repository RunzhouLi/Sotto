import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import call, patch

from scripts.fork import finish_deploy


class ForkCleanupTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.backup = Path(directory.name)
        self.sha = "a" * 40
        previous = "b" * 40
        (self.backup / ".env").write_text(f"SOTTO_IMAGE_TAG={previous}\n")
        web = "ghcr.io/runzhouli/sotto-web"
        workers = "ghcr.io/runzhouli/sotto-workers"
        self.live = [f"web {web}:{self.sha} healthy", f"workers {workers}:{self.sha} healthy"]
        self.old = f"{web}:{previous}"
        self.upstream = "ghcr.io/affromero/sotto-workers:514f43d6"
        self.responses = [
            self.live, [self.old, f"{workers}:{previous}"], [], [],
            ["running", "stopped"],
            [f"one {web}:{self.sha}", f"two {workers}:moved"],
            [f"one {web}:alias", f"three {workers}:moved", f"four {self.old}",
             f"five {self.upstream}", "six ghcr.io/runzhouli/sotto-extra:dev",
             "seven ghcr.io/other/sotto-web:old", f"eight {web}:<none>"],
            ["default docker", "other docker-container"],
        ]

    def run_cleanup(self, apply=True):
        with patch.object(finish_deploy, "docker", side_effect=self.responses), \
                patch.object(subprocess, "run") as run:
            finish_deploy.finish(self.sha, self.backup, apply)
            return run.call_args_list

    def test_only_unused_allowed_tags(self):
        self.assertEqual(self.run_cleanup(), [
            call(["docker", "image", "rm", "--no-prune", ref], check=True)
            for ref in (self.old, self.upstream)
        ])

    def test_dedicated_builder_and_preview(self):
        self.responses[-1].append("sotto-fork docker-container")
        self.assertEqual(self.run_cleanup(False), [])
        self.assertEqual(self.run_cleanup()[-1], call(
            ["docker", "buildx", "prune", "--builder", "sotto-fork", "--force"], check=True
        ))

    def test_failed_checks_stop_cleanup(self):
        self.responses[2] = subprocess.CalledProcessError(1, "manifest")
        with self.assertRaises(subprocess.CalledProcessError):
            self.run_cleanup()
        (self.backup / ".env").write_text("SOTTO_IMAGE_TAG=latest\n")
        with self.assertRaisesRegex(SystemExit, "previous full SHA"):
            self.run_cleanup()
        self.live[0] = self.live[0].replace(" healthy", " unhealthy")
        with self.assertRaisesRegex(SystemExit, "healthy"):
            self.run_cleanup()
