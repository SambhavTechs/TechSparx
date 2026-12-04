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

## Tools

| Tool | What it does |
| --- | --- |
| Move | Drag shapes. They stick to the floor or to the side of another shape |
| Resize | Drag the colored dots to stretch one side, or the square dot to scale everything |
| Rotate | Drag the rings |
| Sculpt → Clay | Pull, Puff Up, Dent, Smudge, Smooth |
| Sculpt → Slice | Draw a line; the smaller part comes off, or tick **Keep both pieces** |
| Sculpt → Gap | Draw a line to cut an even gap |
| Sculpt → Window | Drag a rectangle on a side to cut an opening |
| Sculpt → Free Trim | Draw a loop around a part to remove it |
| Hole | Click a side to punch a round hole |

With Slice, Gap and Free Trim, use **right-drag** (or the arrow buttons) to turn the view.

**Straight cut** squares a line cut to the shape, and makes nearly level cuts exactly level. Untick it to cut along your viewing angle.

## Glass and gaps

After cutting a **Gap** or **Window**, add a **Glass Pane**: it resizes itself to fill the newest empty opening. You can also drag any pane or panel onto an opening, or press **Fit into Gap**. A fitted pane resizes along with its shape. Panes are rectangular, so on round shapes the corners stick out a little.

## Building a room or prototype

Start with **Room**, or **Wall** and **Panel / Slab**. Type exact sizes in the Width, Height and Depth boxes. Containers (Open Box, Round Container, Pipe, Hollow Capsule, Room) keep the same wall thickness when resized, until you cut or sculpt them.

## Presenting

- **Present:** full screen with a slowly spinning view. Press Esc to leave.
- **Picture:** a PNG with a clear background.
- **3D for Slides:** a `.glb` file. In PowerPoint use **Insert → 3D Models**.
- **Download for 3D Printing:** an `.stl` file. One floor square is 1 cm.

Work is not saved between visits, so download before closing the tab.

## Accounts

Students can build without signing in. Sign-in uses [Firebase Authentication](https://firebase.google.com/docs/auth/web/start) and stays switched off until you add your own project:

1. In the [Firebase console](https://console.firebase.google.com), create a project and add a **Web app**.
2. Copy `apiKey`, `authDomain`, `projectId` and `appId` into `auth-config.js`.
3. Under **Authentication → Sign-in method**, enable the choices you want. Set the others to `false` in `auth-config.js` to hide them.
4. Under **Authentication → Settings → Authorized domains**, add your site (such as `YOUR-NAME.github.io`). For Live Server, also add `127.0.0.1`.

| Choice | What it needs |
| --- | --- |
| Google | Just enable it |
| Email and password | Just enable it |
| Yahoo | An app from the [Yahoo Developer Network](https://developer.yahoo.com/apps/); enter its ID and secret in Firebase |
| Apple ID | A paid Apple Developer account, with a Services ID and key entered in Firebase |
| Microsoft | An app registration in Microsoft Entra; enter its ID and secret in Firebase |

Enter provider **secrets only in the Firebase console**, never in these files.

An account currently provides sign-in only. Creations are not saved to it.

**Student privacy:** many users may be under 13. Check your school's policy and laws such as COPPA before collecting accounts. School-managed Google accounts may also need an administrator to allow the app.
## Models

### Built-in library (no key needed)

`models/library.json` lists 771 models from [KayKit](https://www.kaylousberg.com) by Kay Lousberg, released under CC0. They load from the jsDelivr CDN. Search by name or browse by category.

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

## Files

| File | Contents |
| --- | --- |
| `index.html` | Page layout |
| `style.css` | Look and feel |
| `script.js` | Tools and interface |
| `geometry.js` | Shapes and cutting math |
| `auth.js`, `auth-config.js` | Accounts and their settings |
| `logo.svg` | The TechSparx logo |
| `models/` | Model lists and your own `.glb` files |
| `poly-proxy-worker.js` | Optional Poly Pizza helper |
