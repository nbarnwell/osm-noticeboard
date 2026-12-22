#!/usr/bin/env bash
# Updates a deployed noticeboard to the latest origin/main and restarts it.
# Usage: ./scripts/update.sh

set -euo pipefail

# Everything is inside a function so bash has read the whole script before
# git replaces this file.
main() {
    cd "$(dirname "${BASH_SOURCE[0]}")/.."

    # Only a deployed noticeboard should be reset, not a development checkout
    if ! command -v systemctl >/dev/null 2>&1 || ! systemctl cat osm-noticeboard.service >/dev/null 2>&1; then
        echo "Not updating: there is no osm-noticeboard service on this machine." >&2
        exit 1
    fi

    local branch
    branch="$(git rev-parse --abbrev-ref HEAD)"
    if [ "$branch" != "main" ]; then
        echo "Not updating: this checkout is on '$branch', not main." >&2
        exit 1
    fi

    # The reset below would discard these. package-lock.json is left out because
    # 'npm install' can rewrite it and the committed copy is the one to use.
    local changes
    changes="$(git status --porcelain --untracked-files=no -- . ':!package-lock.json')"
    if [ -n "$changes" ]; then
        echo "Not updating: there are local changes that would be lost:" >&2
        echo "$changes" >&2
        exit 1
    fi

    echo "==> Fetching"
    # --force replaces local tags that no longer match the remote
    git fetch origin --tags --force

    echo "==> Updating to origin/main"
    git reset --hard origin/main

    echo "==> Installing dependencies"
    # Not 'npm ci': it deletes node_modules, so sqlite3 is compiled from source
    # on every run where there's no ready-made binary (32-bit Raspberry Pi OS),
    # which is very slow. 'npm install' keeps the copy that's already built.
    npm install

    echo "==> Recording the version"
    npm run update-version

    echo "==> Restarting the service"
    sudo systemctl restart osm-noticeboard

    echo "Done."
}

main "$@"
exit
