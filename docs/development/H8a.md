# H8a — Multiple XMLTV providers

The existing primary URL and channel map remain unchanged. Additional providers are configured in `src/config/epg.json` in priority order, for example:

```json
"providers": [
  { "id": "secondary", "url": "https://example.org/guide.xml.gz", "channelMap": { "rai1": "Rai1.it" } }
]
```

Replace the illustrative URL with an authorized, working XMLTV feed. Restart after editing. No secondary live provider is enabled by default because none has been verified. Provider IDs must be unique and contain only ASCII letters, digits, underscores or hyphens. The primary ID is reserved. Each provider has an independent cache; the existing primary cache is retained. The first provider with nonexpired programmes for a station wins; schedules are not merged, preventing overlapping programme duplicates. If all schedules are expired, historical data remains available. Provider status is exposed through the existing status API; counts are totals across feeds, not unique channels. No GUI changes or new dependencies. This does not fill gaps within a selected provider's schedule or guarantee stable programme identity across provider switches. Live feed verification and GUI configuration are outstanding.

H7 known issues deferred: missing Rai Radio 2 video, playback errors for Rai Storia, Rai Yoyo and Rai Gulp, missing Italiana EPG. RAI recording authorization remains pending.

Run `npm run check` and `node --test tests/epg-providers.test.js`.
