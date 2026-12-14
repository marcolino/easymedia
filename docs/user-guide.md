# EasyMedia 1.3.0

EasyMedia is a desktop launcher for live television, internet radio and subscription streaming services. Its fullscreen Home is designed for use on a television with a mouse, keyboard or keyboard-emulating remote control.

![EasyMedia screenshot](assets/screenshots/home.png)

## Installation

| Platform | Package | Status |
|---|---|---|
| Linux x64 | Debian `.deb` / AppImage | Ubuntu runtime tested; 1.3 packaging succeeded |
| Windows x64 | NSIS `.exe` | 1.3 runtime verification pending |
| macOS ARM64 and Intel x64 | `.dmg` / `.zip` | Experimental; packaging verified, runtime and DRM unverified |

On Linux, install the downloaded package (adjust the filename as needed):

```bash
sudo apt install ./EasyMedia-1.3.0-linux-x64.deb
```

Download packages from [GitHub Releases](https://github.com/marcolino/easymedia/releases). On Windows, run the installer. On macOS, experimental builds are unsigned and not notarized. See [BUILD.md](../BUILD.md) for development and packaging instructions.

## Using EasyMedia

Home displays favorites in configurable groups, with logos and optional numeric shortcuts. The last selected station can be restored on startup. Select a tile or enter its number to open a separate fullscreen playback window. The gear button opens Settings. OFF exits the application; operating-system shutdown is the responsibility of the kiosk environment.

### Keyboard and remote controls

See the [remote control setup guide](remotes/README.md) for the STRONG preset and FLIRC mapping reference. In STRONG, F1–F4 open Home, Settings, Recordings and TV Guide respectively; F12 closes secondary views or safely exits from Home. Press Escape to return from ordinary streaming or secondary views. F11 toggles Home fullscreen.

In Settings → Remote control, choose Keyboard, STRONG or a custom profile. Configure shows the full action grid, with green assigned keycaps and a gold current action. Custom profiles can be renamed, deleted, imported and exported. During native playback, volume and mute control the system audio output when supported, otherwise internal player gain is used with a one-time warning. Opening or closing EasyMedia does not change system volume.

Numeric entry is confirmed after 1.5 seconds of inactivity, on Enter, or after four digits. TV, radio and services share optional unique numbers from 0 to 9999. Interactive web services retain normal typing; press F12 to return to Home. Settings text fields are not channel-selection inputs.

## Factory favorites

The following 25 entries are selected by default, in group order. Other factory entries remain in the catalogue without being favorites.

| Group | Channel | Number |
|---|---|---:|
| RAI | Rai 1 | 1 |
| RAI | Rai 2 | 2 |
| RAI | Rai 3 | 3 |
| RAI | Rai News 24 | 48 |
| Mediaset | Rete 4 | 4 |
| Mediaset | Canale 5 | 5 |
| Mediaset | Italia 1 | 6 |
| Altri canali | LA7 | 7 |
| Altri canali | TV8 | 8 |
| Altri canali | NOVE | 9 |
| Streaming | Netflix | 101 |
| Streaming | Prime Video | 102 |
| Streaming | YouTube | 108 |
| Radio | Rai Radio 1 | 201 |
| Radio | Rai Radio 2 | 202 |
| Radio | Rai Radio 3 | 203 |
| Radio | Radio Subasio | 204 |
| Radio | Radio 105 | 205 |
| Radio | RTL 102.5 | 206 |
| Radio | Radio Italia solomusicaitaliana | 207 |
| Radio | RDS | 208 |
| Radio | Radio Deejay | 209 |
| Radio | Radio Kiss Kiss | 210 |
| Radio | Virgin Radio | 211 |
| Radio | Radio 24 | 224 |

TGCOM24 (51), Disney+, Apple TV, DAZN, NOW and Paramount+ are also included in the factory catalogue. Numbers and favorites can differ in existing profiles. Factory defaults are not a guarantee of stream availability.

## Settings and catalogues

- Search IPTV-org for TV and Radio Browser for radio; preview results before importing. Search is delayed as you type and results are paginated.
- Use the plus button to add an entry manually. TV requires a name and at least one URL (direct stream or official web player); radio requires a name and audio stream URL. Numbers are optional; the number field has no suggested placeholder.
- The star toggles favorites. Drag handles reorder entries and groups. Group accordions expose membership and visibility controls; opening an accordion closes other open accordions. Save or cancel group edits to close it.
- The catalogue shows small numeric keycaps beneath station names. Play previews a station; the pencil edits it; the trash button removes custom entries. Protected controls explain their limitations. Factory TV channels are protected, factory radio entries can be edited, and factory service numbers can be edited. Factory entries can be removed from favorites without deleting them.
- Duplicate-number errors identify the station occupying the number; invalid-number errors identify the station being edited. Deletions and supported other actions offer a temporary Undo toast.
- Choose English, Italian, French or German in General. Initial language detection uses the system language.

### Logos

Logo search uses external sources including Wikidata/Wikimedia Commons, Radio Browser and known radio defaults. Manual search bypasses the cache and excludes the current logo URL. If an alternative is found, a toast offers Undo for seven seconds. Save the station to persist the replacement. Different URLs may still represent the same image; logos are not compared visually. If no alternative is found, the existing logo is retained.

### Playback modes

Direct is the default when a direct stream URL is available; otherwise Web is used. Explicit playback choices are saved. Older profiles did not store Web choices explicitly, so those entries now follow the new default.

| Mode | Behavior |
|---|---|
| Web | Opens the official broadcaster player |
| Direct | Plays the supplied stream, including HLS through hls.js |
| Auto | Tries direct playback and falls back to the official player after recovery fails |

Only applicable modes are available for each channel. Radio supports ordinary audio streams and HLS, with reconnection and audio visualization where supported. Auto does not diagnose audio/video synchronization issues. Direct TV playback retains a recent video frame during reconnection and displays a loading indicator after approximately one second of stalled playback. Recovery attempts remain bounded.

## Streaming services and DRM

Netflix, Prime Video, Disney+, Apple TV, DAZN, NOW, Paramount+ and YouTube open their official websites. Sign in using the website itself; EasyMedia does not collect account passwords. Browser sessions persist in the active profile. A valid subscription may be required. EasyMedia uses Castlabs Electron with Widevine support and does not bypass authentication, DRM or regional restrictions.

Netflix login and playback have been confirmed in the Linux development environment. Other services require individual testing. Rai 4 works via its official RaiPlay page; Rai Storia, Rai Yoyo and Rai Gulp returned playback errors in H7 testing. Tested alternative Mediapolis URLs returned access errors. Do not assume that every catalogue stream or logo works on every platform.

## Programme guide and recordings

The XMLTV guide supports a primary provider and additional feeds configured in `src/config/epg.json`, with independent caches and channel-level fallback. No additional online provider is enabled by default. Italiana currently lacks guide coverage in the tested configuration.

Radio recording is not available in 1.3. An abrupt shutdown may leave the current MP4 segment unreadable; improved recovery is planned for 1.4. Immediate, scheduled and recurring TV recordings use FFmpeg for eligible accessible streams. Playback availability alone does not imply recording availability. Native RaiPlay recording is experimental and not enabled in the stable release; local HLS recording tests do not establish live RAI recording compatibility. RAI has been contacted for clarification about personal recording authorization. EasyMedia does not circumvent DRM, authentication, geographic restrictions or other access controls. Rai Radio 2 video was missing from the tested H7 interface; Rai Storia, Rai Yoyo and Rai Gulp returned playback errors. These issues are deferred. Recording preserves the original audio independently of listening volume. The recording view includes disk usage, playback progress and diagnostics. A failed preliminary stream check is an advisory warning: the recording remains scheduled.

## Profiles, backup and reset

On Linux, development launches use `~/.config/easymedia-dev/` and installed builds use `~/.config/easymedia/`. Each has independent settings, catalogues, logo cache and browser sessions. Ordinary updates preserve saved preferences, although new factory entries may be merged into existing catalogues.

The Configuration section in Settings provides export, import and factory reset.

Export saves the committed preferences and custom catalogue entries in a versioned JSON file. It includes numbers, favorites, groups, playback modes, language, last station and logo URLs. It excludes browser cookies, authentication sessions, DRM data, caches and build information. Custom URLs may contain private tokens; keep exports private.

Import replaces the saved configuration rather than merging it. EasyMedia validates the file, asks for confirmation, backs up the current settings and catalogues in `import-backup-*`, and restarts. Failed writes are rolled back. Canceling leaves the active configuration unchanged. Browser sessions remain local to the original profile; exporting does not transfer logins between computers.

Restore default configuration (at the bottom of Settings) asks for confirmation, backs up the active profile JSON files into `reset-backup-*`, and restarts EasyMedia. It resets favorites, groups, custom entries, playback preferences, language and last station. Browser cookies and DRM data are retained. To restore a backup, close EasyMedia and copy its saved JSON files back into the active profile. The other profile is not affected.

The optional system tray is disabled by default. To enable it for a development launch, use `EASYTV_TRAY=1 npm start`. Closing windows may then leave the application running; OFF/F12 on Home explicitly quits.

## Development and support

See [BUILD.md](../BUILD.md) and [CHANGELOG.md](../CHANGELOG.md). Repository: https://github.com/marcolino/easymedia
