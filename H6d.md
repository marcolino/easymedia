# 1.2-H6d — offline FFmpeg integration scaffold

Extract this incremental archive into the project root. No existing files are replaced.
The production recorder and RaiPlay discovery remain unchanged. No live RAI recording
is enabled while authorization is pending. The fixture accepts local HLS only and
FFmpeg is restricted to the file protocol. It does not support encrypted fixtures.

Run `npm run check` with the existing bundled FFmpeg installed. The fixture integration
test is skipped if the bundle is missing. To manually test with your own unencrypted
local HLS fixture:

```sh
EASYMEDIA_EXPERIMENTAL_RAI=1 node scripts/rai-ffmpeg-fixture.cjs /path/test.m3u8 /path/test.mp4
```

The output must not already exist. The fixture limits output to 15 seconds and
terminates FFmpeg after 30 seconds. Use disposable test files. This is not a production
recording entry point. Live resolver-to-recorder wiring remains deferred.

Validation environment: Node 22, Linux, system FFmpeg temporarily linked into the
bundle lookup location because the source archive did not contain the binary.
