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

## H1 implementation

Capture uses fragmented MP4 (`empty_moov`, `default_base_moof`, `frag_keyframe`, two-second fragment target and packet flushing). This keeps the existing MP4 paths and codec mappings; completed fragments can survive abrupt process termination. The fragment target is not a guaranteed maximum loss window. MPEG-TS remains an alternative to evaluate if real stream compatibility requires it.

Each attempt records its path and container before launch. A single usable segment is remuxed without transcoding to a unique same-directory temporary MP4, checked for duration agreement and sample decodability, then atomically replaces the source. If remux, validation or replacement fails, the original fragmented MP4 remains and a finalization warning is recorded. Multiple segments retain the existing validated join path. Temporary output may require additional disk space roughly equal to the recording. The validation samples are not a full-file integrity guarantee.

H1 does not change startup reconciliation or claim power-loss durability. H2 must reconcile attempt paths and any interrupted finalization, handle surviving writers and expose recovered recordings. The H1 automated test kills FFmpeg during a local audio/video capture and verifies that completed fragments can be remuxed and decoded. Native platform and real broadcaster tests remain necessary.

### H1b: AAC compatibility and minimum usable duration

An explicit malformed AAC bitstream error triggers a retry of the same source with `aac_adtstoasc`. Subsequent attempts for that source retain the filter; other sources retain their original options. Segments shorter than one second are retained for inspection but excluded from joining and playback. Manual stop does not conceal acquisition or validation failures. The NOVE legacy MP4 missing its initialization metadata is a separate recovery investigation; automatic recovery remains H2.

### H1c: delayed initialization and conservative playback validation

Use `delay_moov` instead of `empty_moov` for fragmented acquisition, allowing codec configuration to be collected before the initialization atom is written. Keep the H1b targeted AAC retry. This is a candidate fix for the Mediaset AAC decoding failure, not a confirmed broadcaster-specific solution. A local H264/AAC transport-stream fixture compares delayed MP4 and MPEG-TS capture/remux, decoding audio and video separately. Both paths pass locally; MPEG-TS is not enabled in production yet. Delayed initialization may leave no recoverable media if interrupted before the first fragment is written.

If combined media validation fails, a successful video-only fallback is recorded as `videoRecoverable`, not as normal playable media. Existing entries with fallback diagnostics are also excluded from normal playback. Original files remain available for manual recovery. Sample validation is not exhaustive. Real Mediaset, LA7 and NOVE regression tests remain required before H2.
