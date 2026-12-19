# XY Emulator

[Launch the browser player](https://pengunoob.github.io/xy-emulator/) for Pokémon X and Y. This unofficial project uses Azahar Web. No games, save files, keys or firmware are included.

## Play in your browser

Open the link in a desktop browser with WebGL2 and service workers enabled. Chrome or Edge is recommended. The first visit fetches the pinned emulator engines from upstream on GitHub, checks their integrity, and reloads the page. The browser caches the application for offline play, subject to available storage and browser eviction.

1. Choose X or Y and select your own extracted, decrypted `.3ds` or `.cci` file, or drop it onto the library.
2. Where available, **Remember file access** lets the browser keep a local read handle. You may need to grant access again. **Forget files** removes those links without deleting games or saves.
3. Keep the file on your device. The player reads it locally in blocks and never sends it to the site.

**Moving from localhost?** Open the matching game on the old site first. Export a save from **Saves**, then import it on the hosted site. The browser keeps separate data for the two addresses. Keyboard settings also stay in their original browser storage. The hosted player hands the open game file across one import restart. If the browser releases it, reopen the same .3ds file. The import is already stored.

## Local launcher

Double-click **Play.cmd** and leave its window open while playing. Use Chrome or Edge at [127.0.0.1:8765](http://127.0.0.1:8765/). Choose a game and allow a few seconds for startup. To stop the server, close its window after saving.

Use **A** to confirm, **S** to go back, **M** for Start and the arrow keys for the Circle Pad. **T / F / G / H** act as the D-pad. Click the lower screen for touch input. **Alt + Enter** toggles fullscreen.

## Save files

Use the same browser, profile and address for local progress. Clearing site data or closing a private session can erase it. Download copies to keep outside the browser. The launcher never needs to upload them. Play each title in one tab at a time.

| File | Export | Restore |
| --- | --- | --- |
| In-game save | Use the game menu to save, wait for sync, then choose **Saves → Download .sav**. | Open the matching edition, choose **Import** and select the raw .sav or main file. Confirm the restart. |
| Emulator snapshot | Choose **Saves → Download current snapshot**, or download a previously saved slot. | Open the same game, select a slot, import a trusted .cst from this emulator build, then choose **Load**. |

**Seeing the language screen?** Earlier versions allowed a .sav download before the game had saved any progress. These files have the expected size but lack the [completed X/Y save footer](https://github.com/kwsch/PKHeX/blob/master/PKHeX.Core/Saves/Util/SaveUtil.cs). The player now rejects them. Check the original tab, saved slots, automatic snapshots and backup download. To transfer live progress without using the game's Save menu, download a current snapshot instead.

You can also drop a file onto the running game. In-game files contain 415,232 bytes of raw X or Y data. If another emulator expects a file named **main**, rename the downloaded .sav to **main** without an extension. A cartridge dump, ZIP file or save from a different game will not work. Extra data such as battle videos is outside the in-game backup. File checks catch some errors and mismatches but cannot guarantee a valid playthrough.

- **Quick saves** and **Saves** share the same slot selector per game. Wait for confirmation before leaving.
- **Auto** is separate. Choose a 1, 5, 10 or 15 minute interval in Play to enable periodic snapshots. Saving can briefly interrupt play.
- **Previous** holds the most recent overwritten manual snapshot. **Before load** keeps the position you left when loading another snapshot. Each recovery slot keeps one copy per game.
- **Download backup** offers the previous completed in-game file when available, preferring the copy from before the last import. Import that copy to restore it. Loading an earlier snapshot does not undo a raw save import.

## Controls and playback

Open **Controls** to change keys and standard controller buttons. Pick a binding and press a new key. Escape cancels, and assigning an occupied key swaps the two actions. The WASD preset also moves any face buttons or other actions that used those letters. Settings apply to both games in this browser.

| Default | Action |
| --- | --- |
| F2 / F4 | Save / load selected snapshot |
| U / period | Pause or resume / step while paused |
| Space | Hold for at least 2× speed |
| V | Toggle sound |
| F7 / F8 | Toggle speed and FPS display / download both screens as a PNG while playing |

Play offers 1× through 4× speed targets and optional pause when hidden. Actual speed depends on your computer. **Display** includes adaptive CPU timing, off by default for accuracy, and pixel smoothing. Save before changing renderers, which restarts the session.

## Browser checks

With Playwright available to Node and Chrome installed, run **node tests/quality.cjs** from this folder for the local launcher. For the static site, run **node build-pages.cjs** then **node tests/pages.cjs**. These tests require both local game files and use temporary Chrome profiles on ports 18765 and 18766. A completed X save at `.test/progress.sav` enables the raw save round-trip checks. Generated downloads and screenshots stay under **.test**.

## References

[EmulatorJS](https://emulatorjs.org/docs/features/) describes local state transfers and drag-and-drop. [RetroArch](https://docs.libretro.com/guides/input-and-controls/) documents remapping and hotkeys. The X/Y edition check follows the [trainer block layout](https://github.com/kwsch/PKHeX/blob/master/PKHeX.Core/Saves/Access/SaveBlockAccessor6XY.cs) and [game identifiers](https://github.com/kwsch/PKHeX/blob/master/PKHeX.Core/Game/Enums/GameVersion.cs) documented in PKHeX.

## Build and deploy

Install Node.js 22 or newer and Git. In a clone of this repository, fetch the upstream runtime and generate the website with the following commands.

```sh
git clone --filter=blob:none --sparse https://github.com/Shubin123/azahar_web.git vendor/azahar_web
git -C vendor/azahar_web sparse-checkout set web
git -C vendor/azahar_web checkout 935a6bc003ad8fa9487261ad20acb0203c816db4
node build-pages.cjs
```

Serve `dist/` at localhost or over HTTPS. GitHub Actions publishes only the static build on pushes to `main`. The application is scoped to the Pages project directory. The browser obtains the two WebAssembly engines directly from the pinned upstream revision on first use.

To use the optional Windows launcher, place both full-size cartridge files under `games/` according to the filenames in `server.cjs`. No game files are required to build or publish the website.

The server uses Node.js, binds only to IPv4 loopback and reads two extracted images from `games`. No separate game updates are included. Game files, saves and the emulator checkout are excluded from Git.

The runtime comes from [Azahar Web](https://github.com/Shubin123/azahar_web/tree/935a6bc003ad8fa9487261ad20acb0203c816db4) in `vendor/azahar_web/web`. The server adapts the interface in memory and serves blocks of game data locally. The supplied launch script uses the local Codex Node runtime or Node on PATH. You can also run `node server.cjs` from this folder.
