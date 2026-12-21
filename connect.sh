#!/usr/bin/env bash
# One-time setup for the existing history-dog Worker. Run locally, never in CI.
set -euo pipefail
repo=notarealdeveloper/history.dog
if ! command -v gh >/dev/null; then
  echo 'Install GitHub CLI from https://cli.github.com/ and retry make connect.' >&2
  exit 1
fi
gh auth status --hostname github.com >/dev/null 2>&1 || gh auth login --hostname github.com --web

# gh returns names, never the secret values. Leave existing settings alone.
configured=$(gh secret list --repo "$repo" --app actions --json name --jq '.[].name')
for name in CLOUDFLARE_ACCOUNT_ID CLOUDFLARE_API_TOKEN; do
  if ! grep -Fxq "$name" <<<"$configured"; then
    if [[ ! -t 0 ]]; then
      echo "Missing $name. Use a local terminal for the private prompt, or set it in https://github.com/$repo/settings/secrets/actions and rerun make connect." >&2
      exit 1
    fi
    case "$name" in
      CLOUDFLARE_ACCOUNT_ID) echo 'Use the account ID for the existing history-dog Worker.' ;;
      CLOUDFLARE_API_TOKEN) echo 'Use a dedicated Edit Cloudflare Workers token scoped to the owning account and history.dog zone.' ;;
    esac
    gh secret set "$name" --repo "$repo" --app actions
  fi
done

latest_run() {
  gh run list --repo "$repo" --workflow deploy.yml --branch master \
    --event workflow_dispatch --limit 1 --json databaseId --jq '.[0].databaseId // empty'
}
previous=$(latest_run)
gh workflow run deploy.yml --repo "$repo" --ref master
for try in {1..20}; do
  run=$(latest_run)
  if [[ -n "$run" && "$run" != "$previous" ]]; then
    echo "https://github.com/$repo/actions/runs/$run"
    gh run watch "$run" --repo "$repo" --exit-status
    verified=$(gh run view "$run" --repo "$repo" --json jobs \
      --jq '.jobs[].steps[] | select(.name == "Verify the public edition") | .conclusion')
    if [[ "$verified" != success ]]; then
      echo 'The run finished without confirming a live deployment.' >&2
      exit 1
    fi
    echo 'Verified the published site and PDF at https://history.dog/'
    exit 0
  fi
  sleep 3
done
echo "Could not identify the new run. Check https://github.com/$repo/actions/workflows/deploy.yml" >&2
exit 1
