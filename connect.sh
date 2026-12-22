#!/usr/bin/env bash
# Keep the original command and make target working from any directory.
exec python3 -I "$(dirname "$0")/deploy/connect.py"
