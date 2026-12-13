# TechSparx

A no-code 3D modeling app for beginner students, for school projects and presentations. It is a static site with no build step. The 3D libraries, fonts and online models load from the web, so it needs an internet connection.

## Run it on your computer

Opening `index.html` by double-clicking does not work, because browsers require a web address.

- **VS Code:** install the **Live Server** extension once, then click **Go Live** (bottom right).
- **Python:** run `py -m http.server 8000` in this folder, then open `http://localhost:8000`.

After updating files, press **Ctrl+F5** to refresh.

## Publish on GitHub Pages

1. Upload everything in this folder to a GitHub repository.
2. Open **Settings → Pages → Deploy from a branch**, then choose `main` and `/ (root)`.
3. The app appears at `https://YOUR-NAME.github.io/YOUR-REPO/`.

On start, a short opening screen shows the spinning TechSparx logo and a random tip (edit the `tips` list in `index.html` to change them). It stays at least 2.5 seconds and goes as soon as the app is ready.

## Tools

| Tool | What it does |
| --- | --- |
| Move | Drag shapes. They stick to the floor or to the side of another shape. Shift-click (or **Select More**) picks several |
| Resize | Drag the colored dots to stretch one side, or the square dot to scale everything |
| Rotate | Drag the rings |
| Build | Draw walls, rooms and floors; add roofs, doors, windows and panels |
| Sculpt → Clay | Pull, Puff Up, Dent, Smudge, Smooth |
| Sculpt → Slice | Draw a line; the smaller part comes off, or tick **Keep both pieces** |
| Sculpt → Gap | Draw a line to cut an even gap |
| Sculpt → Window | Drag a rectangle on a side to cut an opening |
| Sculpt → Free Trim | Draw a loop around a part to remove it |
| Hole | Click a side to punch a round hole |
| Scan | Turn a drawing on paper into a part or a floor plan |
| Hands | Point and pinch in front of the webcam |

While drawing (Build, Slice, Gap, Free Trim), use **right-drag** or the arrow buttons to turn the view.

**Undo** takes back a step and **Redo** brings it back (Ctrl+Z, and Ctrl+Y or Ctrl+Shift+Z).

**Reset (Ctrl+D)** puts a selected shape's size and angle back how they started, and puts the open tool's settings (brush size, hole size, wall height and so on) back to normal. There are also **Reset Size and Angle** and **Reset Settings** buttons, and Undo brings the old size back.

**Straight cut** squares a line cut to the shape, and makes nearly level cuts exactly level. Untick it to cut along your viewing angle.

## Building rooms and panels

- **Wall:** drag on the floor. Wall ends snap together and angles snap to steps of 15°.
- **Room:** drag one rectangle to get a floor and four walls.
- **Floor:** drag a rectangle. Start the drag on top of a wall to lay a roof.
- **Stick On:** drag on any side of a shape to attach a flat panel.
- **Roof:** point at a room or its walls and click. Choose Pointed, Pyramid, Slanted or Flat, plus height, overhang and color. A selected wall or Room shape also has an **Add Roof** button. **Hide Roofs** lets you look inside.
- **Door / Window:** click the side of a wall. The opening is cut and fitted automatically.
- **Opening them:** with Move, click a door or window to open or close it. This also works while presenting. The side panel switches between swinging and sliding, changes the hinge side, size and color, and opens or closes them all. Deleting one fills the wall back in.
- **Fixed Glass:** drag on a wall to cut a pane that does not open. Click an empty opening to fill it.
- **Top View** looks straight down, like a floor plan.

## Making machine parts

The **Parts** tab has a gear, bolt, hex nut, washer, spacer tube, axle rod, ball bearing, pulley, wheel, flange, mounting plate, link beam, L bracket, spring and motor. Click one and change its **Part Settings** (teeth, holes, widths and so on).

Gears come as Spur Gear (8 to 60 teeth, hub, bore, lightening holes), Double Gear, Gear Rack and Ring Gear, all with real involute teeth.

