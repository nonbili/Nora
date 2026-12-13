#!/usr/bin/env bash
set -e

sed_inplace() {
  if [ "$(uname -s)" = "Darwin" ]; then
    sed -i '' "$@"
  else
    sed -i "$@"
  fi
}

sed_inplace 's/jp.nonbili.nora/jp.nonbili.nora_dev/' app.config.ts
sed_inplace 's/Nora/Nora-dev/' app.config.ts
yes | bun expo prebuild -p android --clean --no-install
sed_inplace 's/release {/release {\
            signingConfig signingConfigs.debug/' android/app/build.gradle
