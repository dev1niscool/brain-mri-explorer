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
python -B "$work/bin/native_cuts.py" public/data "$work" "$work/out"
```

The two cerebral surfaces combine lateralized regions in the same five registered segmentation grids as the exterior. The algorithm lightly smooths each field and attenuates it where the two sides meet to avoid surface intersections. It fills enclosed cavities for printing and keeps the largest connected component. It does not recover an exact sulcal boundary. Both parts have 120,000 faces. The registration and the 1/128 mm storage grid do not improve the resolution of the source acquisitions.

The sagittal T1 and coronal FLAIR cutaways use the original display pixels at their acquired positions. The shell is transformed into image space to create the mask. Enclosed spaces are filled in the mask to show signal across internal cavities. This mode includes structures below the cerebrum. The anatomical pair and the geometric flat cut answer different questions.

## Backlit panels

In Print lab, **Light print** turns the masked signal into a one-piece relief. The six series cover 122 choices. Only slices with a usable central image are offered. The front of the plate has the same left and right orientation as the unflipped scan viewer. We use sagittal front at left, axial front at top, and anatomical right on the viewer's left for axial and coronal sections.

* A sampled 0.4 mm grid maps brightness to thickness using an illustrative exponential light transmission curve. Thickness is limited to 0.8–3.2 mm. Limiting the change between successive rows protects overhanging edges on the upright plate. The bottom tab is full thickness.
* A separate 92 × 38 × 10 mm foot has a 3.72 mm slot with an open top, a 4 mm floor and an eased entry. Use the same scale for both parts. The [axial](../../public/data/five-scans/light-t2.zip) and [sagittal](../../public/data/five-scans/light-sag.zip) sample kits include print directions.
* The website uses the same vertex data for the preview and export. Amber, ice and unlit are simulated lighting choices. No lamp or electronics are needed for the file. The screen preview is illustrative. Real results depend on the filament and slicer.

Run `node tools/print/test-light.mjs` to check the mapping, plate, foot and available slices. Pass a fresh output directory to also export example files for slicing. Keep machine-specific instructions outside the repository.
