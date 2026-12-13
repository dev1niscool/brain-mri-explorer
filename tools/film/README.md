# Magnetic

The opening runs for 156 frames at 30 fps. The first-person scanner and room are an invented Blender set. The acquisition plates use the atlas's public T2 display data, cutaway mask and surface. The spacing, point motion, colors and synthesized sounds are artistic choices.

The final camera matches the default atlas pose at a 198 mm span and 0.45 zoom in the square master. `welcome.js` uses that geometry to move both the film and the live model together during the dissolve. Keep those settings synchronized when changing the edit or the viewer.

## Build outside the checkout

Use Blender 5.2 with Cycles and OpenImageDenoise, [RAEA](https://github.com/shinyobjectz/raea) 0.1.17, FFmpeg with libx264 and AAC, FFprobe, and Python with NumPy, SciPy, Pillow and Playwright Chromium with WebGL 2. Rendering runs offline. All inputs come from the included scene scripts and the static site.

From the repository root, with these tools installed, run

```bash
repo="$PWD"
work="$(mktemp -d)"
cp tools/film/{magnetic.py,magnetic.tsx,deliver.py} "$work"
cd "$work"
mkdir -p media/{echo,scanner}
blender -b --factory-startup --python-exit-code 1 -P "$repo/tools/film/gantry.py" -- \
  --output media/scanner --width 1680 --height 1680 --samples 8 --threads 4 --frames 0:66
python "$repo/tools/film/frames.py" media/echo
python magnetic.py
mv magnetic.wav media/
python deliver.py
```

The Blender script skips completed frames. Use a fresh output folder after changing the scene. Pass `--chromium` and a browser executable to the Python frame renderer if Chromium is installed separately. Use `python deliver.py --reuse` to encode again from a complete RAEA render.

RAEA composites the square frames. FFmpeg muxes the original stereo master into each crop, puts the playback index first and strips input metadata. The script verifies decoding, duration, resolution, track formats and frame count. Review both cuts and check that the live atlas takes over at the same pose. Copy only the three delivery files from `edits/` to `public/film/` for the site. The `--cover` option of `frames.py` generates the separate social preview from the 3D viewer.
