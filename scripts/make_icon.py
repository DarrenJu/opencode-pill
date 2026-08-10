#!/usr/bin/env python3
"""Generate opencode-pill app icon (1024x1024 PNG).

Dark rounded-square background with a glowing cyan status dot.
Pure stdlib (zlib + struct), no Pillow needed.
"""

import zlib
import struct
import math
import os

SIZE = 1024
OUT = os.path.join(os.path.dirname(__file__), "..", "build", "icon-1024.png")

# Colors (R,G,B)
BG_TOP = (34, 38, 48)
BG_BOTTOM = (22, 24, 30)
DOT = (79, 209, 255)
DOT_GLOW = (79, 209, 255)


def lerp(a, b, t):
    return a + (b - a) * t


def write_png(path, width, height, pixels):
    """pixels: bytes-like RGBA row-major."""
    raw = bytearray()
    stride = width * 4
    for y in range(height):
        raw.append(0)  # filter type 0 (None) per scanline
        raw.extend(pixels[y * stride:(y + 1) * stride])

    def chunk(ctype, data):
        c = ctype + data
        crc = zlib.crc32(c) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + c + struct.pack(">I", crc)

    sig = b"\x89PNG\r\n\x1a\n"
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)  # 8-bit RGBA
    idat = zlib.compress(bytes(raw), 9)
    with open(path, "wb") as f:
        f.write(sig)
        f.write(chunk(b"IHDR", ihdr))
        f.write(chunk(b"IDAT", idat))
        f.write(chunk(b"IEND", b""))


def main():
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    cx = cy = SIZE / 2
    corner_radius = SIZE * 0.22
    buf = bytearray(SIZE * SIZE * 4)

    # Dot geometry
    dot_r = SIZE * 0.24
    glow_r = SIZE * 0.42

    for y in range(SIZE):
        for x in range(SIZE):
            i = (y * SIZE + x) * 4
            # rounded square mask
            dx = min(max(x - corner_radius, 0), max(SIZE - corner_radius - x, 0))
            # distance to nearest corner center for rounding
            # simpler: rounded rect using distance field
            rx = corner_radius
            qx = abs(x + 0.5 - cx) - (SIZE / 2 - rx)
            qy = abs(y + 0.5 - cy) - (SIZE / 2 - rx)
            outside_ring = math.hypot(max(qx, 0), max(qy, 0))
            if outside_ring > rx:
                buf[i+3] = 0
                continue

            # vertical gradient background
            t = y / SIZE
            r = lerp(BG_TOP[0], BG_BOTTOM[0], t)
            g = lerp(BG_TOP[1], BG_BOTTOM[1], t)
            b = lerp(BG_TOP[2], BG_BOTTOM[2], t)

            # glow (radial, additive)
            d = math.hypot(x + 0.5 - cx, y + 0.5 - cy)
            if d < glow_r:
                gt = 1.0 - (d / glow_r)
                glow_a = gt ** 2 * 0.35
                r = lerp(r, DOT_GLOW[0], glow_a)
                g = lerp(g, DOT_GLOW[1], glow_a)
                b = lerp(b, DOT_GLOW[2], glow_a)

            # dot with soft edge
            if d < dot_r + 4:
                edge = max(0.0, min(1.0, (dot_r + 4 - d) / 8))
                # slight gradient on dot (lighter center)
                shade = 1.0 - 0.18 * (d / dot_r)
                r = lerp(r, DOT[0] * shade, edge)
                g = lerp(g, DOT[1] * shade, edge)
                b = lerp(b, DOT[2] * shade, edge)

            buf[i] = max(0, min(255, int(r)))
            buf[i+1] = max(0, min(255, int(g)))
            buf[i+2] = max(0, min(255, int(b)))
            buf[i+3] = 255

    write_png(OUT, SIZE, SIZE, buf)
    print("wrote", OUT)


if __name__ == "__main__":
    main()
