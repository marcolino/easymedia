# EasyMedia development roadmap

- 1.2.2 stable: released. LA7 recording compatibility validated.
- 1.2.3 experimental: RAI protection diagnostics completed; recording suspended pending an authorized eligible Internet source. No terrestrial tuner support.
- 1.3-H1/H2/H3: remote profiles, IR setup wizard, custom mappings and profile management.
- 1.3-H3b: Direct TV audio handling and UI fixes.
- 1.3-H3c: settings typography, recording section spacing, toolbar indicators and volume OSD.
- 1.3-H4: complete context-sensitive actions across players; individual profile import/export.
- 1.3-H5: optional session master volume for Linux, Windows and macOS; additional model-specific presets pending verified documentation.
- 1.3-H5b: default master-volume opt-in setting enabled unless explicitly disabled; Linux PipeWire fallback and STRONG documentation corrections. Additional model-specific presets remain pending.
- 1.3-H5c: frontend-scoped master volume (superseded).
- 1.3-H5d: automatic direct system volume, one-time internal fallback; no startup/shutdown audio writes. Additional verified presets still pending.
- 1.3-H5e: recording feedback, disk occupancy, nonlinear volume and OSD, remote wizard and diagnostics ergonomics.
- 1.3-H5f: compact full-catalogue remote configuration, disk legend, diagnostics accordion, recording layout, transient recording errors and milder volume curve. Additional public presets dropped; Keyboard, STRONG and custom profiles retained.
- 1.3-RC1: H5f validation passed on Linux; final remote grid refinements, recording legend and failure messages, prerelease version metadata. Remaining RCs: bug fixes and platform validation only.
- 1.3-RC2: LA7 recording preflight and guide status fixes; final real-stream validation before release.
- 1.3.0: RC2 Linux validation passed; final stream warning and circular toast indicators. Source ready for final checks and release packaging on Linux, Windows and macOS; Windows/macOS runtime validation remains pending.
- 1.4-H0: documentation and architecture planning only.
- 1.4-H1: crash-resistant temporary TV recording container and lossless finalization.
- 1.4-H2: restart recovery, durable metadata and interruption tests.
- 1.4-H3: audio-only radio recording engine.
- 1.4-H4: radio recording UI, scheduling and playback integration.
- 1.4-RC1: regression and native-platform validation; stable release after review.
- TO BE EVALUATED: official catch-up/replay links from past EPG programmes; no downloading implied.
- TO BE EVALUATED: frame-accurate local recording editor, manual interval removal (including advertisements), preview and export to a new file. No automatic advertisement detection. Preserve originals.
- SUSPENDED: RAI recording pending an authorized eligible source.
- Excluded: production minification, additional public remote presets and terrestrial television hardware support.

See [recording architecture](recording-architecture.md).
