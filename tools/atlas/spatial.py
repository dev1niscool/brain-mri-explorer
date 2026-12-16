"""Create portable, full-scale models from the atlas or skull display surface.

All geometry is read back from the display payload. The only texture is a
one-dimensional material ramp indexed by the shell's baked occlusion.
"""
import argparse
import gzip
import json
from pathlib import Path
import struct
from tempfile import TemporaryDirectory
import zipfile

import numpy as np
from PIL import Image


def surface(path, skull=False):
    buf = gzip.decompress(path.read_bytes())
    marker, parts, _, n, count, fields = struct.unpack_from('<6I', buf)
    assert marker == 0x3149524D and parts == 1 and fields == (0 if skull else 1)
    q = np.frombuffer(buf, '<i2', 3*n, 24).reshape(3, n)
    vertices = np.cumsum(q, axis=1).T / 128.0
    ambient = np.frombuffer(buf, 'u1', n, 24+6*n)
    offset = 24 + (7+fields)*n
    indices = np.empty(count*3, dtype='<u4')
    point = 0
    for i in range(indices.size):
        value = buf[offset]
        offset += 1
        if value >= 128:
            value = (value & 127) | buf[offset] << 7
            offset += 1
            if value >= 16384:
                value = (value & 16383) | buf[offset] << 14
                offset += 1
        point += (value >> 1) ^ -(value & 1)
        assert 0 <= point < n
        indices[i] = point
    assert offset == len(buf)
    faces = indices.reshape(-1, 3)
    # The camera looks along -Z. Rotate the anatomical axes as a rigid body
    # so that superior points up and the initial view is left-oblique.
    a = np.deg2rad(47 if skull else 27)
    rot = np.array([[-np.sin(a), -np.cos(a), 0], [0, 0, 1],
                    [-np.cos(a), np.sin(a), 0]])
    assert np.isclose(np.linalg.det(rot), 1)
    bounds = np.ptp(vertices, axis=0)
    xyz = vertices @ rot.T
    xyz -= (xyz.max(axis=0)+xyz.min(axis=0))*.5
    xyz[:, 1] -= xyz[:, 1].min()
    # Both containers use one metre as the unit. Place the lowest vertex at 0.
    xyz = np.ascontiguousarray(xyz/1000.0, dtype='<f4')
    triangles = xyz.astype('f8')[faces]
    a, b, c = triangles.transpose(1, 0, 2)
    weighted = np.cross(b-a, c-a)
    assert np.sum(a*weighted) > 0
    normals = np.zeros_like(xyz, dtype='f8')
    for column in faces.T:
        np.add.at(normals, column, weighted)
    normals /= np.linalg.norm(normals, axis=1, keepdims=True)
    assert np.isfinite(normals).all()
    print(f'{count:,} triangles. Original axes in mm {bounds.round(3)}')
    return xyz, normals.astype('<f4'), faces, ambient


def colors(finish):
    # sRGB from warm, shaded folds to softly lit pink.
    t = np.clip(np.arange(256)/245, 0, 1)[:, None]**.82
    lo, hi = np.array([161, 62, 91]), np.array([255, 172, 177])
    if finish == 'Ivory':
        lo, hi = np.array([91, 74, 70]), np.array([238, 221, 199])
    return np.round(lo+t*(hi-lo)).astype('u1')


