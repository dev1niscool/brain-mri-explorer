"""Aggregate AOMIC ID1000 tissue-volume / IST sum-score analysis. Requires NumPy.
Inputs are participants.tsv and the bilateral FreeSurfer aseg volume table from
OpenNeuro ds003097 v1.2.1. No rows, identifiers, scan estimates or fitted scores
are returned. The ID1000 paper describes the scoring (PMID 33741990).
"""

import csv
import json
import math
from pathlib import Path
from statistics import NormalDist

import numpy as np


# Same anatomical definition as build_brain_volume_comparison. The first two
# reference columns already combine both hemispheres. FreeSurfer units are mm³.
PAIRED = (
    "Cerebellum-White-Matter",
    "Cerebellum-Cortex",
    "Thalamus-Proper",
    "Caudate",
    "Putamen",
    "Pallidum",
    "Hippocampus",
    "Amygdala",
    "Accumbens-area",
    "VentralDC",
)
TISSUE = ("CortexVol", "CerebralWhiteMatterVol", "Brain-Stem") + tuple(
    f"{side}-{region}" for side in ("Left", "Right") for region in PAIRED
)
SUBSCALES = ("IST_fluid", "IST_memory", "IST_crystallised")


def keyed_rows(path, key):
    with Path(path).open(encoding="utf-8-sig", newline="") as handle:
        index = {}
        for row in csv.DictReader(handle, delimiter="\t"):
            value = row[key]
            if not value or value in index:
                raise ValueError("Expected one nonblank unique key per row.")
            index[value] = row
        return index


def number(value):
    if value.strip().lower() in {"", "n/a", "na", "nan"}:
        return math.nan
    return float(value)


def correlation(pair, covariates):
    # Regress both variables on the same centered covariates and an intercept.
    residuals = pair - pair.mean(axis=0)
    k = covariates.shape[1]
    if k:
        design = covariates - covariates.mean(axis=0)
        coefficients, _, rank, _ = np.linalg.lstsq(design, residuals, rcond=None)
        if rank != k:
            raise ValueError("Covariates are linearly dependent.")
        residuals = residuals - design @ coefficients
    r = float(np.corrcoef(residuals.T)[0, 1])
    n = len(pair)
    if n <= k + 3 or not math.isfinite(r) or abs(r) >= 1:
        raise ValueError("Insufficient variation for a Fisher correlation interval.")
    z = math.atanh(r)
    margin = NormalDist().inv_cdf(0.975) / math.sqrt(n - k - 3)
    return {"r": round(r, 5), "ci95": [round(math.tanh(z - margin), 5), round(math.tanh(z + margin), 5)]}


def cognition(participants_path, regions_path):
    """Pearson r on the same complete cases, then two linear partial correlations."""
    people = keyed_rows(participants_path, "participant_id")
    regions = keyed_rows(regions_path, "Measure:volume")
    if people.keys() != regions.keys():
        raise ValueError("Participant and anatomical tables must match one to one.")
    observations = []
    scored = 0
    verified = 0
    for identifier, person in people.items():
        region = regions[identifier]
        score = number(person["IST_intelligence_total"])
        if math.isfinite(score):
            scored += 1
            components = [number(person[k]) for k in SUBSCALES]
            if all(math.isfinite(value) for value in components):
                if not math.isclose(math.fsum(components), score, abs_tol=1e-8):
                    raise ValueError("IST total disagrees with the published subscale formula.")
                verified += 1
        parts = [number(region[k]) for k in TISSUE]
        etiv = number(region["EstimatedTotalIntraCranialVol"]) / 1000
        if any(v < 0 for v in parts) or etiv <= 0:
            raise ValueError("Volume values must be nonnegative and eTIV positive.")
        sex = {"female": 0.0, "male": 1.0}.get(person["sex"].strip().lower(), math.nan)
        record = [math.fsum(parts) / 1000, score, number(person["age"]), sex, etiv]
        if all(math.isfinite(value) for value in record):
            observations.append(record)
    data = np.asarray(observations, dtype=float)
    if len(data) < 7:
        raise ValueError("Insufficient complete cases.")
    pair = data[:, :2]
    return {
        "matched": len(people),
        "n": len(data),
        "missingScore": len(people) - scored,
        "scoreSumsVerified": verified,
        "unadjusted": correlation(pair, data[:, 2:2]),
        "ageAndRecordedSex": correlation(pair, data[:, 2:4]),
        "ageRecordedSexAndETIV": correlation(pair, data[:, 2:5]),
    }


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("participants")
    parser.add_argument("regions")
    args = parser.parse_args()
    print(json.dumps(cognition(args.participants, args.regions), indent=2))
