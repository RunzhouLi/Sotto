"""Run from the fork's Compose directory after the deployment checks pass."""

import argparse
import re
import subprocess
from pathlib import Path


def docker(*args, cwd=None):
    return subprocess.check_output(["docker", *args], cwd=cwd, text=True).splitlines()


def finish(verified, backup, apply):
    if not re.fullmatch(r"[a-f0-9]{40}", verified):
        raise SystemExit("Expected the verified full commit SHA")
    roles = ("web", "workers")
    live = docker("compose", "ps", "--format", "{{.Service}} {{.Image}} {{.Health}}", *roles)
    if sorted(live) != [f"{role} ghcr.io/runzhouli/sotto-{role}:{verified} healthy" for role in roles]:
        raise SystemExit("Both services must be healthy on the verified SHA")

    tags = re.findall(r"^SOTTO_IMAGE_TAG=([a-f0-9]{40})$", (backup / ".env").read_text(), re.M)
    if len(tags) != 1 or tags[0] == verified:
        raise SystemExit("Rollback backup must contain the previous full SHA")
    previous = docker("compose", "config", "--images", *roles, cwd=backup)
    for role in roles:
        ref = f"ghcr.io/runzhouli/sotto-{role}:{tags[0]}"
        if ref not in previous:
            raise SystemExit(f"Backup does not resolve to {ref}")
        docker("manifest", "inspect", ref)

    # Protect aliases of used IDs and container references whose tag has moved.
    containers = docker("container", "ls", "-aq", "--no-trunc")
    if not containers:
        raise SystemExit("No containers found")
    used = docker("container", "inspect", "-f", "{{.Image}} {{.Config.Image}}", *containers)
    protected = set(" ".join(used).split())
    images = docker("image", "ls", "--no-trunc", "--format", "{{.ID}} {{.Repository}}:{{.Tag}}")
    for line in images:
        image, ref = line.split()
        if image in protected or ref in protected:
            continue
        if re.fullmatch(r"ghcr\.io/(runzhouli|affromero)/sotto-(web|workers):[\w.-]+", ref):
            print("Remove", ref)
            if apply:
                subprocess.run(["docker", "image", "rm", "--no-prune", ref], check=True)

    builders = docker("buildx", "ls", "--format", "{{.Name}} {{.DriverEndpoint}}")
    if "sotto-fork docker-container" in builders:
        print("Clean dedicated sotto-fork build cache")
        if apply:
            subprocess.run(["docker", "buildx", "prune", "--builder", "sotto-fork", "--force"], check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verified", required=True)
    parser.add_argument("--backup", required=True, type=Path)
    parser.add_argument("--apply", action="store_true", help="Execute the previewed cleanup")
    args = parser.parse_args()
    finish(args.verified, args.backup, args.apply)
