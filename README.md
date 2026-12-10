# StarryHook

A Stardew-Valley-style indie fishing game (browser, TypeScript + PixiJS) with **local two-player co-op** (P2P over WebRTC — no internet server, no accounts) and an **Android shell** (Capacitor).

English | [中文](README.zh-CN.md)

## Development

```bash
pnpm install
pnpm dev      # http://localhost:5173
pnpm test     # unit tests (vitest)
pnpm build    # type check + production build
```

- Tuning: gameplay parameters live in `src/config.ts`, hot-reloaded by Vite
- Reproducibility: `http://localhost:5173/?seed=123` replays a whole session's RNG
- Glossary: `GLOSSARY.md` · Architecture decisions: `docs/adr/` · Cross-ticket integration notes: `docs/notes/integration-seams.md`

## Two-Player Local Multiplayer (P2P)

Top-bar **Multiplayer** → one side **creates a room** (host), the other **joins** (guest). Direct WebRTC DataChannel connection on the same Wi-Fi — zero accounts, zero servers:

- **Pairing**: mutual QR scan (default) or copy-paste pairing code (fallback); explicit errors for timeout, version mismatch and room-full
- **Authority**: host-authoritative simulation (economy, collection, orders, world); the guest simulates their own movement locally. The guest is a **temporary character** — no save, level/rod mirror the host, and **unbanked catches vanish on leaving** (only the storage chest preserves them)
- **Ownership**: coins / bait / orders / storage chest / fish collection are shared; backpack and score are per-player. Selling, deliveries and chest opens run through the host-side intent executor with one-LAN-RTT inline feedback
- **Disconnect**: either side silent for 3s is considered gone; no auto-reconnect — the guest's rod unhooks naturally
- **Requirements**: both sides must be opened via `https` or `localhost` (browser secure-context rule); AP isolation / guest Wi-Fi networks block direct connections
- Scope: two-player v1 covers the endless-casual mode

## Android Shell (Capacitor)

The same web build (`webDir: dist`) wrapped in an Android shell, landscape-locked:

```bash
pnpm build && npx cap sync android
cd android && ./gradlew assembleDebug   # requires JDK 21 (Android Studio's bundled JBR)
# artifact: android/app/build/outputs/apk/debug/app-debug.apk
```

- Dev loop: `npx cap run android -l` (live reload)
- Camera & local-network permissions exist only for QR pairing; the DataChannel itself needs no media permissions
- One-shot scripts: `pnpm android:build / android:hot / android:install` (`scripts/android.sh`)

## iOS Shell (Capacitor)

Same build wrapped in an iOS shell (WKWebView), landscape-locked, native deps via SPM:

```bash
pnpm ios:build      # build → cap sync ios → xcodebuild (simulator .app)
# artifact: ios/App/build/Build/Products/Debug-iphonesimulator/App.app
pnpm ios:install    # install + launch on the booted simulator (auto-boots iPhone 17 Pro)
```

- Dev loop: `pnpm ios:hot` (live reload; the simulator shares the host network stack — no tunneling needed)
- Requires Xcode with an iOS simulator runtime (`scripts/ios.sh` pins iPhone 17 Pro by `--target-name`)
- Camera / local-network usage descriptions + scoped ATS local-networking exception serve QR pairing and live reload only
- Real-device builds need Apple signing (human step, see ticket #82); desktop shells: see [Tauri desktop](#desktop-shell-tauri)

## Desktop Shell (Tauri)

macOS-first desktop shell (Tauri v2; the WebView is WKWebView on macOS — same engine as the iOS shell):

```bash
pnpm desktop:build   # build → tauri build (.app / .dmg)
pnpm desktop:install # open the built .app
```

- Dev loop: `pnpm desktop:hot` (`tauri dev` + vite HMR; same-host webview, no tunneling)
- First Rust compile takes a while; Windows/Linux packaging is a later CI step (not machine-verified here)

### Downloading releases (desktop & mobile)

Tagged versions publish installers to [GitHub Releases](https://github.com/jzechen/StarryHook/releases): macOS `.dmg` (Apple Silicon), Windows `.exe` (NSIS setup) / `.msi`, Linux `.AppImage` / `.deb` / `.rpm`, Android debug `.apk`, iOS unsigned `.ipa`. Builds are **unsigned** — expect one system prompt on first launch: macOS Gatekeeper → right-click the app → Open (or System Settings → Privacy & Security → "Open Anyway"); Windows SmartScreen → "More info" → "Run anyway"; Android → allow "install unknown apps" for your file manager.

- **Android `.apk`** is a debug build: installable after allowing unknown sources, no Play Services needed.
- **iOS `.ipa` is unsigned**: it will NOT install by tapping. Sideloading only — re-sign with your own Apple ID via [AltStore](https://altstore.io/) or [Sideloadly](https://sideloadly.io/) (free accounts re-sign every 7 days). Proper signed distribution waits for an Apple Developer account.

## Assets & Font Attribution

The single registry for all third-party assets/fonts is **[`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md)**
(name / author / source link / license per item); license texts ship in `public/licenses/` (copied into dist at build time).
Policy: only redistributable licenses (CC0 / OFL / MIT etc.) are collected; non-redistributable assets stay out of the repo.

| Category | Content | Source | License |
| --- | --- | --- | --- |
| Font | Fusion Pixel 12px Proportional SC (npm self-hosted, all DOM text, sized in 12px multiples) | TakWolf, <https://github.com/TakWolf/fusion-pixel-font> | OFL-1.1 (`public/licenses/Fusion-Pixel-12px-OFL.txt`) |
| SFX | 10 event sounds + ambience: `public/sfx/` (bite hook / cast splash / catch / escape / level-up / new-entry / grand slam / countdown / footsteps / near-water) | Kenney "Interface Sounds", "Music Jingles", "RPG Audio"; OGA "Fisheefects" (You're Perfect Studio), "30 CC0 SFX loops" (rubberduck) | CC0 1.0 |
| BGM | 3 looping scene tracks (village / river / lakeside): `public/sfx/bgm-*.ogg` | OGA: Zane Little Music "Apple Cider", "Flowerbed Fields"; Tsorthan Grove "Harmony in the Mists" | CC0 1.0 |
| Scenery | flowing water / shoreline foam / grass / walking character / stall farmer: `public/sprites/` (16x16 baseline) | OGA: InThePixel / Zabin / Syrsly / Flixberry Entertainment; Kenney: Tiny Town / Tiny Dungeon / Tiny Farm (per-item links in NOTICES) | CC0 1.0 |
| UI | panel/button nine-patch (DOM theme, ticket #47): `public/ui/kenney-rpg/` | Kenney "UI Pack: RPG Expansion" | CC0 1.0 |
| Code deps | pairing QR codes: encoding `qrcode-generator` + decoding `jsqr` (ticket #76; size & selection rationale in NOTICES) | kazuhikoarase / cozmo (links in NOTICES) | MIT / Apache-2.0 |

- Derivation rules & asset pipelines: `public/sprites/README.md` (scenery), `public/sfx/README.md` (SFX vetting trail), `public/ui/kenney-rpg/README.md` (nine-patch slicing contract)
- Single entry for scene slicing: `src/render/textures.ts`; SFX mapping: `src/ui/sfxMapping.ts`
- Fisheefects is multi-licensed (CC-BY 4.0 / OGA-BY 3.0 / CC0); this project uses it under CC0 with no attribution obligation,
  yet credits it in NOTICES by convention; AI-generated sprites (fish etc.) carry no third-party copyright
