#!/usr/bin/env bash
# Fetch the ARM64 linker inputs without installing a second GTK stack.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .build/arm/lists/partial
cd .build/arm
echo 'deb [arch=arm64] http://ports.ubuntu.com/ubuntu-ports focal main' > arm.list
opts=(-o APT::Architecture=arm64 -o Dir::Etc::sourcelist="$PWD/arm.list"
      -o Dir::Etc::sourceparts=- -o Dir::State::lists="$PWD/lists")
apt-get "${opts[@]}" update -qq
apt-get "${opts[@]}" download libgtk-3-0 libglib2.0-0 libcairo2
sha256sum -c - <<'SUMS'
90788fed3382d5089bc4fe467d49a93f639a80ae9c7b3e6ae1a56f778aa9789b  libglib2.0-0_2.64.2-1~fakesync1_arm64.deb
3bd8e8d84113d866fb8a70c33f7018d1ecc77ce8c8aae31b54567d6e396d61b9  libgtk-3-0_3.24.18-1ubuntu1_arm64.deb
afdf13c7d5ee20e910349a555d23d86ab373450e9eab099fe0cc1ddcbf410fba  libcairo2_1.16.0-4ubuntu1_arm64.deb
SUMS
for pkg in libgtk-3-0_3.24.18-1ubuntu1_arm64.deb libglib2.0-0_2.64.2-1~fakesync1_arm64.deb libcairo2_1.16.0-4ubuntu1_arm64.deb; do
    dpkg-deb -x "$pkg" .
done
