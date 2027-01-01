"""Links TechSparx to an Unreal Engine 5 project on this computer.

    python scripts/ue5_live_bridge.py find                     # is Unreal installed?
    python scripts/ue5_live_bridge.py scene -o build/ue        # write a scene script for Unreal
    python scripts/ue5_live_bridge.py stream PROJECT.uproject  # start it with Pixel Streaming
    python scripts/ue5_live_bridge.py sync                     # pass state to Unreal's Remote Control

Only Python's own library is used. Every connection stays on this computer
(127.0.0.1), and the sync socket accepts pages served from this computer only.
"""
import argparse
import asyncio
import base64
import glob
import hashlib
import json
import math
import os
import struct
import subprocess
import sys
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LOCAL = ("localhost", "127.0.0.1", "[::1]")


# ------------------------------------------------------------------ find it

def engines():
    """Installed engines, newest first, as (version, folder)."""
    found = {}
    listing = os.path.join(os.environ.get("PROGRAMDATA", r"C:\ProgramData"), "Epic", "UnrealEngineLauncher", "LauncherInstalled.dat")
    try:
        with open(listing, encoding="utf-8") as f:
            for item in json.load(f).get("InstallationList", []):
                if str(item.get("AppName", "")).startswith("UE_"):
                    found[os.path.normpath(item["InstallLocation"])] = item["AppName"][3:]
    except (OSError, ValueError, KeyError):
        pass
    for drive in "CDEF":
        for folder in glob.glob(rf"{drive}:\Program Files\Epic Games\UE_*") + glob.glob(rf"{drive}:\Epic Games\UE_*"):
            found.setdefault(os.path.normpath(folder), os.path.basename(folder)[3:])
    good = [(v, f) for f, v in found.items() if os.path.isfile(editor(f))]
    return sorted(good, key=lambda e: [int(n) if n.isdigit() else 0 for n in e[0].split(".")], reverse=True)


def editor(folder):
    return os.path.join(folder, "Engine", "Binaries", "Win64", "UnrealEditor.exe")


def find():
    found = engines()
    for version, folder in found:
        print(f"Unreal Engine {version}: {folder}")
    if not found:
        print("Unreal Engine is not installed on this computer. TechSparx keeps using its own engine.")
        print("To add it: install the Epic Games Launcher, then Unreal Engine 5.8 (about 60 GB or more).")
    return 0 if found else 1


# ------------------------------------------------- a scene for Unreal to build

SCENE = '''"""Run inside Unreal: Tools > Execute Python Script. Made by TechSparx."""
import json
import unreal

DATA = json.loads(r"""@@DATA@@""")
actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)


def spawn(kind, at=(0, 0, 0), turn=(0, 0, 0), label=""):
    actor = actors.spawn_actor_from_class(kind, unreal.Vector(*at), unreal.Rotator(*turn))
    actor.set_actor_label("TechSparx " + label)
    return actor


with unreal.ScopedEditorTransaction("TechSparx scene"):
    for old in actors.get_all_level_actors():
        if old.get_actor_label().startswith("TechSparx "):
            actors.destroy_actor(old)
    # Lumen for light and reflections, and virtual shadow maps.
    for command in ("r.DynamicGlobalIlluminationMethod 1", "r.ReflectionMethod 1", "r.Shadow.Virtual.Enable 1"):
        unreal.SystemLibrary.execute_console_command(None, command)
    sun = spawn(unreal.DirectionalLight, (0, 0, 1000), DATA["sun"], "Sun")
    sun.light_component.set_editor_property("intensity", 75000.0 if DATA["day"] else 0.5)
    sun.light_component.set_editor_property("atmosphere_sun_light", True)
    spawn(unreal.SkyAtmosphere, label="Sky")
    sky = spawn(unreal.SkyLight, label="Sky light")
    sky.light_component.set_editor_property("real_time_capture", True)
    spawn(unreal.ExponentialHeightFog, label="Fog").component.set_editor_property("volumetric_fog", True)
    cube = unreal.load_asset("/Engine/BasicShapes/Cube")
    for i, b in enumerate(DATA["boxes"]):
        block = spawn(unreal.StaticMeshActor, b["at"], (0, 0, b["yaw"]), "Block %d" % i)
        block.static_mesh_component.set_static_mesh(cube)
        block.set_actor_scale3d(unreal.Vector(*b["size"]))
    # Any of your own meshes under /Game/TechSparx are switched to Nanite.
    meshes = unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem)
    if unreal.EditorAssetLibrary.does_directory_exist("/Game/TechSparx"):
        for path in unreal.EditorAssetLibrary.list_assets("/Game/TechSparx"):
            mesh = unreal.load_asset(path)
            if isinstance(mesh, unreal.StaticMesh):
                settings = mesh.get_editor_property("nanite_settings")
                settings.enabled = True
                meshes.set_nanite_settings(mesh, settings, apply_changes=True)
    if DATA["path"]:
        tools = unreal.AssetToolsHelpers.get_asset_tools()
        name = unreal.EditorAssetLibrary.does_asset_exist("/Game/TechSparx/Flythrough")
        if name:
            unreal.EditorAssetLibrary.delete_asset("/Game/TechSparx/Flythrough")
        film = tools.create_asset("Flythrough", "/Game/TechSparx", unreal.LevelSequence, unreal.LevelSequenceFactoryNew())
        film.set_display_rate(unreal.FrameRate(30, 1))
        film.set_playback_end(len(DATA["path"]) * 30)
        camera = spawn(unreal.CineCameraActor, label="Camera")
        track = film.add_possessable(camera).add_track(unreal.MovieScene3DTransformTrack)
        section = track.add_section()
        section.set_range(0, len(DATA["path"]) * 30)
        channels = section.get_all_channels()
        for i, key in enumerate(DATA["path"]):
            for channel, value in zip(channels[:6], key):
                channel.add_key(unreal.FrameNumber(i * 30), value)
unreal.log("TechSparx scene is ready")
'''


