# insideDevin

Explore the same MRI as acquired slices, a volume, a layered portrait, a brain surface and a skull you can print. **For education and visualization only.** The public images and meshes include facial anatomy that may be recognizable even after identifying metadata is removed.

## Run locally

From the repository root, run

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

Open [the viewer](http://127.0.0.1:8765/) in a recent browser with WebGL 2. Serving the files over HTTP lets the browser load modules and fetch image data. The static site needs no build step. GitHub Pages serves the root of `main` with `.nojekyll`. The separate [download service](download-service/README.md) handles protected originals.

## Explore the site

| Tab | Link fragment | Try this |
| --- | --- | --- |
| 3D atlas | `#brain2print` | Drag the divider across the pink surface, select a colored structure, then choose **See on MRI** to inspect the label on a full slice. |
| Slice Studio | `#slices` | Browse native slices independently, compare two axial contrasts at `#contrast`, or follow linked crosshairs at `#linked-volume`. |
| Volume Studio | `#volume` | Rotate the T2 volume, sweep a cut through it or use depth coloring to locate bright signal along a viewing ray. |
| Skull | `#skull` | Rotate the skull, select a landmark and jump to its nearest MRI slice. Open a movable window onto the pink brain at `#skull?mode=reveal&view=window`. |
| Face | `#face` | Peel the skin, move a window between layers and follow a muscle from the model to an MRI slice. |
| Print lab | `#print` | Choose a brain stand, export two hemispheres or open the removable skull kit at `#print?model=skull`. All STLs use millimeters. |
| Statistics | `#statistics` | Scrub the area chart, follow the matching outline and open the same level in the atlas or Slice Studio. |
| AI interpretation | `#ai-interpretation` | Compare annotations with the images, inspect regional estimates and see how results vary by model and sequence. |

Use **Find** or press `/` to jump to a tool or structure. For example, `#region-hippocampus` opens the hippocampus. The atlas has a guided tour, view links and PNG wallpaper exports.

### Opening and AR

The 5.2-second opening moves through a modeled scanner into a T2 slice, a stack of images, a point cloud and the live atlas. [Blender](https://www.blender.org/) renders the scanner. [RAEA](https://github.com/shinyobjectz/raea) composes the sequence. The scanner and synthesized score are artistic interpretations. The [film build guide](tools/film/README.md) explains how to reproduce both edits. The anatomy comes from the display data.

Portrait and landscape MP4s play inline and start muted. Use the sound button or replay **Film** with audio. Reduced motion and data-saving settings can select a lighter loading view. Direct links to tools and regions bypass the film.

At `#room`, open the surface in AR Quick Look on a compatible iPhone or iPad. The desktop QR code links to that section. [USDZ](public/models/surface.usdz) and [GLB](public/models/surface.glb) contain the same surface in meters. The preview starts at reconstructed scale, roughly 14.2 × 16.7 × 14.0 cm along the scan axes. Device tracking and placement can affect apparent size.

## What the images and models represent

The anatomical slices are **5 mm thick with roughly 6.5 mm between centers**. Fine spacing in a display or a smooth fold in a mesh cannot recover measurements in the gaps. The pink material, illumination, point colors and motion are visual choices.

### 3D atlas

The default 155,822-triangle surface combines five tissue masks from a local implementation of [SynthSeg-robust 2.0](https://github.com/BBillot/SynthSeg). The colored structures come from the axial T1 labels alone. Set separation to zero to see estimated positions. The 17 selectable regions link to slice overlays, which can expose segmentation errors.

- **Split** (`#split`) opens the left and right cerebral surfaces. Select one to face its inner folds, use Relief to see grooves and ridges, or switch to acquired sagittal T1 slices. The surface estimates can smooth over narrow grooves. Relief shows local shape and does not measure the anatomical depth of a sulcus.
- **Ripple** (`#ripple`) compares the straight distance between two points with a shortest path along the mesh edges. Each contour marks another 10 mm along the mesh. The wave illustrates geometry only.
- **Slice stack** (`#layers`) cuts the shell at native T1 or T2 levels. The expanded stack spaces five planes farther apart for visibility.
- **Signal** (`#signal`) samples every third row and column inside the mask. In the optional audio, section area sets the bass note and mean display brightness sets the high note.
- **Edge map** (`#agreement`) shows the largest of five distances from each surface vertex to the nearest boundary in each tissue mask. Shared errors may produce small distances.

The [atlas build notes](tools/atlas/README.md) document registration, weighting, mesh checks, the section mask and portable exports.

### Skull

The [Skull viewer](https://dev1niscool.github.io/brain-mri-explorer/#skull) uses [SimNIBS CHARM](https://pubmed.ncbi.nlm.nih.gov/32534963/) to estimate the cranium and upper face from aligned T1 and T2 images. Dense bone and air can both look dark. Thin walls, small openings and the skull base depend heavily on the fitted template. The lower face is cropped. This display cannot establish bone thickness or injury.

- **Bone** has seven viewpoints, movable lighting and a landmark guide. Zoom toward any marked point and keep it centered while switching to its MRI slice. Use the arrow keys to rotate, plus and minus to zoom, and Home to reset the view. Blender Cycles rendered the angle previews. They remain available if live 3D fails.
- **[Jaw](https://dev1niscool.github.io/brain-mri-explorer/#skull?mode=jaw&hinge=14&color=1)** adds a fitted mandible, an illustrative hinge and 32 reference crowns. Toggle the colors to distinguish the four tooth groups. The teeth do not establish a tooth count or bite.
- **[Jaw only](https://dev1niscool.github.io/brain-mri-explorer/#skull?mode=jaw&detail=lower)** compares the earlier and revised fits at the same scale. Each side was adjusted separately. **[MRI map](https://dev1niscool.github.io/brain-mri-explorer/#skull?mode=jaw&detail=map)** colors the jaw surface by its proximity to mapped MRI edges. Amber marks the portion beyond the image fields. The percentages describe surface area. They do not measure accuracy.
- [**Compare with MRI**](https://dev1niscool.github.io/brain-mri-explorer/#skull?mode=jaw&detail=map&section=joint) follows the joints, branches, angles, body and chin through the source images. Compare both outlines, hide them or open the same slice in the 3D section viewer. The paired close-ups omit the space in between. **Full slice** shows both sides in context. The span on axial slices is a measurement of the model at that level. The underside of the chin extends past the scans. The fine ridges, small openings and tooth seats include illustrative detail.
- **Reveal** exposes the Five Scans surface with a cut from the crown down, a movable circular window or [a glass shell](https://dev1niscool.github.io/brain-mri-explorer/#skull?mode=reveal&view=glass). Drag the window or use Shift and the arrow keys. The inner skull was adjusted to reduce overlap with the separate brain estimate. Small gaps or intersections are possible.
- **MRI** traces the model on the acquired axial T1 or T2 image. Top view shows the entire frame with anatomical left on the left. A landmark ring marks a 3D point projected onto the nearest image. The gold outline comes from the mesh, so it cannot independently verify the anatomy.
- **[Across the crown](https://dev1niscool.github.io/brain-mri-explorer/#skull?profile=back)** compares three sections to their mirror images. Switch to MRI to see the closest acquired coronal FLAIR slice, with an optional line marking the fitted skull.
- **Lower jaw files** are separate from the upper skull. The [USDZ](public/models/jaw.usdz) contains the revised jaw. The [GLB](public/models/jaw.glb) also includes an **Earlier fit** shape key for Blender. Both files omit the reference teeth. The [1:1 jaw sheet](public/models/jaw-scale.pdf) shows four views at model scale, with the previous outline and an MRI coverage map. Print at 100% and verify the 50 mm line with a ruler. For the printable version with teeth, open the [jaw in Print lab](https://dev1niscool.github.io/brain-mri-explorer/#print?model=skull&part=jaw).
- **Skull AR & 3D files** include the same cropped display mesh as USDZ for Quick Look and GLB for Blender. On compatible Apple devices, use **View in AR**. The cut, light and labels stay in the web viewer. Physical placement and scale are approximate.

The [skull build notes](tools/skull/README.md) cover segmentation, geometry checks and rendering.

### Face

[Open the portrait](https://dev1niscool.github.io/brain-mri-explorer/#face) and choose **Peel layers**. Drag the divider to stop between layers. To compare a small area, open [Window](https://dev1niscool.github.io/brain-mri-explorer/#face?window=bone). Drag the circle, use the slider to change its size and pick a different layer. Outside the circle, drag to rotate or tap to move the window. Inside, tap to select a structure. The arrow keys move a focused window, Enter selects its center and Escape closes it.

**Find anatomy** lists 99 structures. You can [isolate an optic nerve](https://dev1niscool.github.io/brain-mri-explorer/#face?part=optic_nerve&side=left&solo=1), [return the eyes to their estimated scan position](https://dev1niscool.github.io/brain-mri-explorer/#face?layer=eyes&gaze=scan) or [inspect the crowns](https://dev1niscool.github.io/brain-mri-explorer/#face?layer=teeth&crowns=1). The 100 muscle parts count the two sides separately and include grouped fibers and the tongue. The neck stops partway down, with a gap between the skull crop and C1.

**Locate on MRI** traces the selected mesh on an acquired image. **3D section** places the same image inside the portrait, muscles or skull. [Try the eyes on axial T2](https://dev1niscool.github.io/brain-mri-explorer/#face?part=globe&section=skin&series=t2&slice=12) and flip the cut. The letters track the anatomical edges of the image as you turn it. The viewer uses the center plane of a 5 mm slab. A thin structure can fall between planes. The chin can extend past the lower image edge. A contour shows where the model crosses the slice, so use **Outline** to compare it with the underlying signal.

The [structure notes](public/data/face/anatomy.json) explain which shapes the MRI guided, which are anatomical illustrations and which adapt reference geometry. The sculpt uses [MakeHuman](https://github.com/makehumancommunity/makehuman/blob/master/makehuman/data/3dobjs/base.obj) base topology (CC0) with modeled brows, lashes and procedural shading. Blink and jaw movement are illustrative. The [dental credits](public/data/face/CREDITS.md) list the original University of Dundee models, their license and the changes made to them.

### Slice and volume displays

The [series index](public/data/linked-series.json) describes nine public 8-bit volumes, including diffusion and ADC previews. The [native panels](public/data/native-series.json) preserve the acquired pixel grids of axial T1, coronal FLAIR and sagittal T1. **Brain** uses the 2nd and 98th percentiles of nonzero signal inside a conservative mask for each acquisition. `python tools/export_slice_navigation.py` rebuilds the navigation previews with [MONAI Core 1.5.1](https://github.com/Project-MONAI/MONAI), PyTorch, nibabel, NumPy, SciPy and Pillow.

**Swipe**, **Lens** and **Two-tone** compare T1, T2, FLAIR and MERGE on a shared axial grid. The linked viewer samples one selected volume in three planes using the NIfTI affine and linear interpolation. Its 0.5 mm navigation steps and axial display tilt affect the view. Switching series preserves scanner position, but movement between acquisitions can shift anatomy. Follow each view’s orientation markers.

Volume Studio uses the native display volumes and a separate T1-derived HD-BET mask. The depth view colors the brightest sample along each ray. Vessel detail can combine the darkest samples across adjacent slices, making unrelated structures appear connected. These views cannot establish vessel identity or blood flow. ADC display brightness lacks verified physical units.

### Cutaway skull kit

[Explore the assembly](https://dev1niscool.github.io/brain-mri-explorer/#print?model=skull&view=apart) or download the [full kit](public/data/skull-print/skull-kit.zip), [illustrated guide](public/data/skull-print/skull-guide.pdf) or [plain text instructions](public/data/skull-print/skull-guide.txt). The reinforced upper shell and separate jaw rest on different supports. Browsers without WebGL 2 can switch among still views of both stands and each part, size and label the kit, and download files. Lift the lid to remove a miniature Five Scans brain. The insert is scaled to fit the cavity and cannot show anatomical clearance.

Choose Gallery with optional raised lettering or Open Y. Lettering stays in the current tab until you leave the project. Exported geometry includes the letters. Use a jaw and stand from the same kit. Match the scale of all parts from 85% to 100%, then import the files in millimeters without resizing. Print the fit coupon and **two pins** first. The shell needs about 150 × 191 × 115 mm at full size before allowing for supports and margins.

The meshes passed digital fit and slicing checks. Physical fit is untested. Start with 0.16 mm layers and a 0.4 mm nozzle. One 0.12 mm shell test hit an internal assertion in CuraEngine 5.0.0. PrusaSlicer 2.9.2 sliced the same shell at that setting. Check the narrow tips, support paths and seating surfaces in the layer preview before printing.

### Print and measurement limits

Print lab opens with the Five Scans model on Halo. [Download the full collection](public/data/five-scans/collection.zip) or read the [illustrated assembly guide](public/data/five-scans/guide.pdf). Its preview uses a 10 mm grid. **Fit bed** allows a 5 mm margin per side in the current XY orientation, up to 125%. Check height, supports and clearance in a slicer. STL saves the shape only. Scale each fitted pair together. All four Five Scans stands have been checked digitally. Physical fit is untested. Strata accepts optional raised lettering. The site builds the relief in the current tab and leaves the text out of links, filenames and stored settings. The mesh itself contains the visible lettering.

| Model | Geometry and use |
| --- | --- |
| Five scans | The default atlas shell, also used for the AR models and cross-section chart. The chart covers 22 of 29 axial levels and includes enclosed cavities. Halo, Trestle, Strata and Pixel each cradle the same underside. |
| [Flat halves](public/data/five-scans/guide.pdf) | One plane splits the complete Five Scans STL into two parts that print flat side down. Join both parts before mounting. |
| [Medial folds](public/data/five-scans/medial.zip) | Two independently estimated cerebral shells. Their inside faces point up for printing. The brainstem and cerebellum are excluded. Keep these pieces separate. See the [build notes](tools/print/README.md). |
| [Light print](public/data/five-scans/light-t2.zip) | Use **Light print** below an eligible slice or open `#print?model=light`. Choose from 122 slices across six series. The kit contains a translucent relief panel, a separate foot and printing instructions. Backlight color and brightness affect only the preview. |
| Brain2Print | The full 96,828-triangle mesh fits the [Brain2Print stand](public/data/b2p-display-stand.json). The 40,000-triangle compact version is a separate simplification. Both miss some upper cortex and have flagged self-intersections. Read the [print notes](public/data/b2p-print-notes.txt) before slicing. |
| HD-BET | The earlier T1 tissue envelope has its [own stand](public/data/print-edition.json). Its flat left and right print pieces follow a geometric cut. Their seam does not trace a segmented hemisphere boundary. |
| Captured head | A smoothed outer surface from sagittal T1 includes scalp and facial soft tissue. Its lower crop is closed for printing. It cannot measure skull shape or intracranial capacity. |

The [model statistics](public/data/statistics.json) describe the HD-BET envelope and captured head, including 25 upper-head contours. A closed model’s enclosed volume can include fluid spaces. The tissue estimates under AI interpretation instead sum segmentation probabilities. These quantities answer different questions.

The original [Brain2Print](https://doi.org/10.1038/s41598-025-00014-5) workshop at `#workshop` loads on demand. It uses the saved axial T1 result from **Subcortical + GWM (Low Mem, Faster)** and supports local reruns subject to device memory and graphics limits. A binary union of the foreground classes feeds surface extraction. See the [adapted source](brain2print-source/README.md), [license](vendor/brain2print/LICENSE) and [third-party notices](vendor/brain2print/THIRD-PARTY-NOTICES.txt).

### Image review and research

The six chapters cover images, outlines, the research atlas, T1 versus T2, the reference distribution and methods. The image comparisons separate the visual review from outputs of [MedGemma 1.5](https://huggingface.co/google/medgemma-1.5-4b-it) and [MedGemma 2](https://huggingface.co/google/medgemma-2-E4B-it), run locally with [llama.cpp](https://github.com/ggml-org/llama.cpp). Both can misidentify structures. The site presents saved results.

The top-view comparison uses Brain2Print, HD-BET and scalp outlines. Run `python tools/build_top_outlines.py` with NumPy, SciPy and contourpy to regenerate them. See the [research methods](tools/research/README.md) for the regional labels, native overlays, pose checks, diffusion summaries and reference samples.

At `#brain-volume-comparison`, bars count observations in a group of 445 participants from [AOMIC ID1000](https://openneuro.org/datasets/ds003097/versions/1.2.1). The curve is a normal fit. Fractions below each estimate use individual reference measurements before rounding. Different segmentation methods, contrasts and sampling limit comparison. A group rank cannot predict an individual trait. To regenerate the aggregate chart from the two AOMIC tables and local SynthSeg exports, run

```sh
python tools/build_brain_volume_comparison.py participants.tsv data-subcortical_type-aseg_measure-volume_hemi-both.tsv t1_vol.csv t2_vol.csv
```

## Data handling and credits

The [manifest](public/data/manifest.json) describes the display geometry and earlier models. Images and models served by the public viewer can be downloaded or reconstructed. Original DICOM files, full-precision input volumes, credentials and local processing intermediates belong outside this repository. The 11 NIfTI files (nine volumes and two Brain2Print outputs) and collection ZIP require a separate password check under `#files-credits`. Access controls on those downloads do not hide the public anatomy.

The site uses [HD-BET](https://github.com/MIC-DKFZ/HD-BET), [Three.js](vendor/THREE-LICENSE.txt) and self-hosted [DM Sans](public/fonts/dmsans-OFL.txt), [Space Grotesk](public/fonts/spacegrotesk-OFL.txt) and [Barlow](public/fonts/barlow-OFL.txt). The [volume viewer reference](https://maxballison.com/) and [removable print display](https://www.reddit.com/r/3Dprinting/comments/qpd6my/my_friend_had_to_get_an_mri_of_his_head_we/) informed the controls and print options. The [share image](public/images/atlas-cover.png) renders the atlas surface and inner structures. The installable shortcut uses the pixel-brain icon and requires a connection.
