#!/usr/bin/env bash
# Build the web app for production and serve the build (release mode, no dev overhead)
set -euo pipefail
cd "$(dirname "$0")/../maze-web"
npm run build
npm run preview
