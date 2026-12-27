# MINE Golf

A realistic golf game for the browser, built around a finger-drawn swing. The full design is in [SPEC.md](SPEC.md).

This is the swing prototype: a flat driving range and one sloped putting green. There are no courses or multiplayer yet.

## Run it

You need Node.js 22.12 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:5173 on the same computer.

## Play on your phone over Wi-Fi

1. Put the phone and the computer on the same Wi-Fi network. Guest networks often block devices from reaching each other.
2. Run `npm run dev`. It prints a `Network:` address such as `http://192.168.1.20:5173/`.
3. Type that address into the phone's browser, including `http://` and `:5173`.

If several `Network:` addresses are listed, use the one for your Wi-Fi, usually starting with `192.168.` or `10.`. To look it up yourself:

- macOS: `ipconfig getifaddr en0`
- Windows: `ipconfig`, then "IPv4 Address" under your Wi-Fi adapter
- Linux: `hostname -I`

If the page does not load, the computer's firewall is probably blocking it. Allow Node.js on private networks (Windows and macOS ask the first time), or on Linux with ufw run `sudo ufw allow 5173/tcp`.

## How to play

1. Tap **Practice** in the swing pad to unlock the club. While it is locked, swings are practice only.
2. Use the four buttons to line up the clubface, which never stops moving. The two arrows in the 3D view turn your aim.
3. Put a finger on the golfer's hands and drag them clockwise around the yellow ring. The further back, the more power.
4. Reverse and swing back through the ball. Hands on the ring strike it cleanly: outside the ring is fat, inside is thin, and far enough inside misses.

The menu at the top right switches between the range and the green, and between right- and left-handed. On a computer, drag with the mouse, use Q and E to rotate the face, A and D to move it, and the left and right arrow keys to aim.

## Tuning

Add `?debug=1` to the address for sliders. **Copy JSON** copies the values in the same shape as `shared/config.ts`, where every tunable number lives.

## Checks

```bash
npm run typecheck
npm test
npm run build
```

`npm run preview` serves the production build, also on port 5173.

## Layout

| Folder | Contents |
|---|---|
| `shared/` | Config, shot rules, ball physics and terrain, used by client and server |
| `client/src/input`, `game`, `ui` | Swing tracking, game state and HTML controls |
| `client/src/render/` | Visuals only. Everything it draws comes through `api.ts` |
| `client/src/debug/` | The tuning panel |
| `server/` | Empty for now |