def glb(dest, xyz, normals, faces, ambient, finish='Rose'):
    rgb = colors(finish)[ambient] / 255
    linear = np.where(rgb <= .04045, rgb/12.92, ((rgb+.055)/1.055)**2.4)
    rgba = np.full((len(xyz), 4), 255, dtype='u1')
    rgba[:, :3] = np.round(linear*255)
    arrays = [xyz, normals, rgba, faces]
    data = b''.join(a.tobytes() for a in arrays)
    cursor = 0
    views = []
    for n, array in enumerate(arrays):
        views.append(dict(buffer=0, byteOffset=cursor, byteLength=array.nbytes,
                          target=34963 if n == 3 else 34962))
        cursor += array.nbytes
    n = len(xyz)
    composition = {
        'asset': {'version': '2.0'},
        'scene': 0,
        'scenes': [{'nodes': [0]}],
        'nodes': [{'name': 'Surface', 'mesh': 0}],
        'meshes': [{'primitives': [{
            'attributes': {'POSITION': 0, 'NORMAL': 1, 'COLOR_0': 2},
            'indices': 3, 'material': 0}]}],
        'materials': [{'name': finish, 'pbrMetallicRoughness': {
            'metallicFactor': 0, 'roughnessFactor': .62}}],
        'accessors': [
            dict(bufferView=0, componentType=5126, type='VEC3', count=n,
                 min=xyz.min(axis=0).tolist(), max=xyz.max(axis=0).tolist()),
            dict(bufferView=1, componentType=5126, type='VEC3', count=n),
            dict(bufferView=2, componentType=5121, type='VEC4', count=n, normalized=True),
            dict(bufferView=3, componentType=5125, type='SCALAR', count=faces.size)],
        'bufferViews': views,
        'buffers': [{'byteLength': len(data)}]
    }
    meta = json.dumps(composition, separators=(',', ':')).encode('utf8')
    meta += b' '*(-len(meta) % 4)
    assert len(data) % 4 == 0
    with dest.open('wb') as out:
        out.write(struct.pack('<4s4I', b'glTF', 2, 28+len(meta)+len(data),
                              len(meta), 0x4E4F534A))
        out.write(meta)
        out.write(struct.pack('<II', len(data), 0x004E4942))
        out.write(data)


def usdz(dest, tmp, xyz, normals, faces, ambient, finish='Rose'):
    from pxr import Gf, Sdf, Usd, UsdGeom, UsdShade, Vt

    layer, ramp = tmp/'model.usdc', tmp/(finish.lower()+'.png')
    material_path = '/Surface/'+finish
    Image.fromarray(np.tile(colors(finish)[None, :, :], (8, 1, 1))).save(ramp)
    stage = Usd.Stage.CreateNew(str(layer))
    UsdGeom.SetStageUpAxis(stage, UsdGeom.Tokens.y)
    UsdGeom.SetStageMetersPerUnit(stage, 1)
    base = UsdGeom.Xform.Define(stage, '/Surface')
    stage.SetDefaultPrim(base.GetPrim())
    mesh = UsdGeom.Mesh.Define(stage, '/Surface/Shell')
    mesh.CreateSubdivisionSchemeAttr('none')
    mesh.CreatePointsAttr(Vt.Vec3fArray.FromNumpy(xyz))
    mesh.CreateFaceVertexCountsAttr(Vt.IntArray.FromNumpy(np.full(len(faces), 3, 'i4')))
    mesh.CreateFaceVertexIndicesAttr(Vt.IntArray.FromNumpy(faces.ravel().astype('i4')))
    mesh.CreateNormalsAttr(Vt.Vec3fArray.FromNumpy(normals))
    mesh.SetNormalsInterpolation('vertex')
    mesh.CreateExtentAttr([Gf.Vec3f(*v.tolist()) for v in [xyz.min(0), xyz.max(0)]])
    # Constant fallback pigment for display-only readers.
    fallback = (.87, .74, .57) if finish == 'Ivory' else (.96, .38, .40)
    mesh.CreateDisplayColorPrimvar('constant').Set([Gf.Vec3f(*fallback)])
    names = Sdf.ValueTypeNames
    coords = UsdGeom.PrimvarsAPI(mesh).CreatePrimvar('st', names.TexCoord2fArray, 'vertex')
    uv = np.full((len(xyz), 2), .5, dtype='f4')
    uv[:, 0] = (ambient.astype('f4')+.5)/256
    coords.Set(Vt.Vec2fArray.FromNumpy(uv))
    material = UsdShade.Material.Define(stage, material_path)
    surface = UsdShade.Shader.Define(stage, material_path+'/Finish')
    surface.CreateIdAttr('UsdPreviewSurface')
    surface.CreateInput('roughness', names.Float).Set(.62)
    surface.CreateInput('metallic', names.Float).Set(0)
    terminal = surface.CreateOutput('surface', names.Token)
    material.CreateSurfaceOutput().ConnectToSource(terminal)
    st = UsdShade.Shader.Define(stage, material_path+'/Coordinates')
    st.CreateIdAttr('UsdPrimvarReader_float2')
    st.CreateInput('varname', names.String).Set('st')
    image = UsdShade.Shader.Define(stage, material_path+'/Color')
    image.CreateIdAttr('UsdUVTexture')
    image.CreateInput('file', names.Asset).Set(Sdf.AssetPath(ramp.name))
    image.CreateInput('sourceColorSpace', names.Token).Set('sRGB')
    image.CreateInput('wrapS', names.Token).Set('clamp')
    image.CreateInput('wrapT', names.Token).Set('clamp')
    image.CreateInput('st', names.Float2).ConnectToSource(st.CreateOutput('result', names.Float2))
    diffuse = surface.CreateInput('diffuseColor', names.Color3f)
    diffuse.ConnectToSource(image.CreateOutput('rgb', names.Float3))
    UsdShade.MaterialBindingAPI.Apply(mesh.GetPrim()).Bind(material)
    stage.GetRootLayer().Save()
    writer = Sdf.ZipFileWriter.CreateNew(str(dest))
    for entry in [layer, ramp]:
        writer.AddFile(str(entry), entry.name)
    assert writer.Save()
    # Retain USDZ alignment, but give the ZIP headers a fixed DOS epoch so
    # the archive carries no local build times.
    raw = bytearray(dest.read_bytes())
    with zipfile.ZipFile(dest) as archive:
        cursor = archive.start_dir
        for item in archive.infolist():
            struct.pack_into('<HH', raw, item.header_offset+10, 0, 33)
            assert raw[cursor:cursor+4] == bytes((80, 75, 1, 2))
            struct.pack_into('<HH', raw, cursor+12, 0, 33)
            cursor += 46 + sum(struct.unpack_from('<HHH', raw, cursor+28))
    dest.write_bytes(raw)


