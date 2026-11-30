#!/usr/bin/env bash
set -euo pipefail

# Build unmodified LGPL FFmpeg with native TLS and no optional GPL libraries.
version=7.1.1
root=$(cd "$(dirname "$0")/.." && pwd)
case "$(uname -s)" in
  Linux*) platform=linux; tls=--enable-gnutls; jobs=$(nproc); suffix='' ;;
  Darwin*) platform=darwin; tls=--enable-securetransport; jobs=$(sysctl -n hw.ncpu); suffix='' ;;
  MINGW*|MSYS*) platform=win32; tls=--enable-schannel; jobs=$(nproc); suffix=.exe ;;
  *) echo 'Unsupported build platform' >&2; exit 1 ;;
esac
case "$(uname -m)" in
  x86_64|amd64) arch=x64 ;;
  arm64|aarch64) arch=arm64 ;;
  *) echo 'Unsupported architecture' >&2; exit 1 ;;
esac
out="$root/vendor/ffmpeg/$platform-$arch"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
curl --fail --location --retry 3 "https://ffmpeg.org/releases/ffmpeg-$version.tar.xz" -o source.tar.xz
# Optional trusted checksum supplied by release operator.
if [[ -n ${FFMPEG_SHA256:-} ]]; then
  actual=$(openssl dgst -sha256 source.tar.xz | awk '{print $NF}')
  [[ "$actual" == "$FFMPEG_SHA256" ]]
fi
tar xf source.tar.xz
cd "ffmpeg-$version"
extra=()
if [[ "$platform" == win32 ]]; then extra+=(--extra-ldflags=-static); fi
./configure --disable-autodetect --disable-doc --disable-debug --disable-ffplay \
  --disable-shared --enable-static --disable-gpl --disable-nonfree --disable-version3 \
  --disable-x86asm "$tls" "${extra[@]}"
make -j"$jobs"
mkdir -p "$out"
cp "ffmpeg$suffix" "ffprobe$suffix" "$out/"
cp COPYING.LGPLv2.1 "$out/"
cp "$work/source.tar.xz" "$out/ffmpeg-$version.tar.xz"
cp "$root/scripts/build-media-tools.sh" "$out/"
cp ffbuild/config.log "$out/build-config.log"
"$out/ffmpeg$suffix" -version
"$out/ffprobe$suffix" -version
"$out/ffmpeg$suffix" -protocols | grep -w https
