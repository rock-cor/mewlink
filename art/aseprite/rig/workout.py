"""A workout: what the app shows while a pup is away for a while in the
daytime, outside mealtimes (src/pet/workout.ts), instead of asleep on its
cushion.

The pup is the authored idle sit (base_idle) and its cheering pose with its
arms up (bridge_idle_to_active), with a sweatband round its forehead, on a
mat with a dumbbell lying beside it. Three jumping jacks a loop: it crouches,
jumps with its arms up, lands squashed with a little dust; then it catches
its breath while a drop of sweat flies off.

Frames are original.py's 384x256 layer dicts: original.py hands the loop, its
cups and its scene (for every transition) over to this module, so build.py
renders them like any other strip.
"""

from __future__ import annotations

from functools import lru_cache

import cv2
import numpy as np

import original as og
from cutout import H, W, _cream_mask, bbox, load, over, warp
from pixel import Canvas, ellipse, ramp, rrect

SIT, JUMP = "base_idle", "bridge_idle_to_active"
# The sweatband's rows on the forehead, between its ears (frame pixels): dark edge, band, dark edge.
BAND = (40, 58)
BAND_EDGE = 3
# The mat on the floor, and the dumbbell lying on it at the left, on the art's grid.
MAT = (6, 79, 122, 85)
DUMBBELL = ((10.5, 73.5, 14.5, 82.0), (21.5, 73.5, 25.5, 82.0))
BAR = (13.0, 76.8, 23.0, 78.8)

BAND_PAL = ramp("#3e0935", "#436a90", "#436a90", "#609ccc", "#fffaff")
MAT_PAL = ramp("#3e0935", "#7a5aa8", "#8f6fbf", "#b9a0e0", "#e6d9ef")
STRIPE = ramp("#3e0935", "#e6d9ef", "#efe6f5", "#fffaff", "#ffffff")
WEIGHT_PAL = ramp("#3e0935", "#30092e", "#470d45", "#6a2763", "#a8668a")
BAR_PAL = ramp("#3e0935", "#b7a0c4", "#b7a0c4", "#e6d9ef", "#fffaff")


def _native(cv):
    return og._native(cv.composite())


