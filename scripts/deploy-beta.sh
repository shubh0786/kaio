#!/usr/bin/env bash
# deploy-beta.sh — publish a Kaio BETA build to https://shubh0786.github.io/kaio/beta/
#
# What it does:
#   1. Builds with BASE_PATH=/kaio/beta/ (beta title/badge/manifest marking
#      is applied automatically by vite.config.ts).
#   2. Clones the gh-pages branch into a temp directory.
#   3. Rsyncs dist/ into ONLY the beta/ subfolder of that clone
#      (--delete applies inside beta/ only; live root files are untouched
#      and the script aborts if git sees any change outside beta/).
#   4. Shows the diff stat, asks for confirmation, commits and pushes
#      gh-pages. The live site at /kaio/ is never modified.
#
# Usage:
#   scripts/deploy-beta.sh             # build + confirm + publish beta
#   scripts/deploy-beta.sh --dry-run   # build + stage in temp clone + show
#                                      # diff, but do NOT commit or push
#   scripts/deploy-beta.sh --yes       # skip the confirmation prompt
#   scripts/deploy-beta.sh --allow-dirty
#                                      # allow publishing from a dirty tree
#                                      # (default: refuse, so beta always
#                                      # matches a committed revision)
#
# WARNING — shared storage: /kaio/beta/ is the SAME ORIGIN as /kaio/, so
# beta and live share localStorage on a device. Testing beta on a phone
# that holds real cafe records can read/write the live data (and a beta
# schema migration would affect live). Prefer a separate browser/profile
# or a test device for beta, and export a backup first.
set -euo pipefail

DRY_RUN=0
ASSUME_YES=0
ALLOW_DIRTY=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --yes) ASSUME_YES=1 ;;
    --allow-dirty) ALLOW_DIRTY=1 ;;
    -h|--help) sed -n '2,32p' "$0"; exit 0 ;;
    *) echo "Unknown argument: $arg (try --help)" >&2; exit 2 ;;
  esac
done

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

command -v git >/dev/null || { echo "ERROR: git not found." >&2; exit 1; }
command -v rsync >/dev/null || { echo "ERROR: rsync not found (needed to sync only beta/)." >&2; exit 1; }
command -v npm >/dev/null || { echo "ERROR: npm not found." >&2; exit 1; }

REMOTE_URL="$(git remote get-url origin)"
case "$REMOTE_URL" in
  *shubh0786/kaio*) ;;
  *) echo "WARNING: origin is '$REMOTE_URL', not shubh0786/kaio — check this is the right repo." >&2 ;;
esac

SOURCE_REV="$(git rev-parse --short HEAD)"
echo "Kaio beta deploy from $REPO_ROOT @ $SOURCE_REV"
echo "Target: gh-pages branch, beta/ subfolder only (live /kaio/ untouched)."
echo "Reminder: beta shares localStorage with live (same origin) — use a test browser/device."
[ "$DRY_RUN" = 1 ] && echo "DRY RUN: will build and stage, but NOT commit or push."

# Refuse to publish uncommitted work (beta should match a known revision).
# dist/ is gitignored; the snapshot-sync file is tooling state, not source.
DIRTY="$(git status --porcelain -- . ':(exclude)dist.muse-github-snapshot-sync.json')"
if [ -n "$DIRTY" ]; then
  echo "Working tree is dirty:" >&2
  echo "$DIRTY" >&2
  if [ "$DRY_RUN" = 1 ]; then
    echo "Continuing anyway because this is a dry run." >&2
  elif [ "$ALLOW_DIRTY" = 1 ]; then
    echo "Continuing anyway because --allow-dirty was given." >&2
  else
    echo "ERROR: commit or stash first, or pass --allow-dirty." >&2
    exit 1
  fi
fi

echo "Building beta (BASE_PATH=/kaio/beta/)..."
BASE_PATH=/kaio/beta/ VITE_KAIO_BETA=1 npm run build

# Sanity-check the build really is a beta build before publishing anything.
[ -f dist/index.html ] || { echo "ERROR: dist/index.html missing after build." >&2; exit 1; }
[ ! -d dist/beta ] || { echo "ERROR: dist/beta exists — refusing to nest beta inside beta." >&2; exit 1; }
grep -q '/kaio/beta/assets/' dist/index.html \
  || { echo "ERROR: dist/index.html has no /kaio/beta/assets/ paths — not a beta build." >&2; exit 1; }
grep -q '<title>Kaio (Beta)' dist/index.html \
  || { echo "ERROR: beta title marking missing from dist/index.html." >&2; exit 1; }
if grep -qE '(src|href)="/kaio/(assets|manifest|registerSW)' dist/index.html; then
  echo "ERROR: dist/index.html leaks live-root asset paths (/kaio/assets...)." >&2
  exit 1
fi
grep -q '"scope":"/kaio/beta/"' dist/manifest.webmanifest \
  || { echo "ERROR: PWA manifest scope is not /kaio/beta/." >&2; exit 1; }
echo "Beta build checks passed (asset paths, title, manifest scope)."

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT
PAGES_DIR="$TMP_DIR/gh-pages"

echo "Cloning gh-pages branch to temp dir..."
git clone --quiet --branch gh-pages --depth 1 "$REMOTE_URL" "$PAGES_DIR"

# Sync ONLY beta/. --delete removes stale beta files; nothing outside
# beta/ can be touched by this rsync.
mkdir -p "$PAGES_DIR/beta"
rsync -a --delete dist/ "$PAGES_DIR/beta/"

# Hard guard: if git sees ANY change outside beta/, abort before commit.
CHANGES="$(git -C "$PAGES_DIR" status --porcelain)"
OUTSIDE_BETA="$(printf '%s\n' "$CHANGES" | grep -vE '^.. beta/' | grep -v '^$' || true)"
if [ -n "$OUTSIDE_BETA" ]; then
  echo "ERROR: changes outside beta/ detected — aborting, live root must not be touched:" >&2
  echo "$OUTSIDE_BETA" >&2
  exit 1
fi

if [ -z "$CHANGES" ]; then
  echo "Beta is already up to date — no changes to publish."
  exit 0
fi

echo "Changes to publish (beta/ only):"
git -C "$PAGES_DIR" add -A beta
git -C "$PAGES_DIR" diff --cached --stat

if [ "$DRY_RUN" = 1 ]; then
  echo "DRY RUN complete: staged diff above was NOT committed or pushed."
  exit 0
fi

if [ "$ASSUME_YES" != 1 ]; then
  printf 'Publish this beta to https://shubh0786.github.io/kaio/beta/ ? [y/N] '
  read -r reply
  case "$reply" in
    y|Y|yes|YES) ;;
    *) echo "Aborted — nothing published."; exit 1 ;;
  esac
fi

git -C "$PAGES_DIR" commit --quiet -m "Deploy Kaio beta (source $SOURCE_REV)"
git -C "$PAGES_DIR" push --quiet origin gh-pages
echo "Beta published: https://shubh0786.github.io/kaio/beta/ (source $SOURCE_REV)"
echo "GitHub Pages may take a minute to serve the new build."
