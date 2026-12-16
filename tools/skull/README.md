# From MRI to the Skull viewer

The viewer shows a **template-assisted estimate** of the cranium and upper face. It is a visual aid. Its small apertures, bony walls, thicknesses and distances are unsuitable for clinical use, manufacturing a fitted device or deciding whether a bone is intact.

All inputs are already part of the public viewer. The browser downloads the [compressed surface](../../public/data/skull/skull.bin.gz) on demand. The same triangles drive the rendered portraits, section outlines, GLB and USDZ. The browser does not run segmentation or send image data to another service.

## How the estimate works

1. **Align.** Resample the axial T1, sagittal T1 and axial T2 display images into the labeled atlas frame. Use the published sagittal registration. The native axial sections are 5 mm thick with centers about 6.5 mm apart. Interpolation changes the grid without creating new observations.
2. **Fit twice.** Combine the two T1 stacks once by iterative back-projection and once by preserving detail across the two planes. Pair each with the aligned T2. Run [SimNIBS CHARM](https://github.com/simnibs/simnibs) separately on the 1 mm and 1.25 mm inputs. Both fits use the same underlying scans.
3. **Combine.** Resample the native compact and spongy bone classifications from each fit onto a common 0.8 mm working grid. Separately, use the nonlinear registration to evaluate the corresponding template fields there. Average each pair. The template weight ranges from 55% to 86%, greatest near thin walls in the front and sides of the face. These weights are modeling choices. The fields are not calibrated confidence scores.
4. **Build.** The output is cropped above the lower jaw and below the upper part of the face. The lower edge is a modeling boundary. Small gaps in the upper shell and near the orbits and nose are reduced with local closing. This can suppress true fine passages as well as breaks in labels. Smooth the upper dome more than the facial bones, retain the main component, reduce the mesh and check the quantized triangles for intersections.
5. **Fit the inner surface.** Use the [Five Scans surface](../../public/data/atlas/surface.bin.gz) as a soft constraint at overlaps. The adjustment moves nearby skull vertices along a smoothed distance gradient, with shorter steps near distorted or crossing faces. The brain mesh stays fixed. Small gaps and overlaps can remain. This step does not measure the space between the brain and bone.
6. **Light and display.** Bake visibility along 144 directions. The warm material, blue reflections and translucent glass are rendering choices. The gold cross-section comes from intersecting triangles with a plane through native pixel centers. It is a projection of the estimate onto the image.

## Crown profiles

The [profile renderer](../../skull-profile.js) uses the same reference as the [top-view comparison](../research/build_top_view_geometry.py). It takes the median of the three brain-based reflection plane fits in the public research data. It projects the sagittal series' forward direction onto that plane, then normalizes the three local axes. A different reference plane can shift the measured differences.

Front and back sections lie 45 mm on either side of the center. The middle section passes through it. Each measurement runs from the estimated midline to the outermost triangle crossing at a fixed elevation of 30 mm above that reference center. The line and the reflected curve use the same scale. The nearby MRI link shows axial slice 21. That image has a slightly different tilt from the measurement plane. The MRI toggle reads the existing coronal FLAIR volume on demand. It selects the nearest acquired plane at the center of each measurement line, with slice numbers 23, 16 and 9 from front to back. The renderer maps vertex positions into the registered native grid before tracing the outline. No measurement is copied from the idealized plane onto a different slice. The FLAIR series was not an input to either CHARM fit. It is another view of the anatomy and cannot verify a bone edge by itself.

## Rebuild in a separate directory

These scripts target the supplied display grids and the CHARM atlas shipped with SimNIBS 4.6.0. The crop, landmarks and tolerances are specific to this model. Keep all intermediate NIfTI images, segmentation folders, logs and Blender files outside the repository. Start from the repository root.

- The segmentation environment used Python 3.11, SimNIBS 4.6.0, SAMSEG 0.5a0, NiBabel 5.3.3, NumPy and SciPy. In the shell snippets, `segpython` is a Python executable with these packages and `charm` is the corresponding CLI.
- Surface generation used Python 3.12, NumPy 2.3.5, SciPy 1.17.0, VTK 9.3.1 and PyMeshLab 2025.7.post1. Use this interpreter for `python` and install Pillow and usd-core 26.11 for the portable exports.
- The portraits use Blender's `bpy` 5.2.5 Python package, NumPy and FFmpeg with libwebp. Use that interpreter for `artpython`. Node.js is used for the browser-side geometry tests.

```bash
repo="$PWD"
work="$(mktemp -d)"
mkdir -p "$work/bin" "$work/model" "$work/assets"
cp tools/atlas/{atlas_inputs.py,atlas_mesh.py,visibility.cpp,spatial.py} "$work/bin/"
cp tools/skull/*.py "$work/bin/"
cd "$work"
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=3 VTK_SMP_MAX_THREADS=3
c++ -std=c++17 -O3 -fPIC -shared bin/visibility.cpp -o bin/visibility.so
data="$repo/public/data"
python -B bin/frame.py "$data"
```

Run the next block with the segmentation tools available. The two fits can run sequentially. The scripts use each fitted volume's initial high-resolution atlas labels, before CHARM's optional tissue cleanup for field simulation. Here `--source raw` selects those segmentation labels. No scanner file is used.

```sh
segpython="${segpython:-python}"
ini=$("$segpython" -c 'import importlib.util as u, pathlib as p; print(p.Path(u.find_spec("simnibs").origin).with_name("charm.ini"))')
sed 's/^threads = .*/threads = 3/' "$ini" >vault.ini
sed -e 's/^threads = .*/threads = 2/' -e 's/^downsampling_targets = .*/downsampling_targets = [2.5,1.25]/' "$ini" >blend.ini
for fit in vault blend
do
  "$segpython" -B bin/inputs.py "$data" "$fit" --method "$fit"
  charm "$fit" "$fit/t1.nii.gz" "$fit/t2.nii.gz" --noneck --initatlas --segment --usesettings "$fit.ini"
  "$segpython" -B bin/extract.py "m2m_$fit" "$fit-labels.npz" --source raw
  "$segpython" -B bin/warp.py "m2m_$fit" "$fit-prior.npz"
done
```

For the original fit, the alignment was available at full floating-point precision. The public version uses the rounded transform in `atlas/sagittal.json`. Last-bit differences in resampling, optimizer convergence, numerical libraries and decimation can change a rebuilt surface. The released mesh is the reference for the published measurements.

```sh
python -B bin/consensus.py blend-labels.npz vault-labels.npz labels.npz
python -B bin/consensus.py blend-prior.npz vault-prior.npz prior.npz
python -B bin/distance_field.py "$data/atlas/surface.bin.gz" brain.npz
python -B bin/meshes.py prior.npz assets --labels labels.npz --brain brain.npz
node "$repo/tools/skull/test-mesh.mjs" assets/skull.bin.gz
python -B bin/spatial.py --skull assets/skull.bin.gz model
artpython="${artpython:-python}"
"$artpython" -B bin/portrait.py assets/skull.bin.gz --out portraits --size 1280 --samples 32 --threads 3
for img in portraits/*.png
do
  ffmpeg -hide_banner -loglevel error -y -i "$img" -map_metadata -1 -c:v libwebp -compression_level 6 -quality 90 -pix_fmt yuva420p "assets/$(basename "$img" .png).webp"
done
cd "$repo"
node tools/skull/test-skull.mjs
node tools/skull/test-mesh.mjs
```

The tests check all 29 axial positions, the closed and consistently oriented mesh, preset framing, the location of each guided marker, selected surface crossings and the numbers displayed in the crown comparison. Passing verifies the software and geometry only. Review the rendered sections alongside the MRI before replacing assets or changing landmark coordinates.

## Further reading

- [Whole-head segmentation with CHARM](https://pubmed.ncbi.nlm.nih.gov/32534963/)
- [Why the skull is difficult to segment in routine MR images](https://pubmed.ncbi.nlm.nih.gov/40670405/)
- [Anatomy of the orbit and skull base](https://pubmed.ncbi.nlm.nih.gov/40962567/)
