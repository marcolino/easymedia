# Recording architecture — 1.4 design (H0)

## Baseline

`src/recording.js` owns recording state in recordings.json, saved through a temporary file and rename. FFmpeg writes MP4 directly. The close handler probes duration, retains usable and unusable segments, retries eligible failures, and finalizes or joins compatible segments. Startup currently marks interrupted recordings failed or selects a previously completed segment. It does not recover the current unfinished MP4 reliably. Existing stopAndWait, discardRecording, stream authorization checks, LA7 input options and diagnostics must be preserved.

## H1: container experiment and finalization

Compare MPEG-TS and fragmented MP4 using the actual bundled FFmpeg and representative eligible streams. Test codec compatibility, timestamps, abrupt termination, recoverable duration and lossless remux to ordinary MP4. Prefer MPEG-TS for compatible TV codecs if tests support it; do not assume every stream fits that container. Keep a unique temporary path per attempt, persisted before launch. Finalize to a separate file, validate duration and decodability, then publish without overwriting existing files. Never delete the only usable copy. Account for temporary double disk usage and failed remux. Preserve original audio and existing retry policies.

## H2: restart recovery

Persist attempt identity, paths and finalization phase; reconcile on startup without treating duration alone as integrity. Handle crashes before launch, during capture, during remux and after publication before cleanup. Detect still-running writers before touching their files; avoid PID reuse assumptions. Recover readable data as partial/interrupted, not completed unless completion is established. Keep legacy entries readable. Make recovery idempotent and avoid deleting unrelated files. Evaluate fsync and directory durability per platform; power loss can still lose buffered data. Preserve sources on low disk space or validation failure.

## H3/H4: radio

Extend recording entries with a backward-compatible media type (legacy entries default to TV). Resolve eligible direct audio streams; support MP3 and AAC/HLS fixtures first. Select audio-only mappings and compatible containers based on codec, without unnecessary transcoding. Adapt validation, duration, retry and recovery logic to audio rather than requiring video frames. Integrate immediate/scheduled recording, stop, playback, disk accounting and diagnostics. Do not promise radio EPG coverage where none exists; evaluate time-based scheduling. Preserve TV behavior and independent playback volume.

## Acceptance tests

Use local deterministic fixtures and real eligible streams. Kill FFmpeg and the application during capture and finalization; restart repeatedly; test disk-full, incompatible segments, missing files, legacy MP4, cancellation, shutdown and concurrent recordings. Verify recovered duration and playback, no silent data loss, no duplicate output, and no false completed state. Test actual bundled tools and native runtime on Linux, Windows and macOS. No DRM bypass. H0 implements no runtime changes.
