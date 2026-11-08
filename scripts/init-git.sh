#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
if [[ -d .git ]]; then
  echo 'Git is already initialized here.'
else
  git init -b main
fi
git add .
git commit -m "Initial project setup: Express API, database schema, and documentation"
# A second branch exists, but the default branch stays main.
git branch develop || true
printf '\nGit initialized. Create an empty PRIVATE repository on GitHub, then run:\n'
printf '  git remote add origin https://github.com/YOUR_USERNAME/breakout-rooms-iba.git\n'
printf '  git push -u origin main\n'
printf '  git push -u origin develop\n'
