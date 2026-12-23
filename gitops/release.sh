set -euo pipefail
api="repos/$GITHUB_REPOSITORY"
file=gitops/argo.yaml
[[ "$GITHUB_REF" == refs/heads/main && "$ACCOUNT" =~ ^[0-9]{12}$ ]]
test "$(gh api "$api/commits/main" --jq .sha)" = "$GITHUB_SHA"
names=(checkout inventory engineImage dashboard)
case "$1" in
  rollback)
    [[ "$PREVIOUS" =~ ^[a-f0-9]{40}$ ]]
    git rev-list --first-parent HEAD | grep -Fx "$PREVIOUS" >/dev/null
    git show "$PREVIOUS:$file" > "$file"
    ;;
  promote)
    IFS=, read -ra refs <<< "$IMAGES"
    test "${#refs[@]}" = "${#names[@]}"
    for i in "${!names[@]}"; do
      ref=${refs[i]}
      [[ "$ref" =~ ^[0-9]{12}[.]dkr[.]ecr[.]ap-south-1[.]amazonaws[.]com/opspilot-dev@sha256:[a-f0-9]{64}$ ]]
      sed -i -E "s|name: ${names[i]}, value: \"[^\"]+\"|name: ${names[i]}, value: \"$ref\"|" "$file"
      grep -Fq "name: ${names[i]}, value: \"$ref\"" "$file"
    done
    sed -i -E "s/targetRevision: .*/targetRevision: $GITHUB_SHA/" "$file"
    ;;
  *) exit 1 ;;
esac
test "$(grep -Fc "https://github.com/$GITHUB_REPOSITORY.git" "$file")" = 2
test "$(git hash-object "$file")" != "$(git rev-parse "HEAD:$file")"
test "$(grep -Ec 'targetRevision: [a-f0-9]{40}$' "$file")" = 2
for name in "${names[@]}"; do
  test "$(grep -Ec "name: $name, value: \"$ACCOUNT[.]dkr[.]ecr[.]ap-south-1[.]amazonaws[.]com/opspilot-dev@sha256:[a-f0-9]{64}\"" "$file")" = 1
done
branch="dev-$1-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
title="Dev $1 from ${PREVIOUS:-$GITHUB_SHA}"
gh api "$api/git/refs" -f ref="refs/heads/$branch" -f sha="$GITHUB_SHA" --silent
gh api -X PUT "$api/contents/$file" -f branch="$branch" -f message="$title" \
  -f sha="$(git rev-parse "HEAD:$file")" -f content="$(base64 -w0 "$file")" --silent
gh pr create --base main --head "$branch" --title "$title" \
  --body "Review both source SHAs and four digests. Run $GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID" >> "$GITHUB_STEP_SUMMARY"