- **Floating parts.** New parts float where you drop them, so you can lift them into the air. Drag, or use the lift arrow, or scroll the mouse wheel while dragging. Untick *New shapes stick to things* to make every new shape float.
- **Snapping.** Drag a gear near another and it locks at the exact distance with the teeth meshed (also a small gear inside a ring gear, or a gear on a rack). Drag a gear onto an axle or the motor shaft and it slides on.
- **Attach and Detach.** Parts that snap together become one group that moves together. Use **Attach** or **Detach** in the side panel to change that.
- **HyperMotion.** Press **Motion** to run the machine. The motor turns the gears, speed and direction follow the tooth counts, racks slide, and a jammed train is shown in red. Editing anything stops it and puts everything back.
- **Dive In.** Press **Dive In** to stand inside a room or container. W A S D to walk, drag to look, click an item on the left to put it where the cross points. Press Exit to come back.

To design your own part:

1. Add the shapes. Mark the ones that should be empty space as **Hole**.
2. Pick them together (Shift-click) and use the **line up** buttons to center them.
3. Press **Group**. **Ungroup** splits them again. **Overlap** keeps only the shared space.

Also useful: **Repeat** (copies in a row or circle, handy for bolt holes), **Exact Position**, arrow keys to nudge, Page Up / Page Down to lift, and **Magnet** to switch sticking and gravity off for a shape. Holes start with the magnet off. Holes that are not grouped are left out of downloads.

Changing part settings or resizing a container rebuilds it. After sculpting or cutting, a part keeps its shape but loses its settings, and a group can no longer be ungrouped.

## Circuits and physical computing

Open the **Parts** tab for the **Electronics and Circuits** section, then press **Circuit** on the tool bar.

- **Parts:** Battery, Resistor (with real color bands), LED (any color), Diode, Light Bulb, Switch, Push Button, Potentiometer, Light Sensor, Temperature Sensor, Capacitor, NPN Transistor, Power MOSFET, Relay, Buzzer, Breadboard and an Arduino Board. The Motor also has two contacts.
- **How they behave:** a capacitor charges over time (a 10 kΩ resistor with 100 µF takes about a second), a transistor lets a small current switch a bigger one, a MOSFET turns on above about 2.5 V on its gate, a relay clicks over when its coil gets about 3.5 V, and a buzzer beeps when powered (untick **Sound on** to mute). Drag a Temperature Sensor up or down while running to heat or cool it.
- **Joining things:** legs dropped near a breadboard snap into its holes (holes in a column are joined, like the real thing). Or press **Wire**, click one leg or pin, then another. Click a wire to remove it. Pick a wire color first.
- **Run:** press **Run**. A small solver finds the voltage everywhere, so LEDs and bulbs glow by the right amount and blue dots show the current flowing. Click a switch or hold a push button while it runs. Drag a potentiometer knob sideways, or a light sensor up and down.
- **Real mistakes:** an LED with no resistor burns out, and a wire straight across a battery shows a short circuit warning.
- **Arduino:** pick the board and write rules without code, such as "Pin 13 blinks every 1 s", "Pin 9 fades", or "Pin 11 copies pin 12" (a button turning an LED on).
- **Motors and HyperMotion:** wire a battery, a switch and a Motor, and the machine on its shaft starts turning when the circuit runs. Drag any joined gear by hand to turn the whole machine, then let go and it keeps spinning.

## Graphics

Shapes are drawn like a studio photo: soft lights and reflections from a lit studio, a warm main light with soft shadows on the floor, a cool light along the back edges, gentle shading in corners and creases (ambient occlusion), and a faint glow on the brightest highlights. Surfaces have a fine grain so they look like real plastic, painted metal or bare steel rather than flat color. Grey machine parts are bare metal; brightly colored ones are painted.

Up close, things have the texture of what they are made of. Sofas, beds, pillows and rugs are woven cloth, with threads you can see when you zoom in. People have skin with fine pores and a warm glow, hair in strands, finely woven clothes, leather shoes and glossy eyes. Tables, chairs, shelves and other wooden furniture show wood grain, with a trace of dust on top. Furniture is recognised by its name, so a class model called "sofa" gets cloth too. Tiny specks of dust drift slowly through the main light, as in a studio photo; they are left out in Fast mode, Blueprint view and saved pictures.

**Settings → Graphics → Picture quality:** *Automatic* (the default) starts with the full look and turns effects off one at a time if the computer struggles. It never turns them back on by itself; reload the page to try again. *Studio* always keeps the full look. *Fast* draws plainly, for older computers. Saved pictures leave out the glow so their background stays see-through.

The library models from KayKit are made in a simple low-poly style on purpose. They are shaded smoothly (corners sharper than 60° stay crisp) and get the same lighting and textures, but their shapes are not changed.

