"""Combine aggregate results. Run from the site root, with intermediates outside it."""

import csv
import json
import shutil
import sys
from pathlib import Path
import numpy as np
from cohort import analyze, index, ml
from cognition import cognition

OUT = Path("public/data/research")


def side_counts(regions, values):
    for region in regions:
        if len(region["ids"]) == 1:
            continue
        suffix = region.pop("referenceField")
        keys = [p + suffix for p in (("lh", "rh") if suffix.endswith("Vol") else ("Left-", "Right-"))]
        diffs = np.array([float(r[keys[0]]) - float(r[keys[1]]) for r in values])
        assert np.isfinite(diffs).all()
        region["referenceSides"] = {
            "fields": keys,
            "left": int(sum(diffs > 0)),
            "right": int(sum(diffs < 0)),
            "equal": int(sum(diffs == 0)),
        }


def combine(work):
    def load(name):
        return json.loads((work / (name + ".json")).read_text())

    people = work / "participants.tsv"
    volumes = work / "data-subcortical_type-aseg_measure-volume_hemi-both.tsv"
    study = analyze(people, volumes)
    study["cognition"] = cognition(people, volumes)
    labels = load("regional")
    table = index(volumes, "Measure:volume")
    side_counts(labels["regions"], table.values())
    # A third estimate illustrates how sensitive a high rank can be to boundary definitions.
    members = index(people, "participant_id")
    stem = next(r["b2p"] for r in labels["regions"] if r["label"] == "Brainstem")
    for name in ("all", "male"):
        values = [
            ml(r, "Brain-Stem") for k, r in table.items() if name == "all" or members[k]["sex"] == "male"
        ]
        study["ranks"][3][name]["b2pBelow"] = int(sum(v < stem for v in values))
    published = json.loads(Path("public/data/brain-volume-comparison.json").read_text())
    assert study["ranks"][0]["male"]["below"] == [published["scan"][s]["below"] for s in ("t1", "t2")]
    assert study["hand"]["n"] == 928 and study["cognition"]["n"] == 926
    assert len(labels["regions"]) == 18 and sum("referenceSides" in r for r in labels["regions"]) == 14
    shape = load("geometry")
    for model in shape["poses"][shape["primaryPose"]].values():
        del model["outlineLR_APmm"]
    return {
        "notes": [
            "Exploratory morphometry. Numerical precision exceeds anatomical accuracy.",
            "Ranks use the previously published SynthSeg estimates and counts strictly below those values in AOMIC ID1000 v1.2.1. Quartiles are in mL. These are unharmonized comparisons with FreeSurfer.",
            "Regional maps use a separate run on display data. Reference side counts include the full study. A side count is a comparison of raw volumes, irrespective of magnitude.",
            "The correlations relate total tissue volume to the study IST sum score, with Fisher 95% intervals. They describe the cohort only.",
            "Callosal ranges reflect edge and sampling choices. Diffusion samples use one-based slices and radiological display coordinates x, y, radius x, radius y.",
        ],
        "study": study,
        "regional": labels,
        "shape": shape,
        "callosum": load("callosum"),
        "diffusion": load("diffusion"),
    }


