"""Local research inference using SynthSeg-robust 2.0 weights. This is a PyTorch
implementation for public native display grids, an exploratory port independent of the official CLI.
Requires PyTorch, h5py, NumPy and SciPy. Read numerical weights only.
Architecture: BBillot/SynthSeg, SynthSeg/predict_synthseg.py and ext/neuron/models.py.
"""

import sys
import hashlib
import gzip
import json
from pathlib import Path
import h5py
import numpy as np
import torch
import torch.nn.functional as F
from scipy import ndimage as ndi


def predict(x, weights, prefix):
    def get(layer, param):
        layer = prefix + "_" + layer
        return torch.from_numpy(weights[layer][layer][param + ":0"][...])

    def conv(y, layer):
        kernel = (
            get(layer, "kernel").permute(4, 3, 0, 1, 2).contiguous(memory_format=torch.channels_last_3d)
        )
        return F.conv3d(y, kernel, get(layer, "bias"), padding=kernel.shape[2] // 2)

    def norm(y, layer):
        return F.batch_norm(
            y, *[get(layer, p) for p in ("moving_mean", "moving_variance", "gamma", "beta")], eps=0.001
        )

    skips = []
    for i in range(5):
        if i:
            x = F.max_pool3d(x, 2)
        for j in range(2):
            x = F.elu_(conv(x, f"conv_downarm_{i}_{j}"))
        if i < 4 and (prefix != "l2l" or i >= 2):
            skips.append(x)
        x = norm(x, "bn_down_" + str(i))
    for i in range(4):
        x = F.interpolate(x, scale_factor=2, mode="nearest")
        if skips:
            x = torch.cat((skips.pop(), x), dim=1)
        for j in range(2):
            x = F.elu_(conv(x, f"conv_uparm_{i + 5}_{j}"))
        x = norm(x, "bn_up_" + str(i))
    return conv(x, "likelihood")


def one_hot(y):
    return torch.eye(5)[y.permute(0, 2, 3, 4, 1).argmax(dim=-1)].permute(0, 4, 1, 2, 3)


def image(data, series):
    info = next(
        e
        for e in json.loads((data / "linked-series.json").read_text())["series"]
        if e["id"] == ("flair-coronal" if series == "cor" else "t1-sagittal" if series == "sag" else series + "-axial")
    )
    with gzip.open(data / info["file"]) as f:
        raw = np.frombuffer(f.read(), np.uint8, offset=352).reshape(info["dims"], order="F")
    affine = np.array(info["affine"]).reshape(4, 4)[:3, :3]
    assert (np.argmax(abs(affine), axis=0) == [0, 1, 2]).all() and min(np.diag(affine)) > 0
    scale = np.linalg.norm(affine, axis=0)
    im = ndi.gaussian_filter(raw.astype(np.float32), np.where(scale < 1, 0.25 / scale, 0))
    im = ndi.affine_transform(
        im,
        np.diag(1 / scale),
        offset=0.5 / scale - 0.5,
        output_shape=tuple(np.ceil(np.array(raw.shape) * scale).astype(int)),
        order=1,
        mode="nearest",
    )
    # Preserve the full acquisition in the through-plane direction.
    if series == "cor":
        assert im.shape == (241, 222, 241)
        im = im[24:216, :, 32:224].copy()
        padding = [(0, 0), (1, 1), (0, 0)]
    elif series == "sag":
        assert im.shape == (170, 241, 241)
        im = im[:, 0:224, 24:216].copy()
        padding = [(11, 11), (0, 0), (0, 0)]
    else:
        assert im.shape == (241, 241, 189)
        im = im[24:216, 0:224, :].copy()
        padding = [(0, 0), (0, 0), (2, 1)]
    lo, hi = np.percentile(im, [0.5, 99.5])
    im = np.pad(np.clip((im - lo) / (hi - lo), 0, 1), padding)
    return torch.from_numpy(im.astype("f4"))[None, None]


def calculate(post):
    # Fast threshold and largest component as in the robust / fast pathway.
    mask, n = ndi.label(1 - post[..., 0] > 0.25)
    if n == 0:
        raise ValueError("No tissue")
    mask = mask == np.argmax(np.bincount(mask.ravel())[1:]) + 1
    for c in range(1, post.shape[-1]):
        data = post[..., c]
        data[(data <= 0.2) | ~mask] = 0
    post /= np.maximum(post.sum(axis=-1, keepdims=True), 1.0e-30)
    return post.sum(axis=(0, 1, 2), dtype=np.float64) / 1000


@torch.inference_mode()
def main():
    data, model, folder = map(Path, sys.argv[1:4])
    assert (
        hashlib.sha256(model.read_bytes()).hexdigest()
        == "7bc30bf5c3d204f20c4a6cb5a283aedbcab6af1de927cda783f59b67d19cb01c"
    )
    torch.set_num_threads(4)
    with h5py.File(model, "r") as weights:
        for series in sys.argv[4:]:
            im = image(data, series)
            print(series, im.shape, flush=True)
            labels = one_hot(predict(im, weights, "unet"))
            print("coarse", labels.sum((2, 3, 4)), flush=True)
            cleaned = one_hot(predict(labels, weights, "l2l"))
            print("denoised", cleaned.sum((2, 3, 4)), flush=True)
            del labels
            logits = predict(torch.cat([im, cleaned], dim=1), weights, "unet2")
            del cleaned
            crop = np.s_[:, 1:-1, :] if series == "cor" else np.s_[11:-11, :, :] if series == "sag" else np.s_[:, :, 2:-1]
            post = logits.permute(0, 2, 3, 4, 1)[0][crop].softmax(-1).numpy()
            del logits
            volumes = calculate(post)
            print(series, volumes.round(2), flush=True)
            np.save(folder / (series + "-labels.npy"), post.argmax(axis=-1).astype(np.uint8))
            np.save(folder / (series + "-image.npy"), im[0, 0][crop].numpy())
            (folder / (series + "-channels.json")).write_text(
                json.dumps(volumes.round(4).tolist()) + "\n"
            )
            del post


if __name__ == "__main__":
    main()