## Scapes: surroundings for your build

Scapes are in **beta**: everyone can see the Scapes tab, but only beta testers and admins can use them. Everyone else sees them darkened, with a lock and a **BETA** badge.

The **Scapes** tab on the left changes what is around your build: the ground, the sky, the light and reflections, the mist, and things drifting in the air. Your models are never moved or changed. The middle of every scape is a flat, level area at floor height, so everything stays exactly where it stood, and the ground rises gently into hills, dunes or walls further out.

You can also find scapes with the search box, by name, by words such as *sahara*, *glacier*, *cyberpunk*, *rock garden* or *red planet*, or by typing *scape* or *environment* to list them all. Each one is marked **Environment**.

| Scape | What is there |
|---|---|
| Studio Default | The usual clean studio |
| Desert Dunes | Windswept dunes with rippled sand that sparkles, rocks, dry scrub, golden-hour sun, blowing sand |
| Arctic Snow | Snowbanks and peaks, glittering snow with icy patches, frosted rocks, falling snow |
| Lush Grassland | Thousands of grass blades swaying in the wind, wildflowers, pebbles, trees on the hills, pollen |
| Tropical Beach | Dry sand turning to wet, shiny sand, moving see-through sea with foam, shells, driftwood, palms |
| Pine Forest | Moss and pine needles, tall pines, ferns, rays of sun through the trees, glowing spores |
| Japanese Zen Garden | Raked gravel that circles round the stones, mossy rocks, stone lanterns that glow, a wooden deck, cherry trees dropping petals |
| Rustic Village | Cobbled square and lanes with moss in the gaps, cottages with lit windows, fences, lantern posts, dusk |
| Rainy Night City | Wet road with mirror-like puddles, road markings, curbs, lit towers, streetlights, pink and cyan neon, rain |
| Industrial Robotics Lab | Polished concrete with joints and oil stains, hazard stripes round the work area, steel trusses, robot arms, ceiling lights, haze |
| Modern Glass Rooftop | Stone tiles, glass railings, planters, a sunset over the city below, blurred city lights |
| Mars Canyon | Layered red rock, craters, dark boulders, a salmon sky, swirling dust |
| Lunar Surface | Grey dust and craters, hard sunlight and sharp shadows, black starry sky, the Earth on the horizon |

Everything is made in the browser when you pick a scape, so it takes a few seconds; the previous scape is cleared from memory first. Scapes are hidden in Blueprint view and in saved pictures (which keep their see-through background). The scape you pick is not saved with the project or shared with people working with you.

## Blueprint view

The **2D** button on the right switches to a flat, light Blueprint plan for wiring and layout. Every part gets an ink outline and a value label. Press it again for the 3D view.
## People

The **People** tab has a person, a person in a dress, a child, a student, a builder and a scientist. Click one, then change **Pose** (standing, walking, running, waving, cheering, pointing, arms out, sitting), **Hair**, and the skin, hair and clothes colors in the side panel. A swatch under **Color** paints the whole figure, like a statue. After sculpting or cutting, a figure keeps its shape but loses these settings.

## Camera features

Both run on the student's computer; pictures are not uploaded. They need a webcam and camera permission (Scan also accepts a photo file).

**Sketch Scan:** draw with a thick dark pen on white paper, fill the picture with the paper, and use even light.

- **Outline Part:** draw the edge of a part; closed shapes inside it become holes.
- **Filled Shape:** color the shape in; white spots become holes.
- **Floor Plan:** every line becomes a wall.

The blue preview shows what will become solid. Adjust **Darkness** if it looks wrong. **Try a Sample** shows how it works without a camera.

**Hand Control:** move your hand to move the pink cursor. Pinch thumb and first finger to press; keep pinching to drag; open to let go. Pinch empty space and drag to turn the view. Pinch buttons to click them. Typing still needs the keyboard. The first start downloads the hand tracking model (about 25 MB).
## Glass and gaps

After cutting a **Gap** or **Window**, add a **Glass Pane**: it resizes itself to fill the newest empty opening. You can also drag any pane or panel onto an opening, or press **Fit into Gap**. A fitted pane resizes along with its shape. Panes are rectangular, so on round shapes the corners stick out a little.

## Building a room or prototype