def to_unreal(p):
    """three.js metres, Y up, right-handed -> Unreal centimetres, Z up, left-handed."""
    return [round(-p[2] * 100, 2), round(p[0] * 100, 2), round(p[1] * 100, 2)]


def scene_data(state):
    hour = float(state.get("weather", {}).get("hour", 12.5))
    a = (hour - 12) / 24 * math.tau
    noon, west = (0.55474, 0.74147, 0.37748), (-0.56256, 0.0, 0.82675)
    sun = [n * math.cos(a) + w * math.sin(a) for n, w in zip(noon, west)]
    d = to_unreal([-v for v in sun])
    # unreal.Rotator takes roll, pitch, yaw.
    turn = [0, math.degrees(math.asin(max(-1, min(1, d[2] / math.hypot(*d))))), math.degrees(math.atan2(d[1], d[0]))]
    points = [p for p in state.get("city", {}).get("points", []) if len(p) == 2][:200]
    boxes, path, last = [], [], 0.0
    for i, (x, z) in enumerate(points):
        nx, nz = points[(i + 1) % len(points)]
        size = math.hypot(nx - x, nz - z) or 1
        sx, sz = (nz - z) / size, -(nx - x) / size
        for side in (1, -1):
            tall = 12 + (i * 7 % 5) * 6
            at = [(x + nx) / 2 + sx * 15 * side, tall / 2, (z + nz) / 2 + sz * 15 * side]
            yaw = math.degrees(math.atan2(nx - x, -(nz - z)))
            boxes.append({"at": to_unreal(at), "size": [12, 12, tall], "yaw": round(yaw, 2)})
        heading = math.degrees(math.atan2(nx - x, -(nz - z)))
        last += (heading - last + 180) % 360 - 180  # never spin the long way round
        path.append(to_unreal([x, 4, z]) + [0, -5, round(last, 2)])
    return {"sun": [round(v, 3) for v in turn], "day": sun[1] > 0, "boxes": boxes, "path": path}


def scene(args):
    state = {}
    if args.state:
        with open(args.state, encoding="utf-8") as f:
            state = json.load(f)
    data = json.dumps(scene_data(state))
    os.makedirs(args.out, exist_ok=True)
    path = os.path.join(args.out, "techsparx_scene.py")
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(SCENE.replace("@@DATA@@", data))
    print("Wrote", os.path.abspath(path))
    print("In Unreal, switch on the Python Editor Script plugin, then use Tools > Execute Python Script.")
    return 0


# -------------------------------------------------------------- pixel stream

def stream(args):
    found = engines()
    if not found:
        return find()
    project = os.path.abspath(args.project)
    if not (project.lower().endswith(".uproject") and os.path.isfile(project)):
        print("Give the path of a .uproject file.")
        return 1
    command = [editor(found[0][1]), project, "-game", "-RenderOffscreen", "-AudioMixer", f"-ResX={args.width}", f"-ResY={args.height}",
               f"-PixelStreamingSignallingURL=ws://127.0.0.1:{args.streamer_port}", "-dpcvars=r.DynamicGlobalIlluminationMethod=1,r.ReflectionMethod=1,r.ScreenPercentage=67"]
    print("Starting Unreal", found[0][0])
    print("It also needs Epic's signalling server (PixelStreaming2 plugin, WebServers folder), with its player port set to 8888.")
    return subprocess.call(command)