def validate(path, xyz, normals, faces, ambient, finish='Rose'):
    from pxr import Usd, UsdGeom, UsdValidation
    with zipfile.ZipFile(path) as package, path.open('rb') as src:
        assert package.namelist() == ['model.usdc', finish.lower()+'.png']
        for entry in package.infolist():
            src.seek(entry.header_offset+26)
            name, padding = struct.unpack('<HH', src.read(4))
            assert (entry.header_offset+30+name+padding) % 64 == 0
            assert entry.compress_type == zipfile.ZIP_STORED
    stage = Usd.Stage.Open(str(path))
    assert UsdGeom.GetStageMetersPerUnit(stage) == 1
    shell = UsdGeom.Mesh.Get(stage, '/Surface/Shell')
    assert np.array_equal(shell.GetPointsAttr().Get(), xyz)
    assert np.array_equal(shell.GetFaceVertexIndicesAttr().Get(), faces.ravel())
    assert np.array_equal(shell.GetNormalsAttr().Get(), normals)
    check = UsdValidation.ValidationRegistry().GetOrLoadAllValidators()
    problems = UsdValidation.ValidationContext(check).Validate(stage)
    for problem in problems:
        print(problem.GetErrorAsString())
    assert not problems, 'USD validation issues'


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('source', type=Path, help='surface.bin.gz or skull.bin.gz')
    cli.add_argument('--skull', action='store_true', help='Use the skull layout, finish and orientation')
    cli.add_argument('destination', type=Path)
    args = cli.parse_args()
    dest = args.destination
    dest.mkdir(parents=True, exist_ok=True)
    name, finish = ('skull', 'Ivory') if args.skull else ('surface', 'Rose')
    model = surface(args.source, args.skull)
    glb(dest/(name+'.glb'), *model, finish=finish)
    with TemporaryDirectory() as work:
        usdz(dest/(name+'.usdz'), Path(work).resolve(), *model, finish=finish)
    validate(dest/(name+'.usdz'), *model, finish=finish)


if __name__ == '__main__':
    main()