Start with **Room**, or **Wall** and **Panel / Slab**. Type exact sizes in the Width, Height and Depth boxes. Containers (Open Box, Round Container, Pipe, Hollow Capsule, Room) keep the same wall thickness when resized, until you cut or sculpt them.

## Presenting

- **Present:** full screen with a slowly spinning view. Press Esc to leave.
- **Picture:** a PNG with a clear background.
- **3D for Slides:** a `.glb` file. In PowerPoint use **Insert → 3D Models**.
- **Download for 3D Printing:** an `.stl` file. One floor square is 1 cm.

## Saving and accounts

Accounts and projects are saved online (a small Cloudflare Worker and a Neon database, set up in [cloud/README.md](cloud/README.md)), so they work on any computer. Without that server, everything stays in the browser instead.

- **Sign In → Create Account:** a username and a password. No email. Or **Continue with Google / GitHub**, which makes a made-up username; TechSparx never sees the name or email. Signed-in students can link or unlink these, and add a username and password later.
- A **recovery code** is shown once. It is the only way to reset a forgotten password.
- **Save** (or Ctrl+S) stores the project. After the first save it also saves itself while you work.
- **Projects** opens or deletes saved work.
- **Save as File / Open a File** moves a project between computers, and works without an account.
- **Unsaved work:** a pink dot on **Save** means there are changes to save. Pressing F5 or Ctrl+R then asks first and offers to save. The browser's own reload and close buttons show the browser's standard warning.

**Passwords** never leave the browser: only a one-way fingerprint is sent, and the server stores a salted hash of that.

## Working together