def _sweatband(image):
    """The pose with a sweatband round its forehead: over the fur between its
    ears, a band in the band's colours with a dark edge above and below."""
    out = image.copy()
    rows = np.zeros((H, W), bool)
    rows[BAND[0]:BAND[1]] = True
    fur = _cream_mask(image) & rows
    # Only the forehead: the fur connected to the middle of the head.
    count, labels = cv2.connectedComponents(fur.astype(np.uint8), connectivity=4)
    middle = labels[(BAND[0] + BAND[1]) // 2, 192]
    forehead = (labels == middle) & (middle > 0)
    # Each row from side to side of the forehead (its few darker fur pixels too): the ears lie over its ends.
    band = np.zeros((H, W), bool)
    for y in range(*BAND):
        xs = np.nonzero(forehead[y])[0]
        if len(xs):
            band[y, xs.min():xs.max() + 1] = True
    band &= (image[:, :, 3] > 0) & ~_outline(image)
    y = np.arange(H)[:, None]
    edge = band & ((y < BAND[0] + BAND_EDGE) | (y >= BAND[1] - BAND_EDGE))
    shine = band & (y >= BAND[0] + BAND_EDGE) & (y < BAND[0] + BAND_EDGE + 3)
    shade = band & (y >= BAND[1] - BAND_EDGE - 3) & (y < BAND[1] - BAND_EDGE)
    out[band] = BAND_PAL["base"]
    out[shine] = BAND_PAL["hi"]
    out[shade] = BAND_PAL["shade"]
    out[edge] = BAND_PAL["ol"]
    return out


def _outline(image):
    rgb = image[:, :, :3].astype(int)
    return (image[:, :, 3] > 0) & (rgb.max(2) < 110)


@lru_cache(maxsize=None)
def pose(name):
    """The authored pose, its pup only, with the sweatband on."""
    return _sweatband(og.dog_of(name))


def pup():
    return pose(SIT)


@lru_cache(maxsize=None)
def mat():
    """A mat on the floor, with a stripe near each end, and the dumbbell on it."""
    cv = Canvas()
    x0, y0, x1, y1 = MAT
    top = rrect(x0, y0, x1, y1, 2.5)
    cv.part("back", top, MAT_PAL, shade=(0, 1), hi=rrect(x0 + 3, y0 + 1, x1 - 3, y0 + 1.6, 0.4))
    for x in (x0 + 6, x1 - 8):
        cv.fill("pet", rrect(x, y0 + 1, x + 1.6, y1 - 1.2, 0) & top, STRIPE["base"])
    bx0, by0, bx1, by1 = BAR
    cv.part("mid", rrect(bx0, by0, bx1, by1, 0.8), BAR_PAL, shade=(0, 1))
    for (wx0, wy0, wx1, wy1) in DUMBBELL:
        cv.part("paws", rrect(wx0, wy0, wx1, wy1, 1.2), WEIGHT_PAL, shade=(1, 1), hi=rrect(wx0 + 1, wy0 + 1, wx0 + 1.8, wy1 - 2, 0))
    return _native(cv)


def scene_parts():
    """Pup, props and props anchor, for original.transition."""
    props = mat()
    x0, _, x1, y1 = bbox(props)
    return pup(), props, ((x0 + x1) / 2, y1)


# --------------------------------------------------------------------------- the loop

# (pose, hop, squash) a frame: three jumping jacks, then a breather.
UP = [(JUMP, 9, 1.03), (JUMP, 18, 1.04), (JUMP, 9, 1.02)]
DOWN = [(SIT, 0, 0.93), (SIT, 0, 0.98)]
STEPS = ([(SIT, 0, 1.0), (SIT, 0, 0.95)] + UP + DOWN + UP + DOWN + UP + DOWN
         + [(SIT, 0, s) for s in (1.0, 1.02, 1.03, 1.01, 0.99, 1.0, 1.0)])
LANDINGS = {5, 10, 15}
# A drop of sweat flies off its head at the top of each jump, and once more as it gets its breath back.
SWEAT = {3: (132, 30), 4: (114, 22), 8: (252, 30), 9: (270, 22), 13: (132, 30), 14: (114, 22),
         18: (246, 74), 19: (248, 84), 20: (250, 96)}


def loop_frame(i):
    i %= og.N_LOOP
    name, hop, sy = STEPS[i]
    pet = og._pose_warp(pose(name), sy=sy, hop=hop)
    fx = []
    if i in LANDINGS:
        fx += og.dust(192, 248, 0.8)
    if i in SWEAT:
        x, y = SWEAT[i]
        fx.append({"k": "drop", "x": x, "y": y})
    return og.frame(pet=pet, back=mat(), fx=og.fx_layer(fx))


assert len(STEPS) == og.N_LOOP, len(STEPS)


# --------------------------------------------------------------------------- a cup, while it works out

def water(cup_style):
    """The cup slides in from the right and lands beside the mat, to wait for after the workout."""
    cup = og._cup_of(f"water_work_{cup_style}")
    frames = [loop_frame(i) for i in range(3)]
    for k, (dx, dy) in enumerate(((90, -6), (58, -12), (30, -12), (10, -6), (0, 0))):
        f = loop_frame(3 + k)
        f["front"] = over(f["front"], warp(cup, dx=dx, dy=dy))
        if k == 4:
            f["fx"] = over(f["fx"], og.fx_layer([{"k": "sparkle_s", "x": 360, "y": 200}, {"k": "sparkle", "x": 330, "y": 170}]))
        frames.append(f)
    for i in range(8, og.N_INTERACTION):
        f = loop_frame(i)
        f["front"] = over(f["front"], cup)
        frames.append(f)
    assert len(frames) == og.N_INTERACTION, len(frames)
    return frames


def preview(path):
    """Every loop frame, side by side, on a light background (for a look while drawing)."""
    from PIL import Image
    frames = [og.composite(loop_frame(i)) for i in range(og.N_LOOP)]
    sheet = Image.new("RGBA", (W * 6, H * 4), (236, 240, 248, 255))
    for i, f in enumerate(frames):
        sheet.alpha_composite(Image.fromarray(f), ((i % 6) * W, (i // 6) * H))
    sheet.save(path)


if __name__ == "__main__":
    import sys
    preview(sys.argv[1])
