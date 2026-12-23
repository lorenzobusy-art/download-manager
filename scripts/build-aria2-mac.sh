#!/bin/bash
# Compila aria2c per Mac (Apple Silicon e Intel): il progetto non pubblica un eseguibile pronto.
# Usa solo librerie già presenti in macOS. Serve Xcode (o i Command Line Tools).
set -euo pipefail

VERSION=1.37.0
SHA256=60a420ad7085eb616cb6e2bdf0a7206d68ff3d37fb5a956dc44242eb2f79b66b
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export MACOSX_DEPLOYMENT_TARGET=12.0

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
curl -fsSL -o "$WORK/aria2.tar.xz" "https://github.com/aria2/aria2/releases/download/release-$VERSION/aria2-$VERSION.tar.xz"
echo "$SHA256  $WORK/aria2.tar.xz" | shasum -a 256 -c -

SDK="$(xcrun --show-sdk-path)"
for ARCH in arm64 x64; do
  OUT="$ROOT/resources/bin/darwin-$ARCH"
  [ -x "$OUT/aria2c" ] && continue
  CPU=$([ "$ARCH" = x64 ] && echo x86_64 || echo arm64)
  HOST=$([ "$ARCH" = x64 ] && echo x86_64 || echo aarch64)-apple-darwin
  mkdir -p "$WORK/$ARCH"
  tar -xf "$WORK/aria2.tar.xz" -C "$WORK/$ARCH" --strip-components=1
  (
    cd "$WORK/$ARCH"
    ./configure --host="$HOST" --disable-nls \
      --with-appletls --without-openssl --without-gnutls --without-libnettle --without-libgcrypt \
      --without-libgmp --without-libssh2 --without-libcares --without-sqlite3 --without-libexpat --with-libxml2 \
      CC="clang -arch $CPU" CXX="clang++ -arch $CPU" \
      ZLIB_CFLAGS=" " ZLIB_LIBS="-lz" \
      LIBXML2_CFLAGS="-I$SDK/usr/include/libxml2" LIBXML2_LIBS="-lxml2" \
      LIBS="-framework Security"
    make -j"$(sysctl -n hw.ncpu)"
  )
  mkdir -p "$OUT"
  cp "$WORK/$ARCH/src/aria2c" "$OUT/aria2c"
  strip "$OUT/aria2c"
  codesign --force --sign - "$OUT/aria2c"
  cp "$ROOT/resources/bin/win32-x64/COPYING" "$OUT/COPYING"
  # Non deve dipendere da nulla che un Mac non abbia già.
  lipo -archs "$OUT/aria2c" | grep -qx "$CPU"
  if otool -L "$OUT/aria2c" | tail -n +2 | grep -Ev '^[[:space:]]*(/usr/lib|/System)/'; then
    echo "aria2c ($ARCH) usa librerie non di sistema" >&2
    rm "$OUT/aria2c"
    exit 1
  fi
done
