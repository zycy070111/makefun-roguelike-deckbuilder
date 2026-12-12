#!/usr/bin/env python3
"""Rasterize recorded Embervault draw commands (record-shots.mjs) to screenshots/*.jpg.
No browser was available in the build environment, so the game's own render() output
is rasterized here with PIL; the same states open in a browser via ?shot=battle etc."""
import colorsys, json, re, pathlib
from PIL import Image, ImageDraw, ImageFont

ROOT = pathlib.Path(__file__).resolve().parent.parent
SERIF = "/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf"
SERIF_B = "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf"
SANS = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
SANS_B = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
SUB = {}
# Symbols DejaVu Serif lacks but Sans has: use Sans for strings containing them.
NEEDS_SANS = set("★☠♛☾⚔✦✓◆▭♨⚷≋◠ϟ▶")

def parse_color(c, alpha=1.0):
    if c.startswith("#"):
        h = c[1:]
        if len(h) == 3: h = "".join(ch * 2 for ch in h)
        return tuple(int(h[i:i+2], 16) for i in (0, 2, 4)) + (int(255 * alpha),)
    m = re.match(r"rgba?\(([^)]+)\)", c)
    if m:
        parts = [float(p) for p in m.group(1).split(",")]
        a = parts[3] if len(parts) > 3 else 1.0
        return tuple(int(p) for p in parts[:3]) + (int(255 * a * alpha),)
    m = re.match(r"hsla?\(([^)]+)\)", c)
    if m:
        parts = [p.strip() for p in m.group(1).split(",")]
        h = float(parts[0]) / 360; s = float(parts[1].rstrip("%")) / 100; l = float(parts[2].rstrip("%")) / 100
        a = float(parts[3]) if len(parts) > 3 else 1.0
        r, g, b = colorsys.hls_to_rgb(h, l, s)
        return (int(r * 255), int(g * 255), int(b * 255), int(255 * a * alpha))
    return (255, 0, 255, 255)

def render(cmds, out):
    img = Image.new("RGB", (1280, 480), (16, 24, 38))
    for cmd in cmds:
        overlay = Image.new("RGBA", img.size, (0, 0, 0, 0))
        d = ImageDraw.Draw(overlay)
        color = parse_color(cmd["color"], cmd.get("alpha", 1))
        if cmd["op"] == "fill":
            for sub in cmd["path"]:
                if len(sub) >= 3:
                    d.polygon([(x, y) for x, y in sub], fill=color)
                elif len(sub) == 2:
                    d.line(sub, fill=color, width=2)
        elif cmd["op"] == "stroke":
            w = max(1, round(cmd.get("width", 1)))
            for sub in cmd["path"]:
                if len(sub) >= 2:
                    d.line([(x, y) for x, y in sub], fill=color, width=w, joint="curve")
                    for x, y in (sub[0], sub[-1]):
                        r = w / 2
                        d.ellipse([x - r, y - r, x + r, y + r], fill=color)
        elif cmd["op"] == "text":
            s = cmd["s"]
            for k, v in SUB.items(): s = s.replace(k, v)
            size = float(re.search(r"([\d.]+)px", cmd["font"]).group(1))
            bold = "700" in cmd["font"]
            path = (SANS_B if bold else SANS) if any(ch in NEEDS_SANS for ch in s) else (SERIF_B if bold else SERIF)
            font = ImageFont.truetype(path, int(round(size)))
            anchor = {"left": "lm", "center": "mm", "right": "rm"}.get(cmd["align"], "lm")
            d.text((cmd["x"], cmd["y"]), s, font=font, fill=color, anchor=anchor)
        img = Image.alpha_composite(img.convert("RGBA"), overlay).convert("RGB")
    img.save(out, quality=88)
    print(out.name, img.size, out.stat().st_size, "bytes")

for name in ["1-battle", "2-map", "3-reward", "4-boss"]:
    cmds = json.loads((ROOT / "tools" / f"{name}.json").read_text())
    render(cmds, ROOT / "screenshots" / f"{name}.jpg")
