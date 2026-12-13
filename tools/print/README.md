# Five Scans print files

The [collection](../../public/data/five-scans/collection.zip) has nine unscaled binary STLs and a printable [guide](../../public/data/five-scans/guide.pdf). All files are in millimeters. The brain, four stands, two flat pieces and two medial pieces have separate files. The guide describes how to seat the model. The website scales both parts together when it builds a pair.

## Rebuild the print pieces

Start at the repository root with a new output folder outside the checkout. Set `work` to that folder. Use a recent Node.js version with native ES modules. The Python scripts use NumPy, SciPy, trimesh, manifold3d, Shapely with constrained Delaunay triangulation, PyMeshLab, FontTools and Brotli.

```sh
node tools/print/parts.mjs "$work"
python -B tools/print/stands.py "$work"
python -B tools/print/split_print.py "$work"
python -B tools/print/check_parts.py "$work"
python -B tools/print/type_tiles.py public/fonts/spacegrotesk.woff2 "$work/type.json"
python -B tools/print/check_tiles.py "$work/type.json"
gzip -cn -9 "$work/type.json" > "$work/relief.json.gz"
```

The exported brain is the same indexed Five Scans surface used by Print lab. The two medial pieces come from separate atlas meshes. The collection contains both with `medial-` prefixes. The files delivered as stand and flat-piece downloads in [five-scans](../../public/data/five-scans/) omit the `five-scans-` prefix. The manifest records each stand's dimensions, support height above the table and forward mark.

* Each support samples the first intersection from below at four spaced contact zones. Triangle clearance checks are taken against the original shell as it descends vertically. The central tip remains clear. Support positions enclose both the estimated solid and uniform shell centers of mass. Slicer settings, materials and post-processing can change balance and fit.
* A single sagittal plane 69/256 mm to the right of the aligned reference origin produces two connected, nearly equal solids. The plane at zero would create small islands. The files are rotated to put the two matching faces on the bed without reflection.
* The front of Strata is a 104 × 20 mm inclined panel. To add a label the browser replaces its two triangles with a connected relief, including counters inside letters. Its height above the panel is 1 mm at full scale. The tile outlines come from the bundled [Space Grotesk font and license](../../public/fonts/spacegrotesk-OFL.txt). Only the selected parts, sizes and side can enter a design link.
* Digital checks cover manifold topology, self-intersections, floor contact, matching split perimeters, scaling, blank STL headers, supports and assembly clearance. The sample filament lengths in the guide are approximate results for the specified CuraEngine settings. Review the preview and settings on your own printer before starting.

## Hemisphere generation

After the [atlas build](../atlas/README.md), use the same public display geometry, label volumes and fitted transforms. Keep the compiled visibility helper alongside the copied scripts.

```sh
python -B "$work/bin/atlas_inputs.py" public/data "$work"
python -B "$work/bin/hemispheres.py" public/data "$work" "$work/out"
python -B "$work/bin/sagittal.py" public/data "$work" "$work/out"
```

The two cerebral surfaces combine lateralized regions in the same five registered segmentation grids as the exterior. The algorithm lightly smooths each field and attenuates it where the two sides meet to avoid surface intersections. It fills enclosed cavities for printing and keeps the largest connected component. It does not recover an exact sulcal boundary. Both parts have 120,000 faces. The registration and the 1/128 mm storage grid do not improve the resolution of the source acquisitions.

The sagittal cutaways use the original T1 display pixels at their acquired positions. The shell is transformed into image space to create the mask. Enclosed spaces are filled in the mask to show signal across internal cavities. This mode includes structures below the cerebrum. The anatomical pair and the geometric flat cut answer different questions.
