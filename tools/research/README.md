# MRI research atlas

The regional explorer uses existing public display images and surface reconstructions. The [CSV](../../public/data/research/measurements.csv) is a long table of measurements, sensitivity checks and study summaries. Rows from different views, poses and models can describe the same tissue. They are dependent estimates. The [JSON](../../public/data/research/atlas.json) also includes label IDs, sampling coordinates, model checks, fitted planes and group analysis details. Extra decimal places support reproducibility and can exceed anatomical accuracy.

## How to reproduce the analysis

Use a separate working directory outside the repository for models, intermediate arrays and research inputs. These scripts run locally. They need no original clinical files. The published run used Python 3.12, NumPy 2.3.5, SciPy 1.17, Pillow 13, contourpy 1.3.3, CPU PyTorch 2.7.1 and h5py 3.16.

1. Place the [participant table](https://raw.githubusercontent.com/OpenNeuroDatasets/ds003097/1.2.1/participants.tsv) and [FreeSurfer volume table](https://raw.githubusercontent.com/OpenNeuroDatasets/ds003097/1.2.1/derivatives/fs_stats/data-subcortical_type-aseg_measure-volume_hemi-both.tsv) from [AOMIC ID1000 v1.2.1](https://doi.org/10.18112/openneuro.ds003097.v1.2.1) in that directory with their original filenames. The analysis publishes only aggregates. The reference groups are choices for comparison and make no demographic claim about the scan.
2. Obtain the [SynthSeg-robust 2.0 HDF5 weights used here](https://huggingface.co/SaiChandKasoju/SynthSeg_Robust/blob/6f79c8c477d9aa1ddfb38bd67d59817ec06def5b/synthseg_robust_2.0.h5) as `robust.h5` in the same directory. Review [upstream SynthSeg](https://github.com/BBillot/SynthSeg/tree/2a2aa3bbfccb83f8253a51ca8b329b9938a2646d) and its terms. The local implementation verifies the downloaded mirror's SHA-256 digest and reads numerical weights. No model weights are distributed here.
3. Set the shell variable `work` to that directory and run these commands from the repository root.

```sh
python -B tools/research/measure_robust.py public/data "$work/robust.h5" "$work" t1 t2 sag
python -B tools/research/native_masks.py "$work" public/data/research
python -B tools/research/regions.py "$work" public/data/research
python -B tools/research/callosum.py . "$work"
python -B tools/research/diffusion.py . "$work"
OPENBLAS_NUM_THREADS=1 python -B tools/research/build_top_view_geometry.py > "$work/geometry.json"
python -B tools/research/build.py "$work"
python -B tools/research/verify.py
```

## Regional estimates

The original six SynthSeg markers come from the site's volume table and tissue histogram. The new paired labels come from a separate PyTorch implementation of the [robust segmentation method](https://pubmed.ncbi.nlm.nih.gov/36802420/) on public 8-bit axial images. Different input precision, intensity scaling, cropping and software can change outputs. This implementation has not been validated as equivalent to the official command-line tool.

- The program checks orientation, filters the fine in-plane axes, resamples at 1 mm and processes a padded crop. The original slices are 5 mm thick with 6.5 mm between centers. Interpolation creates no new observations in the gaps.
- Coarse segmentation, denoising and refinement produce probabilities for 33 channels including background. The channel order uses the ascending unique SynthSeg segmentation IDs. After the fast foreground and component filters, the normalized probabilities are summed and converted from cubic millimeters to mL. The tissue sum excludes background, ventricles and other CSF.
- The paired maps show the axial level that maximizes the smaller of the two labeled cross-sections. Each base image masks out the predicted background. Images use anatomical left on the left and anterior up. The Dice statistic uses the full hard labels on the common grid, without additional motion correction. Shared errors can give high overlap.
- The side index is `200 × (left − right) / (left + right)`. Study counts compare sides without a minimum gap. Different label conventions can produce strong biases. A small difference can change sign with image contrast.
- Brain2Print estimates count hard labels on the public display grid. The model omits tissue near the crown. Its hemispheric splits in the JSON use a fitted plane and include a check shifting the plane 2 mm in each direction. The example comparing brainstem ranks uses the unrounded display-grid measurement.

## Full-slice overlay checks

The full-slice inspector uses the original public 512 × 512 display planes. T1 and T2 axial stacks have 29 slices. The 26-slice sagittal T1 has its own independent inference pass, named `sag` in the exports. Its native plane has anterior on the left and superior up. The axial viewer places anatomical left on screen left and anterior up.

`native_masks.py` inverts the resampling and crop for each contrast, selects labels by nearest neighbor and writes one byte per pixel in slice, row, column order. The three SynthSeg masks contain anatomical IDs. The Brain2Print mask uses its 17 foreground class IDs, transformed through the NIfTI affines onto the axial T1 grid. Brain2Print has no separate extra-ventricular CSF class, so comparisons exclude options requiring that label.

A new view initially chooses the native slice with the most labeled pixels. Switching between axial methods preserves the selected slice. The comparison overlay separates the union into pixels assigned by both methods, by SynthSeg alone or by Brain2Print alone. The largest difference counts pixels assigned by only one method on each slice. The volume readouts use the complete original segmentation calculations. The mapped 2D overlays and disagreement counts serve only for visual inspection.

## Shape and signal

The two surface models derive from one T1 acquisition. Reflection matching in central brain tissue gives three midline fits from axial T1, axial T2 and sagittal T1. Four plane choices (those fits and their median) and two forward directions (scanner and sagittal in-plane) give eight corrected poses. The uncorrected scanner frame is a separate sensitivity check. The site uses `medianPlane_scannerAP` for widths to match the earlier mirror viewer. The JSON includes a detailed footprint for `medianPlane_nativeAP`.

At each station, the script intersects the projected mesh with a line perpendicular to the forward direction. Positive stations point forward from the atlas origin. Positive width differences favor the right. Tip comparisons exclude 6 mm either side of the fitted midline. Positive frontal and posterior values favor the right front and left rear respectively. Each length and difference rounds independently to a millimeter. The projected areas split a 0.5 mm rasterized footprint and cannot establish hemisphere volumes. These proxies cover only some components of [brain torque](https://pubmed.ncbi.nlm.nih.gov/35027165/).

Callosal calipers use local half-intensity crossings at manually selected landmarks on two adjacent sagittal T1 slices. Varying the measurement line and crossing threshold gives a sensitivity range. The chord measures one straight span and local thickness measures one vertical line. Both depend on the cut and differ from total midsagittal area.

Diffusion samples use manually located ellipses on the native display grid, with anatomical right on the left. The script checks both affines, summarizes each sequence separately and shifts the ellipses two display pixels in each cardinal direction. The stored levels lack verified physical ADC units. The samples cannot measure fiber pathways.

## Study comparisons

The [Amsterdam Open MRI Collection](https://pubmed.ncbi.nlm.nih.gov/33741990/) supplied 928 unique matched records. Ranks count reference volumes strictly below each previously published estimate. The whole-tissue sum uses the same 23 FreeSurfer fields as the original graph. Counts depend on the sample and the segmentation pipeline. There is no site calibration, clinical centile or torque percentile here.

The handedness analysis compares self-reported left with right hand preference in nine additive regressions adjusting for age, recorded sex and estimated intracranial volume. The table gives two-sided HC3 tests with individual 95% intervals and Holm-corrected p-values across the nine outcomes. A second analysis log-transforms volumes and includes quadratic age and head-size terms. Neither analysis tests the projected tip measurements directly.

The cognitive analysis uses the same 926 complete cases for all three correlations. It checks the sum of the three IST subscales and residualizes both variables for each partial correlation. Approximate 95% intervals use Fisher's transformation with standard error `1 / √(n − k − 3)` for k covariates. The raw sum measures test points. An individual score cannot be recovered from these study associations. These are exploratory analyses of published data, separate from the findings in the linked papers.
