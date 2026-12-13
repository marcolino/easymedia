# Remote control setup — EasyMedia 1.3.0

EasyMedia uses ordinary keyboard events. A programmable USB IR receiver such as FLIRC v2 can translate remote-control buttons into those events. No EasyMedia driver, direct input-device access, or global key capture is required. The STRONG remote used during development is only an example.

1. Open the manufacturer’s FLIRC configuration application and choose **Controllers → Full Keyboard**.
2. Select the corresponding keyboard key, then press the desired remote button. Configure only the keys you need; verify actual physical button labels.
3. Save a backup with `flirc_util saveconfig ~/EasyMedia-STRONG` (the tested utility appends `.fcfg`). FLIRC stores mappings inside the receiver. The backup may be renamed, hidden or moved; it is not read by EasyMedia. Restore only a configuration for your exact remote model, after backing up your own settings.
4. Open EasyMedia **Settings → Remote control → Test remote** and press each button. The tester displays keyboard key/code and repeat events without running actions. Press Tab or click elsewhere to end the test.
5. Test the keys outside the tester. Third-party interactive web pages retain normal keyboard input; F12 returns from them to Home. Use Ctrl+Shift+I for developer tools in native TV playback, not F12. Existing older EasyMedia releases use different F-key mappings.

## Key mapping

| Remote button | Keyboard | Action in STRONG profile |
|---|---|---|
| ↑ ↓ ← → | Arrow keys | Navigate in the four main views; left/right adjust volume, up/down change live channel. Use J/K for recorded-video seeking. |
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
| Red / Green / Yellow / Blue | F1 / F2 / F3 / F4 | Home / Settings / Recordings / TV Guide (main or ordinary streaming). |
| SLEEP | F10 | Reserved; no sleep timer yet. |
| 0–9 | 0–9 | Numeric station selection in Home and ordinary streaming. |
| TEXT | Unassigned | No mapping required. |


Native playback shortcuts are not guaranteed inside broadcaster web players. Reserved buttons have no advertised action. The receiver has been tested on Linux; Windows and macOS still need real remote testing.

Italian and English setup page: [Remote controls](index.html).

## Automatic volume / Volume automatico (H5d)

V+/V− and MUTE control the current default system audio output in native TV, radio and recording playback. The OSD shows the actual level. Starting or closing EasyMedia never changes system volume. Native media gain stays at unity; if the system interface fails, EasyMedia warns once per background-service run and uses internal gain and mute instead. Linux prefers `pactl`, with `wpctl` as a fallback when the PulseAudio interface cannot be read. Windows uses PowerShell/Core Audio and macOS uses AppleScript on supported audio devices. Other applications share the system volume. Recording preserves the original broadcaster audio independently of playback. Third-party web players remain outside native shortcut guarantees.

V+/V− e MUTE controllano l’uscita audio predefinita di sistema nei player nativi TV, radio e registrazioni. L’OSD mostra il livello effettivo. L’apertura e la chiusura di EasyMedia non cambiano il volume. Il guadagno interno rimane unitario; se il controllo di sistema non è disponibile, EasyMedia avvisa una sola volta per esecuzione del servizio e usa il volume interno. Linux preferisce `pactl`, con `wpctl` come alternativa quando l’interfaccia PulseAudio non è leggibile. Windows usa PowerShell/Core Audio e macOS AppleScript sui dispositivi compatibili. Il volume di sistema è condiviso dalle altre applicazioni. La registrazione conserva l’audio originale indipendentemente dall’ascolto. Le scorciatoie dei player web esterni non sono garantite.

## Receiver presets and EasyMedia profiles

FLIRC's Controllers menu describes target keyboard/HID layouts (e.g. Full Keyboard or a media-center layout), not a universal mapping for the physical remote. EasyMedia profiles describe the keyboard events actually emitted by the receiver and the application actions. A manufacturer manual can establish physical labels, but cannot establish a FLIRC mapping programmed by the user. For now the Keyboard and STRONG presets are supplied; use Configure to learn any other remote, then export its JSON profile. No additional model-specific presets are planned.

Il menu Controllers di FLIRC definisce il layout tastiera/HID da emulare, non una mappa universale del telecomando fisico. I profili EasyMedia associano gli eventi effettivamente ricevuti alle azioni. Per gli altri telecomandi usa Configura ed esporta il profilo JSON; non sono previsti altri preset specifici.

Volume steps / Passi volume: 0, 2, 5, 9, 13, 17, 22, 27, 32, 37, 42, 47, 52, 58, 64, 70, 76, 82, 88, 94, 100%. The OSD bar shows the actual level, not the step index.

## Full-catalogue configuration / Configurazione completa (1.3.0)

Configure opens a compact grid of all actions. Select a card, edit its physical button name if needed, then focus the capture instruction (or press Enter in the name field) and press the remote button. Gold marks the current action, green marks an existing or captured assignment. Built-in profiles start fully assigned; configuring one creates a custom copy. New profiles start unassigned. Keyboard events from a physical keyboard and a keyboard-emulating receiver cannot be distinguished by this interface. The wizard advances after one second; select any card to revisit it. Skip clears that action; Finish lets you save a partial profile. The same arrows can be assigned to navigation and playback actions, but two conflicting actions cannot share a key. The full keyboard mapping remains visible in Settings after saving. Additional manufacturer presets are not planned.

Configura apre una griglia compatta di tutte le azioni. Seleziona una scheda, modifica il nome del tasto fisico se necessario, poi seleziona l’istruzione di acquisizione (oppure premi Invio nel campo del nome) e premi il tasto del telecomando. L’oro indica l’azione corrente, il verde un’associazione già presente o acquisita. I profili standard partono già associati e Configura ne crea una copia personalizzata. I nuovi profili partono senza associazioni. Gli eventi di una tastiera fisica e di un ricevitore che emula una tastiera non sono distinguibili in questa interfaccia. La procedura avanza dopo un secondo. Seleziona una scheda per tornarvi; Salta cancella l’associazione corrente e Concludi consente il salvataggio parziale. Le frecce possono essere associate sia alla navigazione sia alla riproduzione, ma due azioni in conflitto non possono condividere un tasto. La tabella completa rimane nelle Impostazioni dopo il salvataggio. Non sono previsti altri profili dei produttori.
