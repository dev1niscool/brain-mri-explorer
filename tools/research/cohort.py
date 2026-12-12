"""Calculate aggregate volume ranks and handedness associations from AOMIC ID1000 TSVs."""

import argparse
import csv
import json
from pathlib import Path

import numpy as np
from scipy.stats import t

SIDES = ("Left", "Right")
CEREBELLUM = ("Cerebellum-White-Matter", "Cerebellum-Cortex")
OTHER_TISSUE = (
    "Thalamus-Proper",
    "Caudate",
    "Putamen",
    "Pallidum",
    "Hippocampus",
    "Amygdala",
    "Accumbens-area",
    "VentralDC",
)
VENTRICLES = ("Lateral-Ventricle", "Inf-Lat-Vent")
REGION_NAMES = (
    ("tissue", "Brain tissue, defined sum", "mL"),
    ("whiteMatter", "Cerebral white matter", "mL"),
    ("cortex", "Cerebral cortex", "mL"),
    ("brainstem", "Brainstem", "mL"),
    ("cerebellum", "Cerebellum, gray and white matter", "mL"),
    ("lateralVentricles", "Lateral ventricles including inferior horns", "mL"),
    ("cortexAsymmetry", "Cerebral cortex asymmetry", "percentage points"),
    ("whiteMatterAsymmetry", "Cerebral white matter asymmetry", "percentage points"),
    ("cerebellumAsymmetry", "Cerebellar asymmetry", "percentage points"),
)


# Markers are the six publicly displayed estimates in mL. Extra input data are unnecessary.
DISPLAY_VOLUMES = (
    ("tissue", "Brain tissue", 1293.8, 1311.47),
    ("cortex", "Cerebral cortex", 563.2, 562.5),
    ("whiteMatter", "Cerebral white matter", 502.6, 506.9),
    ("brainstem", "Brainstem", 26.1, 26.6),
    ("cerebellum", "Cerebellum", 138.5, 152.4),
    ("lateralVentricles", "Lateral ventricles, including inferior horns", 10.6, 11.9),
)


def rank_summary(values, t1, t2):
    # Published inputs have coarser precision than this; avoid binary floating-point ties.
    values = np.round(values, 6)
    quartiles = np.quantile(values, [0.25, 0.50, 0.75], method="linear")
    return {
        "n": len(values),
        "below": [int(np.sum(values < v)) for v in (t1, t2)],
        "quartiles": np.round(quartiles, 4).tolist(),
    }


def index(path, key):
    with path.open(encoding="utf-8-sig", newline="") as file:
        reader = csv.DictReader(file, delimiter="\t")
        records = {}
        for row in reader:
            ident = row[key]
            if not ident or ident in records:
                raise ValueError("Expected one unique row per participant.")
            records[ident] = row
    return records


def number(value):
    value = float(value)
    if not np.isfinite(value) or value <= 0:
        raise ValueError("Expected complete positive measurements.")
    return value


def ml(record, name):
    return number(record[name]) / 1000


def asymmetry(left, right):
    return 200 * (left - right) / (left + right)


def measures(record):
    def side_sum(side, names):
        return sum(ml(record, f"{side}-{name}") for name in names)

    white = ml(record, "CerebralWhiteMatterVol")
    cortex = ml(record, "CortexVol")
    stem = ml(record, "Brain-Stem")
    cereb_left, cereb_right = (side_sum(side, CEREBELLUM) for side in SIDES)
    cereb = cereb_left + cereb_right
    # Identical tissue components to the atlas's build_brain_volume_comparison.py.
    tissue = white + cortex + stem + cereb + sum(side_sum(side, OTHER_TISSUE) for side in SIDES)
    vent = sum(side_sum(side, VENTRICLES) for side in SIDES)
    cortex_ai = asymmetry(ml(record, "lhCortexVol"), ml(record, "rhCortexVol"))
    white_ai = asymmetry(ml(record, "lhCerebralWhiteMatterVol"), ml(record, "rhCerebralWhiteMatterVol"))
    return (
        tissue,
        white,
        cortex,
        stem,
        cereb,
        vent,
        cortex_ai,
        white_ai,
        asymmetry(cereb_left, cereb_right),
    )


def regression(design, outcomes):
    """OLS coefficients with HC3 heteroskedasticity-robust standard errors."""
    if np.linalg.matrix_rank(design) != design.shape[1]:
        raise ValueError("Rank-deficient study design.")
    pseudo = np.linalg.pinv(design)
    coefficients = pseudo @ outcomes
    residuals = outcomes - design @ coefficients
    leverage = (design * pseudo.T).sum(axis=1)
    influence = pseudo[1, :, None] * residuals / (1 - leverage[:, None])
    return coefficients, np.sqrt((influence**2).sum(axis=0))


def holm(p_values):
    order = np.argsort(p_values)
    adjusted = np.empty_like(p_values)
    scaled = p_values[order] * np.arange(len(order), 0, -1)
    adjusted[order] = np.minimum(1.0, np.maximum.accumulate(scaled))
    return adjusted


