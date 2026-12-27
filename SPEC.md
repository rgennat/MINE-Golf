# Golf Game: Build Spec

This file is the source of truth. Every prompt in this project refers to it. If code and spec disagree, follow the spec or ask.

Layout reference: `docs/swing-mockup.png`. Use it for layout and function only. It contains borrowed artwork, so create original art, and ignore the gamepad button icons (L, LT, RT, Y).

## 1. The game

A realistic 3D golf game in the browser, played with friends. The swing is the heart of it: a finger-drawn arc with a constantly moving clubface, where contact quality decides the shot.

| Mode | Course | Players |
|---|---|---|
| Practice | One Redan par 3, unlimited replays | Solo, no server needed |
| 18 Holes | Full par 72 course | Private lobby, 1 to 8 |
| Rumble | The Practice hole, repeated | Private lobby, 2 to 8, 3 lives each |

Platform priority: phone portrait first, then desktop and phone landscape. Nicknames only, no accounts.

## 2. Tech stack

- TypeScript throughout, npm workspaces: `client/`, `server/`, `shared/`
- Client: Vite + Three.js (WebGLRenderer). HUD in HTML/CSS, clubface and swing pads on 2D canvas
- Server: Node + Socket.IO. One service serves both the built client and the sockets
- `shared/`: ball physics, terrain sampling, course data, rules, message types
- Custom ball physics. No physics engine
- All tunable numbers live in `shared/config.ts`

**Hard boundary:** `client/src/render/` (visuals) only reads game state. It never contains physics, rules, input or networking. Gameplay talks to it through one typed interface in `client/src/render/api.ts`, so visuals can be replaced without touching gameplay.

## 3. Swing screen (phone portrait, top to bottom)

1. **Hole map strip.** Overhead view of the hole with every ball (coloured per player) and the flag. Tap to expand.
2. **Middle left: clubface panel.** Top-down clubface and ball, projected ball path, live face ANGLE and SPIN.
3. **Under that: four buttons in a 2x2 grid.** Rotate clockwise, rotate counterclockwise, move left, move right. Minimum 48 px each.
4. **Middle right: 3D view.** Golfer behind the ball, dotted aim line, and two arrows to turn the aim.
5. **Swing pad (largest area).** Golfer silhouette with club, guide ring, ball at 6 o'clock, power bar on top. Readouts: LAUNCH ANGLE, PATH, BACKSPIN. Lock button bottom left, stance button on the right.
6. **CLUBS button.** Opens the bag. Suggest a club by distance, but let the player choose.

Also show distance to pin, wind, lie, stroke count and whose turn it is without covering these areas.

- **Lock:** while locked, swings are practice swings and never hit the ball. Tap to unlock. Relocks after each shot.
- **Stance:** ball back, middle or forward, which changes launch and low point.
- **Landscape:** 3D view in the centre, clubface and buttons on the left, swing pad on the right.
- **Desktop:** mouse drag for the swing; Q/E rotate, A/D move, left/right arrows aim.
- Offer a left-handed option that mirrors the swing and shot shapes.

Phone requirements: true multitouch (one thumb swings while the other uses the buttons), `touch-action: none` on controls, no scrolling, zooming or text selection, safe-area insets respected, and the swing pad inset from screen edges so it does not trigger the browser back gesture.

## 4. Swing mechanics

### Motion
1. Touch near the clubhead and drag clockwise around the golfer from 6 o'clock. This is the backswing.
2. **Backswing length caps maximum power.** A hollow marker on the power bar shows the cap as it grows. About 240 degrees is 100%.
3. Reverse direction and swing back through the ball. A solid marker shows live power.
4. **Final power = cap x speed factor.** The speed factor compares downswing speed near impact with the selected club's target speed, up to 1.0. Going more than 15% over target adds no distance but widens the contact error.
5. Lifting the finger during the backswing, or early in the downswing, cancels with no penalty.

Use pointer events with coalesced samples and timestamps. Results must not depend on frame rate or screen size. If a fast finger skips past the ball between samples, interpolate the impact.

### Clubface movement
The face never stops moving. Combine two motions, applied to both side-to-side position and rotation:

- **Drift:** a slow wander the player corrects with the buttons before swinging.
- **Wobble:** a faster, smaller sway on top.

| Phase | Drift speed | Wobble size |
|---|---|---|
| Address | 100% | 100% |
| Backswing | 20% | 60% |
| Downswing | 10% | 25%, never zero |

The position error present when the swing starts carries into the swing. So the skill is to line up, pick the moment, then make only minor corrections mid-swing. Buttons work throughout, at 40% rate during the downswing. Tap to nudge, hold to move.

Starting sway sizes (tune in testing):

