# Release checklist

- [ ] Review version in package.json and package-lock.json, changelog, README, user guide, remote guide and both website languages.
- [ ] Refresh screenshots in docs/assets/screenshots before tagging; verify links and images.
- [ ] Run npm run check with bundled FFmpeg and FFprobe; investigate failures and skips.
- [ ] Test upgrade, preferences, configuration transfer, playback, remote mappings, system volume, recording, cancellation, recovery and diagnostics.
- [ ] Review MIT and third-party notices, FFmpeg source, trusted source checksum, security updates, build configuration and dependency licenses.
- [ ] Verify native packages on clean target systems; distinguish successful packaging from runtime validation. Document untested platforms and unsigned macOS limitations.
- [ ] Commit and push all release changes; verify clean working tree and tag target.
- [ ] Push annotated version tag matching package.json; watch the corresponding Build release packages run. Avoid concurrent runs targeting the same release.
- [ ] Review draft release, all seven packages and SHA256SUMS.txt; verify downloaded checksums and release notes.
- [ ] Publish draft only after review; confirm download links and latest release.

See [build guide](../../BUILD.md) and [roadmap](../development/roadmap.md). Do not move published version tags; issue a new version for subsequent fixes.