def spreadsheet(d):
    yield ["source", "measure", "view_or_subgroup", "statistic", "value", "unit"]
    for r in d["study"]["ranks"]:
        for i, s in enumerate(["t1", "t2"]):
            yield ["Original SynthSeg", r["label"], s, "estimate", r[s], "mL"]
            for group in ["male", "all"]:
                n = r[group]["n"]
                below = r[group]["below"][i]
                yield [
                    "AOMIC",
                    r["label"],
                    group + " " + s,
                    "strictly below of " + str(n),
                    below,
                    "people",
                ]
                yield [
                    "AOMIC",
                    r["label"],
                    group + " " + s,
                    "fraction below",
                    round(100 * below / n, 2),
                    "%",
                ]
        for group in ["male", "all"]:
            for k, q in zip(["Q1", "median", "Q3"], r[group]["quartiles"]):
                yield ["AOMIC", r["label"], group, k, q, "mL"]
            if "b2pBelow" in r[group]:
                yield [
                    "AOMIC",
                    r["label"],
                    group + " Brain2Print",
                    "strictly below of " + str(r[group]["n"]),
                    r[group]["b2pBelow"],
                    "people",
                ]
    for s, v in d["regional"]["tissueMl"].items():
        yield ["Display SynthSeg", "Brain tissue", s, "estimate", v, "mL"]
    for r in d["regional"]["regions"]:
        for s in ["t1", "t2", "sag"]:
            for field, val in r[s].items():
                yield [
                    "Display SynthSeg",
                    r["label"],
                    s,
                    field,
                    val,
                    "%" if field == "asymmetry" else "mL",
                ]
        yield ["Display SynthSeg", r["label"], "T1 vs T2", "Dice overlap", r["dice"], "ratio"]
        if "referenceSides" in r:
            for key in ["left", "right", "equal"]:
                yield [
                    "AOMIC",
                    r["label"],
                    "larger side or tie",
                    key,
                    r["referenceSides"][key],
                    "people",
                ]
    for c in d["regional"]["brain2print"]["classes"]:
        yield ["Brain2Print", c["name"], "T1", "display grid", c["ml"], "mL"]
        yield ["Brain2Print", c["name"], "T1", "model grid", c["originalGridMl"], "mL"]
    for group, v in d["regional"]["brain2print"]["aggregates"].items():
        yield ["Brain2Print", group, "T1", "display grid", v["ml"], "mL"]
    for pose, models in d["shape"]["poses"].items():
        for name, metric in models.items():
            for k in ("rightAnteriorTipLeadMm", "leftPosteriorTipLeadMm", "spanAPmm", "spanLRmm"):
                yield [name, k, pose, "projection", metric[k], "mm"]
            for row in metric["widthProfile"]:
                for key in ("leftMm", "rightMm", "rightMinusLeftMm"):
                    yield [name, key, pose, "AP " + str(row["apMm"]) + " mm", row[key], "mm"]
            for side, area in metric.get("projectedAreaCm2", {}).items():
                yield [name, "projected footprint", pose, side, area, "cm2"]
    for row in d["callosum"]["measurementsMm"]:
        for k in ("chord", "thickness"):
            for stat, val in zip(("estimate", "low", "high"), [row[k], *row[k + "Range"]]):
                yield ["Sagittal T1", "Callosal " + k, "slice " + str(row["slice"]), stat, val, "mm"]
    for name, r in d["diffusion"]["regions"].items():
        for seq, samples in r["measurements"].items():
            for key, val in zip(["Q1", "median", "Q3"], samples["quartile1_median_quartile3"]):
                yield ["Display diffusion", name, seq, key, val, "8-bit level"]
            for z, v in samples["median_by_slice"].items():
                yield ["Display diffusion", name, seq, "median on slice " + z, v, "8-bit level"]
    for r in d["study"]["hand"]["outcomes"]:
        for key in ("adjustedLeft", "adjustedRight", "differenceLeftMinusRight", "p", "pHolm"):
            yield [
                "AOMIC",
                r["label"],
                "handedness",
                key,
                r[key],
                "" if key.startswith("p") else r["unit"],
            ]
        for end, bound in zip(["low", "high"], r["ci95"]):
            yield ["AOMIC", r["label"], "handedness", "95% CI " + end, bound, r["unit"]]
    for key, r in d["study"]["cognition"].items():
        if isinstance(r, dict):
            for k, v in zip(["correlation", "95% CI low", "95% CI high"], [r["r"], *r["ci95"]]):
                yield ["AOMIC", "Brain tissue and IST total", key, k, v, "r"]


if __name__ == "__main__":
    work = Path(sys.argv[1])
    result = combine(work)
    for f in ("callosum-sagittal-t1.png", "diffusion.png"):
        shutil.copyfile(work / f, OUT / f)
    (OUT / "atlas.json").write_text(
        json.dumps(result, indent=2, ensure_ascii=False, allow_nan=False) + "\n"
    )
    with (OUT / "measurements.csv").open("w", newline="") as f:
        csv.writer(f, lineterminator="\n").writerows(spreadsheet(result))