| Club | Position | Rotation |
|---|---|---|
| Driver | 14 mm | 5.0 deg |
| 7 iron | 9 mm | 3.5 deg |
| Wedges | 6 mm | 2.5 deg |
| Putter | 1.5 mm | 0.6 deg |

Interpolate the others by club length.

### Impact inputs
- **Face angle and heel/toe offset:** from the clubface at the moment of impact.
- **Strike height:** from finger distance to the golfer at impact, compared with the guide ring. Outside the ring is fat, inside is thin, far inside is topped.
- **Path:** from whether that distance grows (in-to-out) or shrinks (out-to-in) through the last 30 degrees. Clamp to 6 degrees either way.

### Putting
Same gesture, very little sway, and a **different power bar** marked in feet, with a marker at the hole's distance. No fat, thin or shank. Face angle, speed and green slope decide the putt. Show slope with a subtle moving grid.

### Difficulty target
Hard but learnable. A new player should hit about 4 in 10 full shots "good" or better; a practised one about 7 in 10. "Perfect" stays rare.

## 5. Shot result and notifications

Contact must change the shot heavily. Each result affects ball speed, launch, spin and direction.

| Contact | Cause | Effect |
|---|---|---|
| Perfect | Within 4 mm and near-ideal height | Full speed and spin |
| Good | Within 10 mm | 95 to 99% speed |
| Heel / Toe | 10 to 22 mm off | 80 to 92% speed, face twist, curve |
| Shank | Beyond 22 mm toward the heel | About 45 degrees offline, low, weak |
| Thin | Struck high on the ball | Low and hot, little spin, runs on |
| Topped | Struck near the top | Dribbles 5 to 30 yards |
| Fat | Ground first | 30 to 75% speed, turf flies |
| Whiff | Misses the ball | Ball stays, stroke counts |

Flight for a right-hander: the ball starts mostly where the face points (about 80% face, 20% path) and curves by face-to-path difference. Thresholds: under 1.5 deg Straight, 1.5 to 5 deg Fade or Draw, over 5 deg Slice or Hook. Add Push or Pull when the start line is over 3 deg off target.

Show one notification with contact as the headline and shape below, such as **"THIN: Slice"**. Whiff, Topped and Shank show alone. Animate in at impact, hold about 1.5 seconds, and make it visible to everyone in the lobby. Follow with a small card: carry, total, ball speed, launch and spin.

## 6. Ball physics

- Fixed 240 Hz step. Gravity, drag, Magnus lift from spin, spin decay, and wind that strengthens with height
- Backspin and sidespin as one tilted spin axis
- Landing: bounce and friction by surface; spin can check or back the ball up on greens
- Rolling: slope and surface friction, with stimp about 10 on greens
- Surfaces: tee, fairway, rough, deep rough, bunker, green, fringe, water, path, out of bounds. Each has bounce, friction and lie effects
- Hole capture depends on speed and offset. Fast putts lip out. The flagstick can be hit
- Water: one penalty stroke, drop near the entry point. Out of bounds: stroke and distance

Calibrate full, perfect shots at sea level with no wind to within 5% of:

| Club | Carry (yd) | Launch | Spin (rpm) |
|---|---|---|---|
| Driver | 250 | 12.0 | 2600 |
| 3 wood | 228 | 12.0 | 3500 |
| Hybrid | 205 | 13.5 | 4400 |
| 5 iron | 185 | 14.5 | 5200 |
| 6 iron | 172 | 16.0 | 5900 |
| 7 iron | 160 | 18.0 | 6800 |
| 8 iron | 148 | 20.0 | 7700 |
| 9 iron | 135 | 22.5 | 8400 |
| Pitching wedge | 122 | 25.0 | 9100 |
| Gap wedge | 108 | 27.0 | 9500 |
| Sand wedge | 92 | 30.0 | 10000 |
| Lob wedge | 75 | 32.0 | 10000 |

Plus a putter. Cover this table with automated tests.

## 7. Courses

Holes are data files: tee, pin positions, height map settings, surface polygons, trees, water. Client and server use the same terrain sampling code, so what players see is what the ball hits.

### Practice and Rumble hole: Redan
Inspired by the 15th at North Berwick, not a survey copy.

- Par 3, about 190 yards, slightly uphill and semi-blind, coastal links setting
- Plateau green set at about 45 degrees, running front-right to back-left
- Green falls away from the player, from front-right to back-left, with a shoulder at front-right that feeds balls left
- Very deep bunker at front-left, more pot bunkers on the right
- The rewarding shot lands front-right and runs down to the pin; a draw helps
- Four preset pin positions and light, changing wind

Practice adds instant replay from the tee, drop anywhere, pin choice and wind on/off.

### 18-hole course
An original course, about 6,800 yards, par 72 (four par 3s, ten par 4s, four par 5s). Vary doglegs, elevation, water and bunkering. The Redan is hole 15.

