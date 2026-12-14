<p align="center"><img src="assets/logos/easymedia-512.png" width="120" alt="EasyMedia logo"></p>
<h1 align="center">EasyMedia</h1>
<p align="center"><strong>Your TV. Your radio. Your recordings.</strong></p>
<p align="center">Free, open-source desktop media center for Linux, Windows and macOS.</p>
<p align="center"><a href="https://github.com/marcolino/easymedia/releases"><strong>Download</strong></a> · <a href="https://marcolino.github.io/easymedia/">Website</a> · <a href="https://marcolino.github.io/easymedia/it/">Italiano</a> · <a href="docs/user-guide.md">User guide</a></p>
<p align="center"><a href="https://github.com/marcolino/easymedia/releases"><img alt="Release" src="https://img.shields.io/github/v/release/marcolino/easymedia"></a> <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-blue"></a>
<a href="https://github.com/marcolino/easymedia/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/marcolino/easymedia/total?color=blue"></a> <a href="https://github.com/marcolino/easymedia/actions/workflows/build-release.yml"><img alt="Build status" src="https://github.com/marcolino/easymedia/actions/workflows/build-release.yml/badge.svg"></a> </p>
<p align="center"> <img src="docs/assets/screenshots/home.png" alt="EasyMedia main interface" _width="900"> </p>

## Everything in one place

EasyMedia brings live television, internet radio and official streaming websites together in a customizable fullscreen interface. Start with the Italian catalogue or add your own stations.

- **Watch and listen:** TV, radio, favorites, groups and numeric channel shortcuts.
- **Discover:** search IPTV-org and Radio Browser catalogues or add your own URLs.
- **Plan:** XMLTV programme guide and scheduled viewing.
- **Record:** immediate, scheduled and recurring recordings of eligible streams using bundled FFmpeg.
- **Remote control:** configure your own keyboard-emulating remote, share profiles, and control native playback volume. See the [remote setup guide](docs/remotes/README.md).
- **Personalize:** light/dark appearance, configuration export/import and English, Italian, French and German interfaces.
- **Streaming services:** open official websites, using your own account where required.

## Download and install

Visit [GitHub Releases](https://github.com/marcolino/easymedia/releases) for available installers and checksums.

| Platform                    | Packages      | Status                                                    |
| --------------------------- | ------------- | --------------------------------------------------------- |
| Linux x64                   | DEB, AppImage | Ubuntu development tested                                 |
| Windows x64                 | EXE installer | 1.3 runtime verification pending          |
| macOS Intel / Apple Silicon | DMG, ZIP      | Experimental; unsigned, not notarized; runtime unverified |

On Ubuntu/Debian, install the downloaded DEB (substitute its actual filename):

```bash
sudo apt install ./easymedia_1.3.0_amd64.deb
```

Windows users can run the downloaded installer. See the [user guide](docs/user-guide.md) for controls, settings and platform notes.

## Screenshots

### Electronic Programme Guide

![Electronic Programme Guide](docs/assets/screenshots/epg.png)

### Recording management

![Recording management](docs/assets/screenshots/recordings.png)

## What to know

Stream availability and programme coverage depend on providers. Some services require subscriptions. EasyMedia does not bypass authentication, DRM or geographical restrictions. Record only content you are authorized to record. Radio listening is supported; audio-only radio recording and improved crash recovery are planned for 1.4, not available in 1.3. Native RaiPlay recording is not enabled; some RaiPlay channels have known playback or guide limitations. Configurable remote profiles and system-volume control have been tested interactively on Ubuntu with FLIRC; Windows and macOS runtime validation remains pending.

## Development and feedback

See [build instructions](BUILD.md), [changelog](CHANGELOG.md), [roadmap](docs/development/roadmap.md) and [user guide](docs/user-guide.md). Report bugs or suggest improvements in [GitHub Issues](https://github.com/marcolino/easymedia/issues). Include your OS, version and reproduction steps; never include private stream tokens or credentials.

If EasyMedia is useful to you, consider starring the repository or sharing it with someone who might enjoy it.

EasyMedia source code is licensed under the [MIT license](LICENSE). Bundled components retain their respective licenses. EasyMedia is independent of broadcasters and streaming providers.
