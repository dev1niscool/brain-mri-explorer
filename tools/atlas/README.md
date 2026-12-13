# Building the 3D atlas

The site reads cached files from [public/data/atlas](../../public/data/atlas/). These offline steps rebuild the geometry, section mask, miniature printer and portable models. The small illustrated navigation images are separate assets. The browser does not need Python, a compiler or the segmentation weights.

## Inputs and setup

Start in the repository root on Linux. Set `work` to a fresh absolute directory outside the checkout. Put the [SynthSeg-robust 2.0 weights](../research/README.md#how-to-reproduce-the-analysis) there as `robust.h5`. Follow the upstream terms. The inference script checks the weight file’s SHA-256 digest and reads the numerical arrays with h5py. The cohort tables are unnecessary for this build.

Use Python 3.12 with NumPy, SciPy, PyTorch, h5py, VTK, trimesh, PyMeshLab and Pillow with WebP support. The portable model step also uses `usd-core` with `UsdValidation` (tested with 26.11). The two C++17 helpers run on the CPU. Compile them beside the **copied** scripts because the loaders resolve the shared libraries relative to the script directory.

```sh
mkdir -p "$work/bin" "$work/out"
cp tools/atlas/*.py tools/atlas/*.cpp "$work/bin/"
c++ -std=c++17 -O3 -fPIC -shared "$work/bin/visibility.cpp" -o "$work/bin/visibility.so"
c++ -std=c++17 -O3 -fPIC -shared "$work/bin/bands.cpp" -o "$work/bin/bands.so"
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=3 VTK_SMP_MAX_THREADS=3
python -B tools/research/measure_robust.py public/data "$work/robust.h5" "$work" t1 t2 sag cor flair
python -B "$work/bin/build_atlas.py" public/data "$work" "$work/out"
python -B "$work/bin/section_mask.py" public/data "$work" "$work/out"
python -B "$work/bin/printer.py" "$work" "$work/out"
python -B "$work/bin/spatial.py" "$work/out/surface.bin.gz" "$work/models"
```

The inference step processes each acquisition separately. If the three research runs already exist in the same directory, only `cor flair` are additional inputs. Reuse label arrays only when the source data, cropping, channel order and preprocessing match. To regenerate just the portable files from the published shell, run `python -B tools/atlas/spatial.py public/data/atlas/surface.bin.gz "$work/models"`.

## From native slices to a surface

1. **Segment.** The local PyTorch implementation reads the public 8-bit volumes listed in [linked-series.json](../../public/data/linked-series.json). It resamples to 1 mm, normalizes intensities and runs coarse labeling, denoising and refinement. The intermediate labels are channel indices. The implementation has not been validated as equivalent to the official SynthSeg command line.
2. **Align.** `atlas_inputs.py` maps voxel centers into the axial T1 frame. A rigid fit compares tissue boundaries and gives the gray and white matter interface additional weight. It uses 40,000 sampled points for optimization and 24,000 for the held-out check. A fit that increases the held-out cost is discarded. T2 stays on its shared native grid with T1. The other acquisitions can still differ locally.
3. **Combine.** The masks exclude background, ventricular fluid and other CSF. A weighted sum gives sagittal T1 26%, coronal FLAIR 24%, axial T1 23%, axial T2 15% and axial FLAIR 12%. These are display choices that balance viewing directions. The code applies Gaussian smoothing with a 0.65 mm standard deviation, thresholds at 0.5, retains the main component and fills enclosed holes.
4. **Extract.** VTK extracts a surface at 0.5, smooths it and reduces the triangle count. The main connected shell is rounded to a 1/128 mm coordinate grid and checked for closure, winding, manifold topology, duplicate coordinates and self-intersections. The released shell has 155,822 triangles. The coordinate precision describes file storage. It cannot overcome 5 mm slice thickness and the gaps between slices.
5. **Measure edge spread.** For each mask, find its interior boundary voxels using six-neighbor erosion. Sample the distance to that boundary at each shell vertex by trilinear interpolation. Keep the largest of the five distances, stored in steps of 1/32 mm with a ceiling of 255/32 mm. The median is about 1.2 mm and the 95th percentile about 2.2 mm. This checks agreement among related estimates. It cannot establish anatomical accuracy.

## Outputs and verification

| Output | Interpretation |
| --- | --- |
| `surface.bin.gz` | The five-series outer shell, baked visibility for shading and the edge spread field. |
| `print.bin.gz` | A display copy of the separate Brain2Print mesh transformed into the atlas frame. Print lab uses the saved STL for that model. |
| `inner.bin.gz`, `outer.bin.gz` | Simplified axial T1 label surfaces for 17 named regions. Small disconnected pieces may be omitted. The separate extra-ventricular CSF record has no solid mesh. Quantities come from the [research atlas](../../public/data/research/atlas.json). |
| `sections.bin.gz` | A 29 × 512 × 512 byte mask in axial slice, row, column order. VTK samples the shell at acquired voxel centers. A Dice check against the existing T1 overlay guards against misalignment before each 2D section’s enclosed openings are filled. |
| `printer.webp` | A sheet of 48 horizontal bands rendered from the same shell. If the mesh changes, update the nozzle path and spacing in [printer.js](../../printer.js) from the script’s output. |
| `surface.glb`, `surface.usdz` | The same vertices and triangles in a Y-up frame, rotated for presentation, translated onto the ground plane and converted to meters. The materials approximate the viewer’s pink shading. |

Keep weights, intermediate arrays, shared libraries and diagnostic images in the working directory. Review the fit logs, mesh checks, section counts and both portable models before replacing generated assets in `public/data/atlas` and `public/models`. The released section mask intersects 22 axial levels. Check the cutaway against the native images, compare the region overlays and run `python -B tools/research/verify.py` to check the separate research dataset. Shape changes also require checking the size labels, edge summary, thumbnails, opening film, AR preview and share image for consistency.