def analyze(participants_path: Path, regions_path: Path):
    people = index(participants_path, "participant_id")
    aseg = index(regions_path, "Measure:volume")
    if people.keys() != aseg.keys():
        raise ValueError("Expected the same participants in both tables.")

    covariates, outcomes = [], []
    for key, person in people.items():
        if person["handedness"] not in ("left", "right") or person["sex"] not in ("female", "male"):
            raise ValueError("Unexpected or missing adjustment/exposure category.")
        regional = aseg[key]
        covariates.append(
            (
                person["handedness"] == "left",
                number(person["age"]),
                person["sex"] == "male",
                ml(regional, "EstimatedTotalIntraCranialVol"),
            )
        )
        outcomes.append(measures(regional))

    vals = np.array(covariates, dtype=float)
    outcomes = np.asarray(outcomes)
    male = vals[:, 2].astype(bool)
    outcomes_by_id = {entry[0]: outcomes[:, i] for i, entry in enumerate(REGION_NAMES)}
    ranks = []
    for key, label, t1, t2 in DISPLAY_VOLUMES:
        values = outcomes_by_id[key]
        ranks.append(
            {
                "label": label,
                "t1": t1,
                "t2": t2,
                "male": rank_summary(values[male], t1, t2),
                "all": rank_summary(values, t1, t2),
            }
        )
    return {"hand": handedness(vals, outcomes), "ranks": ranks}


def handedness(vals, outcomes):
    hand = vals[:, 0]
    nuisance = vals[:, 1:] - vals[:, 1:].mean(axis=0)
    design = np.column_stack((np.ones(len(hand)), hand, nuisance))
    betas, se = regression(design, outcomes)
    dof = len(design) - design.shape[1]
    effects = betas[1]
    p = 2 * t.sf(np.abs(effects / se), dof)
    adjusted = holm(p)
    half = t.ppf(0.975, dof) * se

    # Check whether skewed volumes or nonlinear age/size associations change the conclusion.
    extended = np.column_stack((design, (nuisance[:, 2] / 100) ** 2, nuisance[:, 0] ** 2))
    transformed = np.column_stack((np.log(outcomes[:, :6]), outcomes[:, 6:]))
    alt, alt_se = regression(extended, transformed)
    alt_p = 2 * t.sf(np.abs(alt[1] / alt_se), len(extended) - extended.shape[1])
    alt_holm = holm(alt_p)

    def rounded(x, places):
        return float(round(x, places))

    rows = []
    for i, (key, name, unit) in enumerate(REGION_NAMES):
        places = 2 if unit == "percentage points" or key in ("brainstem", "lateralVentricles") else 1
        rows.append(
            {
                "id": key,
                "label": name,
                "unit": unit,
                "adjustedRight": rounded(betas[0, i], places),
                "adjustedLeft": rounded(betas[0, i] + effects[i], places),
                "differenceLeftMinusRight": rounded(effects[i], places),
                "ci95": [rounded(effects[i] - half[i], places), rounded(effects[i] + half[i], places)],
                "p": float(f"{p[i]:.4g}"),
                "pHolm": float(f"{adjusted[i]:.4g}"),
            }
        )
    return {
        "source": "AOMIC ID1000 v1.2.1",
        "datasetDoi": "https://doi.org/10.18112/openneuro.ds003097.v1.2.1",
        "studyDoi": "https://doi.org/10.1038/s41597-021-00870-6",
        "n": len(hand),
        "handednessCounts": {"left": int(hand.sum()), "right": int(len(hand) - hand.sum())},
        "adjustment": ["age in years", "recorded sex", "FreeSurfer estimated intracranial volume"],
        "method": "Nine additive OLS models with HC3 standard errors and two-sided t tests. Adjusted means use the pooled cohort covariate distribution. Effects subtract the right-handed group from the left-handed group.",
        "uncertainty": "Individual 95% confidence intervals. Holm adjustment of p values across all nine outcomes controls the familywise error rate.",
        "asymmetryIndex": "200 × (left regional volume − right regional volume) / (left + right). Positive means more volume on the anatomical left. Group differences are in percentage points.",
        "exposure": "Participants self-reported their dominant hand, choosing left or right.",
        "sensitivity": {
            "model": "Log-transform the six positive volumes. Keep asymmetry outcomes in percentage points and include additional quadratic age and estimated intracranial volume terms.",
            "minimumHolmP": float(f"{alt_holm.min():.4g}"),
            "outcomesMeetingHolm05": int((alt_holm < 0.05).sum()),
        },
        "interpretation": "Cross-sectional associations within one young-adult research cohort. Unequal group sizes limit precision. These analyses address group differences. Individual handedness and language dominance require different evidence.",
        "outcomes": rows,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("participants_tsv", type=Path)
    parser.add_argument("aseg_tsv", type=Path)
    args = parser.parse_args()
    print(json.dumps(analyze(args.participants_tsv, args.aseg_tsv), indent=2, allow_nan=False))
