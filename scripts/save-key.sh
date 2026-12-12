#!/bin/bash
# Saves an API key into fedo/.env, on this computer only, without ever showing it.
#   bash scripts/save-key.sh
# It asks for the key: paste it and press Enter (nothing appears while you paste, that is intended).
# The kind of key is recognised by its prefix:
#   sk-or-…  → OPENROUTER_API_KEY   (Jev, and everything else through OpenRouter)
#   sk-…     → OPENAI_API_KEY       (OpenAI directly)
# .env is in .gitignore (never committed) and only readable by you (chmod 600).
set -euo pipefail
cd "$(dirname "$0")/.."

printf 'Key einfügen und Enter drücken (die Eingabe bleibt unsichtbar): '
IFS= read -rs key
printf '\n'
key="$(printf '%s' "$key" | tr -d '[:space:]')"

case "$key" in
  sk-or-*) name="OPENROUTER_API_KEY"; label="OpenRouter" ;;
  sk-*)    name="OPENAI_API_KEY";     label="OpenAI" ;;
  *)
    echo "Das ist kein API-Key (er muss mit sk- beginnen). Nichts gespeichert."
    exit 1
    ;;
esac
if [ "${#key}" -lt 30 ]; then
  echo "Das ist zu kurz für einen API-Key (${#key} Zeichen). Nichts gespeichert."
  exit 1
fi

touch .env
chmod 600 .env
tmp="$(mktemp .env.XXXXXX)"
chmod 600 "$tmp"
grep -v "^${name}=" .env > "$tmp" || true
printf '%s=%s\n' "$name" "$key" >> "$tmp"
mv "$tmp" .env

if git check-ignore -q .env 2>/dev/null; then where="nur lokal, Git ignoriert die Datei"; else where="ACHTUNG: .env steht nicht in .gitignore"; fi
echo "${label}-Key gespeichert (${#key} Zeichen, endet auf …${key: -4}; ${where})."
