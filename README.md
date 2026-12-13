# الساحة (The Arena) — multiplayer 3D shooter

A realtime multiplayer 3D arena shooter that runs entirely as a static site on GitHub Pages. Players join one shared room from their own devices (mobile or desktop), pick a distinct 3D character, run, jump, shoot, and chat — all synced live.

Play: open the site, pick a character, pick your device type (جوال / كمبيوتر), and enter the arena.

## How sync works

No game server is needed. Clients broadcast their state (~12 Hz), shots, hits, deaths and chat messages through a realtime pub/sub channel:

- **Primary:** [Supabase Realtime](https://supabase.com/docs/guides/realtime) broadcast channels (free tier). Configure in `config.js` (`supabase.url` + `supabase.anonKey`).
- **Fallback:** a public MQTT-over-WebSocket broker (`broker.emqx.io`), zero signup. Used automatically when Supabase is not configured or unreachable.

Health is owner-authoritative (each client applies damage to itself when it receives a hit event). Remote players are interpolated between state updates; players silent for 4 s are dropped.

## Controls

- **Desktop:** WASD/arrows move, mouse aims (click the canvas for pointer lock), left-click fires, Space jumps, Shift sprints, T or Enter opens chat.
- **Mobile:** left joystick moves, drag right side of the screen to aim, نار button fires, قفز jumps, 💬 opens chat.

## Credits & licenses

- Character models: **KayKit — Adventurers Character Pack 1.0** by Kay Lousberg (www.kaylousberg.com), license **CC0** (see `assets/KayKit-LICENSE.txt`). Models vendored from https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0
- Engine: **three.js r160**, MIT license — https://github.com/mrdoob/three.js
- Transport libraries: supabase-js (MIT), MQTT.js (MIT).

## Run locally

Any static file server works:

```
npx serve .
# or
python3 -m http.server
```
