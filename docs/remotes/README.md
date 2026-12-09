# Remote control setup — EasyMedia 1.2.2-RC11 (preview)

EasyMedia uses ordinary keyboard events. A programmable USB IR receiver such as FLIRC v2 can translate remote-control buttons into those events. No EasyMedia driver, direct input-device access, or global key capture is required. The STRONG remote used during development is only an example.

1. Open the manufacturer’s FLIRC configuration application and choose **Controllers → Full Keyboard**.
2. Select the corresponding keyboard key, then press the desired remote button. Configure only the keys you need; verify actual physical button labels.
3. Save a backup with `flirc_util saveconfig ~/EasyMedia-STRONG` (the tested utility appends `.fcfg`). FLIRC stores mappings inside the receiver. The backup may be renamed, hidden or moved; it is not read by EasyMedia. Restore only a configuration for your exact remote model, after backing up your own settings.
4. Open EasyMedia **Settings → Remote control → Test remote** and press each button. The tester displays keyboard key/code and repeat events without running actions. Press Tab or click elsewhere to end the test.
5. Test the keys outside the tester. Third-party interactive web pages retain normal keyboard input; F12 returns from them to Home. Use Ctrl+Shift+I for developer tools in native TV playback, not F12. Existing older EasyMedia releases use different F-key mappings.

## Key mapping

| Remote button | Keyboard | Action in RC11 preview |
|---|---|---|
| ↑ ↓ ← → | Arrow keys | Navigate in the four main views; adjust volume in native live TV/radio (up/right = louder). Recorded player: up/down volume, left/right seek. |
| OK | Enter | Activate focused item; confirm number. In the guide, move from a programme to its action buttons. |
| EXIT | Escape | Return to Home from secondary views or ordinary streaming; cancel numeric entry first. |
| POWER | F12 | Close secondary view; on Home, safely exit (recording protection). |
| PG+ / PG− | PageUp / PageDown | Next/previous station; on a guide programme, change day. |
| INFO | I | Programme information in native live TV. |
| EPG | G | Open guide from Home or ordinary streaming. |
| MENU | H | Home or focus Home channels; return from guide. |
| FAV | F | Toggle guide favorites filter. |
| RECALL | L | Recall previous station from Home or ordinary streaming. |
| TV/R | B | Reserved; not implemented. |
| GOTO | T | Current time in the guide. |
| AUDIO | A | Reserved; not implemented. |
| SUB | U | Reserved; not implemented. |
| MUTE | M | Mute/unmute in native TV, radio and recording player. |
| Rewind / Fast forward | J / K | Seek −10/+10 seconds in recorded video. Not live timeshift. |
| Previous / Next | Home / End | Home also jumps to current time on guide programmes; dedicated media selection not implemented. |
| Play / Pause | P / Space | Play / toggle pause in native players; Space on a button activates it. |
| STOP | S | Stop active recording of the current native TV channel. |
| REC | R | Start recording current native TV channel when supported. |
| Red / Green / Yellow / Blue | F1 / F2 / F3 / F4 | Home / TV Guide / Recordings / Settings (main or ordinary streaming). |
| SLEEP | F10 | Reserved; no sleep timer yet. |
| 0–9 | 0–9 | Numeric station selection in Home and ordinary streaming. |
| TEXT | Unassigned | No mapping required. |


Native playback shortcuts are not guaranteed inside broadcaster web players. Reserved buttons have no advertised action. The receiver has been tested on Linux; this preview still needs real remote testing on each platform.

Italian and English setup page: [Remote controls](index.html).
