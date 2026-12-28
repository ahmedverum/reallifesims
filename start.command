#!/bin/bash
# Double-click this on a Mac: starts the helper and opens the page.
cd "$(dirname "$0")" || exit 1
PY=.venv/bin/python; [ -x "$PY" ] || PY=python3
"$PY" helper/start.py "$@"
