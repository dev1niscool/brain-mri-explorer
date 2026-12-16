"""Decode the indexed mesh shared by the web viewer and Blender."""

import gzip
import struct
import numpy as np


def decode(path, annotated=False):
    """Read a single display mesh, in the viewer's RAS coordinates."""
    data = gzip.decompress(path.read_bytes())
    marker, count, _, nv, nf, fields = struct.unpack_from("<4s5I", data)
    if marker != b"MRI1" or count != 1 or fields != int(annotated):
        raise ValueError("Expected a single mesh with vertex lighting")
    vertices = np.frombuffer(data, "<i2", 3 * nv, 24).reshape(3, nv)
    vertices = np.cumsum(vertices, axis=1).T / 128.0
    visibility = np.frombuffer(data, "u1", nv, 24 + 6 * nv).astype("f4") / 255
    # Zigzag-encoded differences between successive indices. Each integer
    # occupies one to three bytes and the last byte has a clear high bit.
    packed = np.frombuffer(data, "u1", offset=24 + (7 + fields) * nv)
    ends = np.flatnonzero(packed < 128)
    starts = np.r_[0, ends[:-1] + 1]
    if len(starts) != 3 * nf or ends[-1] + 1 != len(packed) or np.max(ends - starts) > 2:
        raise ValueError("Unexpected face data")
    values = (packed[starts] & 127).astype("i4")
    for level in (1, 2):
        longer = ends - starts >= level
        bits = packed[starts[longer] + level].astype("i4") & 127
        values[longer] |= bits << (7 * level)
    faces = np.cumsum((values >> 1) ^ -(values & 1)).reshape(-1, 3)
    if faces.max() >= nv or faces.min() < 0:
        raise ValueError("Invalid vertex index")
    return vertices, faces, visibility