# ---------------------------------------------------------------- live sync

def remote(path, body, port):
    request = urllib.request.Request(f"http://127.0.0.1:{port}{path}", json.dumps(body).encode(), {"Content-Type": "application/json"}, method="PUT")
    with urllib.request.urlopen(request, timeout=2) as answer:
        return json.loads(answer.read() or b"{}")


def apply_state(state, port, sun_path):
    """Turns the level's sun to TechSparx's hour, through Unreal's Remote Control API."""
    if sun_path and "weather" in state:
        roll, pitch, yaw = scene_data(state)["sun"]
        remote("/remote/object/call", {"objectPath": sun_path, "functionName": "K2_SetActorRotation", "parameters": {"NewRotation": {"Roll": roll, "Pitch": pitch, "Yaw": yaw}, "bTeleportPhysics": True}}, port)


async def read_frame(reader, limit=1 << 20):
    a, b = await reader.readexactly(2)
    size = b & 127
    if size == 126:
        size = struct.unpack(">H", await reader.readexactly(2))[0]
    elif size == 127:
        size = struct.unpack(">Q", await reader.readexactly(8))[0]
    if size > limit or not b & 128 or not a & 128:
        raise ValueError("frame refused")
    mask, data = await reader.readexactly(4), await reader.readexactly(size)
    return a & 15, bytes(v ^ mask[i & 3] for i, v in enumerate(data))


def frame(data, code=1):
    n = len(data)
    return bytes([128 | code]) + (bytes([n]) if n < 126 else b"\x7e" + struct.pack(">H", n) if n < 65536 else b"\x7f" + struct.pack(">Q", n)) + data


def allowed(origin):
    host = origin.split("://", 1)[-1]
    return any(host == h or host.startswith(h + ":") for h in LOCAL)


async def serve(args):
    clients = set()

    async def client(reader, writer):
        try:
            head = (await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), 5)).decode("latin-1")
            fields = {k.strip().lower(): v.strip() for k, _, v in (line.partition(":") for line in head.split("\r\n")[1:])}
            if not allowed(fields.get("origin", "")) or "sec-websocket-key" not in fields:
                writer.write(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n")
                return
            key = base64.b64encode(hashlib.sha1((fields["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()).decode()
            writer.write(f"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {key}\r\n\r\n".encode())
            clients.add(writer)
            while True:
                code, data = await read_frame(reader)
                if code == 8:
                    return
                if code == 9:
                    writer.write(frame(data, 10))
                if code != 1:
                    continue
                message = json.loads(data)
                if message.get("techsparx") != 1 or not isinstance(message.get("state"), dict):
                    continue
                for other in clients - {writer}:
                    other.write(frame(data))
                try:
                    await asyncio.to_thread(apply_state, message["state"], args.remote_port, args.sun)
                except OSError as error:
                    print("Unreal's Remote Control did not answer:", error)
        except (asyncio.IncompleteReadError, asyncio.TimeoutError, asyncio.LimitOverrunError, ValueError, ConnectionError):
            pass
        finally:
            clients.discard(writer)
            writer.close()

    server = await asyncio.start_server(client, "127.0.0.1", args.port)
    print(f"Listening on ws://127.0.0.1:{args.port} (Ctrl+C stops it)")
    async with server:
        await server.serve_forever()


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="do", required=True)
    sub.add_parser("find")
    s = sub.add_parser("scene")
    s.add_argument("--state", help="a JSON file of TechSparx state")
    s.add_argument("-o", "--out", default=os.path.join(ROOT, "build", "ue"))
    s = sub.add_parser("stream")
    s.add_argument("project")
    s.add_argument("--width", type=int, default=1920)
    s.add_argument("--height", type=int, default=1080)
    s.add_argument("--streamer-port", type=int, default=8889)
    s = sub.add_parser("sync")
    s.add_argument("--port", type=int, default=8890)
    s.add_argument("--remote-port", type=int, default=30010)
    s.add_argument("--sun", help="object path of the level's DirectionalLight")
    args = p.parse_args(argv)
    if args.do == "find":
        return find()
    if args.do == "scene":
        return scene(args)
    if args.do == "stream":
        return stream(args)
    try:
        asyncio.run(serve(args))
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