## 8. Multiplayer

### Lobby
- Create a room to get a 4-digit code, or join with a code and nickname. Also provide a share link
- Up to 8 players, each with a colour. The host picks settings and starts
- Codes are unique among live rooms, expire after 30 minutes idle, and failed joins are rate-limited
- Host options: holes (3, 9 or 18, default 18), shot clock (default 40 s), wind

### Turn order
**Furthest from the hole plays first.** Random order on the first tee, then the previous hole's winner leads off. Waiting players can look around, spectate, and pre-select a club and aim. If the shot clock expires, a stroke counts and the ball does not move. Pick up at double par in the 18-hole mode. Let the group skip roll-outs once the result is certain.

### Real-time view
- Everyone sees the active player's swing, clubface and notification live, at about 15 updates per second
- The camera follows the ball in flight with a coloured tracer. All balls are tracked on the map
- Live leaderboard: total, to par, thru, and a full scorecard

### Networking
- The server owns rooms, turns, scores, lives and objects
- The active client sends impact values. The server range-checks them, runs the shared simulation once, and broadcasts a compact sampled trajectory with events (bounce, splash, holed)
- All clients play back that same trajectory, so every screen matches. The shooter starts a local prediction at impact and blends to the server result
- Reconnect with a token stored on the device. Skip a disconnected player's turn after 20 seconds; if the host leaves, promote another player

## 9. Rumble rules

1. Everyone starts with 3 lives. All play the Redan each round, with the pin position rotating.
2. **A bogey or worse costs one life.** Once a player has taken 3 strokes without holing out, they pick up and lose the life.
3. Players with 0 lives are out and spectate.
4. **The hole winner places one object.** Lowest score wins. Ties go to whoever finished closest to the pin with their tee shot (a hole in one is distance zero).
5. The server draws the object at random. The winner has 45 seconds to position and rotate it on the overhead map, with a 3D preview.
6. **Objects stay for the whole game.**
7. Repeat until one player is left. If everyone remaining would be eliminated in the same round, they all stay on one life and play another hole.

Placement is allowed anywhere except within 8 yards of the tee, within 3 yards of any pin position, or overlapping another object. Reject a placement that completely seals off the green. A ball that ends up stuck gets a free drop.

### Objects
Each is built in code from simple shapes, with simple collision shapes, under 1,500 triangles.

| Object | Effect |
|---|---|
| Ramp | Launches rolling balls |
| Trampoline | Big bounce |
| Giant watermelon | Rolls a little when hit, deflects the ball |
| Windmill | Turning blades block or swat the ball |
| Fan | Pushes balls in a cone, in the air or on the ground |
| Pot bunker | Sand trap decal and dip |
| Brick wall | Solid, rebounds |
| Pipe pair | Ball enters one end and leaves the other; both ends are placed |
| Boost strip | Speeds rolling balls along its arrow |
| Bumper post | Pinball-style kick |

Moving parts run on server time so the simulation and every screen agree.

## 10. Graphics

Realistic look, light on data. Get realism from lighting, grass and terrain rather than heavy models.

- Terrain and surfaces generated in code: blended grass shader with mowing stripes, instanced grass blades near the camera only
- Sky with sun, soft fog, one shadow light for nearby objects, baked or blob shadows for the rest
- Water shader without full-scene reflections
- Trees: 2 or 3 instanced models, flat impostors at distance
- One golfer model, recoloured per player. Arms and club follow the player's finger angle; body turn blends with it
- Effects: divots, sand spray, splash, tracer, flag moving with the wind
- Free models and textures must be CC0 (for example Poly Haven, ambientCG, Kenney, Quaternius). Compress them and list each in `ASSETS.md`. If one cannot be downloaded, build it in code

### Performance budget
- 60 fps on a mid-range phone from the last four years, never below 30
- First load under 6 MB compressed. Load later holes on demand
- Under 150 draw calls and 250k triangles in view
- Pixel ratio capped at 2, with automatic quality reduction when frames drop

## 11. Hosting: GitHub and Render free plan

- Include `render.yaml` for one free Node web service that builds from GitHub, listens on `process.env.PORT`, and has a health check
- The service sleeps after 15 minutes without traffic and takes about a minute to wake. Show a friendly "Waking the course up" screen that retries, and let Practice be played once the page has loaded
- Render can restart it at any time and local files are lost. Keep rooms in memory. Clients keep the latest room snapshot and can restore the room under the same code after a restart
- No database, no secrets in the repo

## 12. Definition of done

- Practice, 18 Holes and Rumble all work with real phones over the internet
- Automated tests cover ball calibration, shot classification, turn order, scoring and Rumble rules
- Type checking, tests and build pass with no errors
- README covers local setup, testing on a phone over Wi-Fi, and deployment
