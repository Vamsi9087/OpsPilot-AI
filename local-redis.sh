# Source from the local launcher or test runner.
if ! command -v redis-server >/dev/null || ! command -v redis-cli >/dev/null; then
  cache=${KIROCREW_SCRATCH:-${XDG_CACHE_HOME:-$HOME/.cache}}/opspilot
  mkdir -p -m 700 "$cache"
  if [[ ! -x $cache/redis/usr/bin/redis-server ]]; then
    (
      set -e
      cd "$(mktemp -d "$cache/packages.XXXXXXXX")"
      apt-get download redis-server redis-tools liblzf1
      for package in ./*.deb; do dpkg-deb -x "$package" unpacked; done
      mv -T unpacked "$cache/redis"
    )
  fi
  export PATH="$cache/redis/usr/bin:$PATH"
  export LD_LIBRARY_PATH="$cache/redis/usr/lib/$(dpkg-architecture -qDEB_HOST_MULTIARCH)${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
  redis-server --version
  redis-cli --version
fi
