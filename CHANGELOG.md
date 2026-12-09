## 1.2.2-RC11 (preview)

- Preserve guide programme selection and restore recording actions on navigation; dim unavailable live actions.
- Consistent rightmost close/power control; grouped recordings and inline recording folder action.
- Initial keyboard/remote navigation and native playback controls; settings key tester; bilingual remote configuration page.
- Existing LA7 compatibility, recording engine and power management unchanged.
- RAI recording remains disabled in this release; evaluate authorized alternatives separately.

# Changelog

## 1.2.2 (RC10)

- Move recording durations and capture progress into status column; retain viewing progress.
- Add Watch now and live-only immediate recording in guide; refresh recording state across views.
- Add direct playback recording controls and startup preference.
- Inhibit automatic sleep while recording or playing.
- Document planned remote mapping.

## 1.2.2 (RC9)

- Scope LA7 HLS compatibility to the exact factory stream and HTTPS protocols.
- Add immediate recording, automatic stop preference and elapsed duration.
- Fix shutdown argument handling and add interruption coverage.


## 1.2.2 (RC8)

- Record sanitized rejected HLS hostname and extension, without changing security restrictions.
- Retain integrity sample diagnostics and summarize repeated recovery errors.
- Use bounded completion tolerance and recognize scheduled graceful stops.
- Remove redundant segments after verified joining; preserve failed joins.
- Shorten Italian recording labels and display localized duration as H:MM:SS.

## 1.2.2 (RC7)

- Recover from prolonged stalls and premature termination with bounded-frequency retries until the scheduled end. Preserve original segments and attempt validated stream-copy joining.
- Allow partially damaged media when a fallback video decode succeeds.
- Restore two-line recording descriptions, compact action icons, and improve recording dialogs and Settings typography.

## 1.2.2 (RC6)

- Monitor FFmpeg media progress and persist stall and duration diagnostics without restarting active streams.
- Use fixed 5/10 minute margins for new recordings, compact recording rows and clickable status details.
- Refine settings typography and navigation focus; localize new recording labels.

## 1.2.2 (RC5)

- Add persistent recording diagnostics, bounded startup retries, configurable margins and graceful interruption on exit.
- Track actual played intervals, show viewing percentages and support batch deletion with undo.
- Sort recordings chronologically, centre the guide on opening and refine toolbar and settings controls.

## 1.2.2 (RC4)

- Move labelled programme guide actions to a separate right-aligned row; keep date, time and network status in the same order across views.
- Use a tightly cropped dedicated tray icon instead of the padded application icon.

## 1.2.2 (RC3)

- Keep the logo visible, give navigation buttons subtle backgrounds, separate status controls, and show shared network status in guide and recordings.
- Move guide clock after its actions, distinguish the programme date icon, and compact general settings selectors.

## 1.2.2 (RC2)

- Enlarge navigation controls, retain abbreviated labels in smaller windows, highlight the active view in gold/amber and frame date and time separately.
- Place navigation before status/action controls and use an outlined video icon for recordings.

## 1.2.2 (RC1)

- Record standard MP4 with automatic AAC framing and faststart; retain stream copying.
- Validate short decoded audio/video samples before marking new recordings complete; check unexpected FFmpeg exits.
- Refresh recording state after stream checks and preserve recording ownership when navigating.
- Add compact shared navigation for Home, TV Guide, Recordings and Settings; highlight the current view without dimming it.
- Display a compact localized date before the clock when space permits, replacing the date tooltip.

## 1.2.1

- Place recording counts before category names in the native tray menu.

- Add tray menu icons and separate scheduled, ongoing, completed and failed recording counts.

- Map Italia 1 to the Open-EPG Italia Uno.it identifier.

- Group equivalent TV Guide channels without deleting catalogue entries; recognize Italian XMLTV identifier-style display names.

- Follow bounded HTTPS EPG redirects, preserve provider errors and throttle failed refresh retries.

- Prefer Open-EPG Italy 8, with daily download throttling and EPGShare01 fallback; show the source in guide tooltips.

- Use consistent Wi-Fi symbols for network status and manual verification results.

- Show the localized current date when hovering over the clock.

- Manual Internet checks use Chromium networking; offline TV playback reports disconnection before loading a stream.
- Recording scheduling shows a busy indicator; deletion toasts support immediate deletion and undo.
- Development startup uses Electron’s automatic display backend selection.

- Overlay recording deletion notifications without shifting the list.
- Add event-driven network indicator, on-demand Internet verification and offline playback feedback (no background connectivity probes).
- Filter small pointer movements while fullscreen controls are hidden.

## 1.2.0

- Added XMLTV guide, scheduled viewing and recording management for eligible streams, including recurring recordings.
- Added bundled FFmpeg/FFprobe build infrastructure and recording lifecycle safeguards.
- Expanded the regular RaiPlay catalogue and added experimental native metadata discovery.
- Added configurable EPG provider fallback and independent caches.
- Known limitations: native RaiPlay recording is not enabled; authorization and live integration remain pending. Rai Radio 2 video was missing in GUI testing; Rai Storia, Rai Yoyo and Rai Gulp returned errors; Italiana lacked EPG.
- Physical IR support, manual recording enhancements and DVB-T2 are deferred.
- Release packages require platform-specific verification.

## 1.1.0

### Added

- Multi-platform GitHub Actions builds for Linux x64, Windows x64, macOS arm64 and macOS x64, with draft release creation and SHA-256 checksums on version tags.
- Configuration export and import with versioned JSON, validation, confirmation, backup and rollback. Browser authentication and DRM data remain local.
- Automated regression tests integrated into `npm run check`.
- Direct TV buffering feedback: retained recent video frame and loading indicator during stalls and reconnection.

### Fixed

- Personal streaming-service numbers are applied before catalogue validation, independent of JSON order.
- Factory-assigned service numbers can be cleared persistently.
- Configuration imports accept valid predefined service number overrides.

### Current capabilities

- Configurable TV, radio and official streaming-service catalogues, favorites, groups and numeric shortcuts.
- Direct playback by default where available, Web and Auto modes, MP3/AAC/HLS radio, alternative logo search and Undo.
- English, Italian, French and German interfaces, Open Sans typography, separate development and production profiles, and factory reset with backup.

### Known limitations

- macOS packages are experimental, without Developer ID signing or notarization; runtime and DRM playback on physical Macs are unverified.
- Netflix playback is confirmed on Linux; other platforms and services need individual testing.
- Rai Storia may require a manual Play click in its official player.
- Stream availability depends on external providers. Physical IR remote testing is deferred.

### Planned

- 1.2: programme guide, scheduled viewing, stream diagnostics and alternative stream URLs.
- 1.3: remote-control navigation and mappings, sleep timer and radio improvements.
- 2.0: independent streaming-service catalogue and multiple profiles.
