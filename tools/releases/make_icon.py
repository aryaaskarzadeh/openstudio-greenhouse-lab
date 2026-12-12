"""Make the Windows app icon from the brand tile: brand/logo-512.png -> brand/greenhouse-lab.ico.

  python tools/releases/make_icon.py [--out brand/greenhouse-lab.ico] [--source brand/logo-512.png]

Standard library only. The icon holds PNG images at 16, 32, 48, 64, 128 and 256 px (Windows Vista and later).
The output is deterministic, so the release build can regenerate it and get the same bytes.
"""
import argparse
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SIZES = (16, 32, 48, 64, 128, 256)


def decode_png(data):
    """Rows of RGBA bytes from an 8-bit, non-interlaced RGBA PNG."""
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise SystemExit("not a PNG file")
    pos, idat, header = 8, [], None
    while pos < len(data):
        length, kind = struct.unpack(">I4s", data[pos:pos + 8])
        body = data[pos + 8:pos + 8 + length]
        if kind == b"IHDR":
            header = struct.unpack(">IIBBBBB", body)
        elif kind == b"IDAT":
            idat.append(body)
        pos += 12 + length
    width, height, depth, color, _, _, interlace = header
    if (depth, color, interlace) != (8, 6, 0):
        raise SystemExit("the source must be an 8-bit RGBA PNG without interlacing")
    raw = zlib.decompress(b"".join(idat))
    stride, rows, previous = width * 4, [], bytearray(width * 4)
    for y in range(height):
        kind = raw[y * (stride + 1)]
        line = bytearray(raw[y * (stride + 1) + 1:(y + 1) * (stride + 1)])
        for i in range(stride):
            a = line[i - 4] if i >= 4 else 0
            b = previous[i]
            c = previous[i - 4] if i >= 4 else 0
            if kind == 1:
                line[i] = (line[i] + a) & 255
            elif kind == 2:
                line[i] = (line[i] + b) & 255
            elif kind == 3:
                line[i] = (line[i] + (a + b) // 2) & 255
            elif kind == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[i] = (line[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
            elif kind:
                raise SystemExit("bad PNG filter")
        rows.append(line)
        previous = line
    return width, height, rows


def weights(source, target):
    """For each target pixel, the (source index, share) pairs of a box filter."""
    scale, table = source / target, []
    for t in range(target):
        low, high = t * scale, (t + 1) * scale
        pairs, i = [], int(low)
        while i < high and i < source:
            share = min(high, i + 1) - max(low, i)
            if share > 1e-9:
                pairs.append((i, share / scale))
            i += 1
        table.append(pairs)
    return table


def resample(rows, width, height, size):
    """Box-filter the image to size x size, averaging in premultiplied alpha so edges stay clean."""
    columns = weights(width, size)
    horizontal = []
    for line in rows:
        out = []
        for pairs in columns:
            r = g = b = a = 0.0
            for i, w in pairs:
                alpha = line[i * 4 + 3] / 255.0
                r += line[i * 4] * alpha * w
                g += line[i * 4 + 1] * alpha * w
                b += line[i * 4 + 2] * alpha * w
                a += alpha * w
            out.append((r, g, b, a))
        horizontal.append(out)
    result = []
    for pairs in weights(height, size):
        line = bytearray()
        for x in range(size):
            r = g = b = a = 0.0
            for j, w in pairs:
                pr, pg, pb, pa = horizontal[j][x]
                r += pr * w
                g += pg * w
                b += pb * w
                a += pa * w
            if a > 1e-6:
                line += bytes((min(255, round(r / a)), min(255, round(g / a)), min(255, round(b / a)), min(255, round(a * 255))))
            else:
                line += b"\0\0\0\0"
        result.append(line)
    return result


def encode_png(rows, size):
    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))
    raw = b"".join(b"\0" + bytes(line) for line in rows)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def build_ico(pngs):
    head = struct.pack("<HHH", 0, 1, len(pngs))
    offset = 6 + 16 * len(pngs)
    entries, blobs = b"", b""
    for size, png in pngs:
        entries += struct.pack("<BBBBHHII", size % 256, size % 256, 0, 0, 1, 32, len(png), offset + len(blobs))
        blobs += png
    return head + entries + blobs


def main():
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("--source", default=str(ROOT / "brand/logo-512.png"))
    p.add_argument("--out", default=str(ROOT / "brand/greenhouse-lab.ico"))
    args = p.parse_args()
    width, height, rows = decode_png(Path(args.source).read_bytes())
    pngs = [(size, encode_png(resample(rows, width, height, size), size)) for size in SIZES]
    Path(args.out).write_bytes(build_ico(pngs))
    print(f"wrote {args.out} ({', '.join(str(s) for s in SIZES)} px)")


if __name__ == "__main__":
    main()
