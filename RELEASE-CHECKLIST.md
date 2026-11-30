# EasyMedia 1.2.0 release candidate

The package version is 1.2.0; do not create the final tag until review is complete. The release workflow creates a draft, not a public release.

## Required checks

- Confirm ownership and approval of the MIT license and add the copyright notice and full license text before publication. The supplied snapshot declares MIT but has no root LICENSE file.
- Review third-party notices, including Castlabs Electron, Widevine distribution terms, fonts, logos, and FFmpeg dependencies. Do not assume the application's MIT declaration covers third-party assets.
- FFmpeg build log reports LGPL version 2.1 or later; configure disables GPL, nonfree and version3 components. Verify the actual binaries with `-version`, `-L`, `-buildconf` and `-protocols`; on Linux inspect `ldd` for both executables. Verify corresponding source and build instructions accompany every distributed binary, and review dependency licenses. This is not a completed legal compliance audit.
- Review the upstream FFmpeg version for security fixes and verify the source checksum against a trusted upstream value before distribution.
- Run `npm run check` with actual bundled media tools. Run hosted packaging manually before tagging; check logs for skipped tests and failures. Verify packages on clean target systems, including playback and recording. Windows/macOS remain unverified for this release; do not publish unverified installers as stable.
- Verify archive checksums, package contents, version, icons, and upgrade behavior. Review release notes and repository visibility before publishing the draft.

## Known limitations

Native RaiPlay recording is disabled in stable builds; authorization and live integration are pending. Rai Radio 2 video missing in H7 GUI test; Rai Storia, Rai Yoyo and Rai Gulp playback errors; Italiana missing EPG. Secondary EPG providers are configurable in source but none enabled by default. FLIRC hardware testing and DVB-T2/HDMI are deferred.

## Candidate validation

64 tests passed in the supplied workstation log. The candidate source also passed 64 tests with temporary system FFmpeg/FFprobe links, not the actual release binaries. No installer was built or uploaded in this environment.
