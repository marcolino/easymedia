# Development roadmap — after RC10

- RC11: cosmetic changes, remote navigation and native-player shortcuts, key tester, bilingual remote documentation; interactive validation pending.
- 1.2.2 stable: publish after recording and UI validation. LA7 one complete 75-minute recording verified by the user in RC10; retain the channel-specific HLS correction.
- Further remote polish: complete context-sensitive commands, test hardware and all supported operating systems.
- RAI recording: evaluate a permitted source separately. Existing diagnostics observed AES-128 and license metadata; do not treat successful viewing as recording authorization. Keep the published recording engine unchanged until a legitimate source is verified. Consider official catch-up viewing, authorized sources, or a separately scoped free-to-air DVB-T/T2 tuner backend. Never remove DRM or circumvent access restrictions.
- TO BE EVALUATED: a local recording editor with selection of programme start/end and optional manual commercial cuts. Keep the original file and export a new copy. No automatic ad removal commitment.
- Longer-term: evaluate resilient temporary recording containers and audio-only radio recording.