**Share → Work Together → Start sharing** turns the project on screen into a shared project with an invite link. Up to 5 signed-in people can build it at the same time: every shape added, moved, resized, painted or deleted shows up for the others within a second. Faces of everyone in the project show in the top bar, and the **chat** button opens a chat for the group. Undo only takes back your own changes. **Leave** keeps a copy on your screen; the owner can **Stop sharing**, which removes everyone and turns the link off. A machine running in HyperMotion only moves on your own screen, since it goes back to where it was when it stops. Setup: [cloud/README.md](cloud/README.md#working-together-live-up-to-5-people).

## Friends and direct chat

When you are signed in, the **Friends** button (next to your name) opens a drawer with three tabs. **Friends** lists your friends, who is online now, and an **ADMIN** or **BETA** badge for admins and beta testers. **Chat** opens the chat panel on a private chat with that friend; it works any time, not only when you build together, and messages wait there until your friend opens it. **Requests** shows requests to accept or decline, and the ones you sent. **Add Friend** finds people by the start of their username. If you are also in a shared project, the chat panel has two tabs, *Project* and your friend. A **new message** puts a pink count on the chat button at the top (and in the browser tab), even if you have not opened that chat; pressing it opens the newest one. Every message shows its time in the corner of its bubble.

Admins (set on the server, see [cloud/README.md](cloud/README.md#friends-direct-chat-and-roles-admin-beta-testers)) get an **Admin** panel in the Friends drawer to look up accounts and make them **beta testers**, who can try features before everyone else.

## Profiles and badges

Everyone signed in has a profile card, like on Discord: a banner, their face, name and role, an **About me**, the date they joined, four counts and their badges. Open your own by clicking your name at the top (**Account Settings** on it leads to projects, sign out and your password) or with **Profile** in the Friends drawer; click a friend's face or name to see theirs. Your card has **Edit Profile** for the About me (up to 190 letters), a **profile photo**, the **banner** (a colour, or your own picture or GIF), and a **profile effect**. Every upload opens a **crop window**: drag the picture and zoom (scroll or slider) until the part you want is inside the circle (photo) or the strip (banner), then **Apply**. Photos become a 256 x 256 square and banners 1100 x 300; an animated GIF stays animated: up to 1 MB (photo) or 3 MB (banner) it is kept as it is with its crop beside it, and a bigger one is made smaller in the browser. Admins can remove anyone's pictures from their card.

Profile effects play over your card for everyone who opens it: **Lightning**, **Inferno**, **Ocean**, **Frostbite**, **Planet Earth** (a tiny Earth and Moon orbit your photo), **Cyclone**, **Code Rain**, **Circuit Board**, **Hologram**, **Plasma Core**, **Galaxy** and **Synthwave**. Each has a live preview in the picker. Someone else's card has **Message** (friends) or **Add Friend**.

Badges are hexagons in tiers: bronze, silver, gold, diamond, and pink-purple legend. Hover one to see what it is for.

| Badge track | Counts | Tiers |
|---|---|---|
| Hours building | Time with TechSparx in front and used in the last 2 minutes | First Hour 1 h, Builder 10 h, Master Builder 50 h, Architect 100 h, Legend Builder 500 h |
| Built together | Shared projects you built in with at least one other person | Team Player 1, Collaborator 5, Crew Captain 25, Studio Lead 100 |
| Messages sent | Chat messages (project and friend chats; quick bursts count once every 2 seconds) | Chatty 10, Talker 100, Storyteller 1,000, Voice of TechSparx 5,000 |
| Friends | Number of friends | First Friend 1, Friendly 5, Popular 25, Superstar 100 |

There are also **Admin**, **Beta Tester** and **Early Builder** (joined before July 2027) badges. The card shows how far you are from the next tier of each track.

## Models

### Built-in library (no key needed)

`library.js` lists 771 models from [KayKit](https://www.kaylousberg.com) by Kay Lousberg, released under CC0. They load from the jsDelivr CDN. Search by name or browse by category.

### Your own class models

Copy `.glb` files into `models`, then list them in `models/models.json`:

```json
{
  "models": [
    "rocket.glb",
    { "file": "school-bus.glb", "name": "School Bus" }
  ]
}
```

### Poly Pizza (optional)

1. Get a free API key at <https://poly.pizza/settings/api>.
2. Press the gear button next to the search bar and paste it.

The key stays in that browser only. Never commit it to the repository. Many Poly Pizza models require crediting the creator; the credit appears under the controls.

If search cannot reach Poly Pizza (the browser may block direct calls), create a free [Cloudflare Worker](https://workers.cloudflare.com/), paste in `poly-proxy-worker.js`, set `ALLOWED_ORIGIN` to your site's address, deploy it, and enter its address under **gear → For teachers**.

## Printing notes

- Overlapping shapes export as separate overlapping solids. Check the slicer preview.
- Many downloaded models are not fully solid, so cutting or printing them may need repair in the slicer.
- Wiggle is an on-screen effect only and is not included in exported files.

## Third-party software

Three.js, three-mesh-bvh and three-bvh-csg (MIT) and MediaPipe Tasks Vision (Apache-2.0) are free to use and load from public CDNs; the hand model downloads from Google's model storage.

## Files

| File | Contents |
| --- | --- |
| `index.html` | Page layout |
| `style.css` | Look and feel |
| `script.js` | Tools and interface |
| `machine.js` | Machine parts |
| `combine.js` | Holes, grouping, placing, part settings |
| `build.js` | Build tool |
| `motion.js` | HyperMotion (running machines), hand crank and the lift arrow |
| `electronics.js` | Electronic parts and their terminals |
| `circuit.js` | Wires, circuit solver, glow and Arduino rules |
| `look.js` | Surface finishes, studio reflections and the Blueprint view |
| `studio.js` | Shadows, ambient occlusion, glow, floating dust and the Picture quality setting |
| `detail.js` | Close-up textures: woven cloth, skin, wood grain, hair and leather |
| `scapes.js` | The Scapes: the 13 surroundings, switching between them, and their place in the search and the Scapes tab |
| `scapekit.js` | Building blocks for the scapes: terrain, ground textures, sky, particles, scattered plants and rocks |
| `walk.js` | Dive In (walk inside a room) |
| `house.js` | Roofs, doors and windows |
| `people.js` | Human figures |
| `vision.js` | Sketch Scan and Hand Control |
| `accounts.js` | Accounts and saved projects |
| `friends.js` | Friends drawer, friend requests, roles (admin, beta tester) and the Admin panel |
| `profile.js` | Profile cards, badges and their tiers, photos and banners, and measuring building time |
| `profile-effects.js` | The 12 animated profile effects |
| `gif.js` | Shrinks a big animated GIF so it keeps moving |
| `config.js` | Address of the online accounts server (optional) |
| `cloud/` | Online accounts server and setup guide |
| `geometry.js` | Shapes and cutting math |
| `logo.svg` | The TechSparx logo |
| `library.js` | The built-in model list |
| `models/` | Your own `.glb` files and their list |
| `poly-proxy-worker.js` | Optional Poly Pizza helper |
