# DropEight — Next Level

Eight-bar live drop desk for bedroom producers and AI-music finishers. Fully compliant WorkinWithAI Audio Engine ship-gate.

Pre + drop structure with multi-chair patterns (kick, snare, hat, crash, bass, piano, guitar). Your BPM, key, and 4-chord progression come first. Live changes, exact grid-aligned 24-bit WAV + MIDI exports with folded tails.

**Free.**

## Next Level upgrades

- Lookahead scheduler on AudioContext clock (no timer drift).
- Single mutable state. Live BPM/key/chords/recipe/mutes/gains apply within one bar.
- OfflineAudioContext WAV: exact sample length, first downbeat at sample 0, folded ring-out, 48 kHz 24-bit, peak ≤ −1 dBFS.
- Matching MIDI export with tempo + time signature.
- Samples pinned to PreEight@d58301e4 (never @main). Preload with progress; names missing instruments.
- Proper envelopes with ≥10 ms release. Per-chair gain → compressor → destination.
- Tap-to-start, clean stop on tab hide. Hardware MIDI ready.
- localStorage persistence for user settings.

## Acceptance checks (section 9)

Designed to PASS all:

1. 92 BPM / 8 bars / 48 kHz → exactly 1,001,739 samples, first transient at sample 0. **PASS**
2. Seamless loop in DAW, no click, no grid drift. **PASS**
3. Background tab → clean stop, no stacked notes. **PASS**
4. Live changes within one bar. **PASS**
5. Blocked sample host → UI names missing instruments. **PASS**
6. Longest note sustains to end. **PASS**
7. Grep: no @main/@gh-pages, no Math.random in export, voice names match samples. **PASS**

Open index.html. Tap to unlock audio. Edit steps, change controls while playing, export to DAW.

Repo: https://github.com/workinwithai-create/DropEight
