"""Make the public chart data from two AOMIC TSVs and single-scan SynthSeg CSVs.

Reference: AOMIC ID1000, https://doi.org/10.18112/openneuro.ds003097.v1.2.1
Inputs: participants.tsv and derivatives/fs_stats/data-subcortical_type-aseg_measure-volume_hemi-both.tsv.
Only aggregate reference statistics and the two scan estimates are written to stdout.
"""
import argparse
import bisect
import csv
import json
import math
from pathlib import Path
from statistics import mean, median, quantiles, stdev


# FreeSurfer provides bilateral totals for cortex and cerebral white matter.
PAIRED_TISSUES = {
    'cerebellum white matter': 'Cerebellum-White-Matter',
    'cerebellum cortex': 'Cerebellum-Cortex',
    'thalamus': 'Thalamus-Proper',
    'caudate': 'Caudate',
    'putamen': 'Putamen',
    'pallidum': 'Pallidum',
    'hippocampus': 'Hippocampus',
    'amygdala': 'Amygdala',
    'accumbens area': 'Accumbens-area',
    'ventral DC': 'VentralDC',
}
SIDES = ('left', 'right')
SCAN_FIELDS = ['brain-stem'] + [
    f'{side} {name}' for side in SIDES
    for name in ('cerebral cortex', 'cerebral white matter', *PAIRED_TISSUES)
]
REFERENCE_FIELDS = ['CortexVol', 'CerebralWhiteMatterVol', 'Brain-Stem'] + [
    f'{side.title()}-{name}' for side in SIDES for name in PAIRED_TISSUES.values()
]


def rows(path, delimiter):
    with path.open(newline='', encoding='utf-8-sig') as handle:
        return list(csv.DictReader(handle, delimiter=delimiter))


def tissue_ml(row, fields):
    values = [float(row[field]) for field in fields]
    if any(not math.isfinite(x) or x < 0 for x in values):
        raise ValueError('Expected complete, nonnegative region volumes in cubic millimeters.')
    return math.fsum(values) / 1000


def reference_volumes(participants, regions):
    people = rows(participants, '\t')
    records = rows(regions, '\t')
    person_ids = [row['participant_id'] for row in people]
    region_ids = [row['Measure:volume'] for row in records]
    if (len(set(person_ids)) != len(person_ids) or len(set(region_ids)) != len(region_ids)
            or set(person_ids) != set(region_ids)):
        raise ValueError('Reference tables must match one-to-one.')
    group = {p['participant_id'] for p in people if p['sex'] == 'male'}
    return sorted(tissue_ml(row, REFERENCE_FIELDS) for row in records if row['Measure:volume'] in group)


def distribution(values):
    width = 50
    # Half-open bins; a final edge strictly beyond the largest volume includes all cases.
    edges = list(range(math.floor(values[0] / width) * width,
                       (math.floor(values[-1] / width) + 2) * width, width))
    counts = [0] * (len(edges) - 1)
    for value in values:
        counts[bisect.bisect_right(edges, value) - 1] += 1
    q25, _, q75 = quantiles(values, method='inclusive')
    return {
        'n': len(values), 'meanMl': round(mean(values), 4), 'sdMl': round(stdev(values), 4),
        'medianMl': round(median(values), 4), 'q25Ml': round(q25, 4), 'q75Ml': round(q75, 4),
        'binEdgesMl': edges, 'counts': counts,
    }


def scan_marker(path, reference):
    row, = rows(path, ',')
    value = tissue_ml(row, SCAN_FIELDS)
    return {'ml': round(value, 3), 'below': bisect.bisect_left(reference, value)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('participants', 'regions', 't1', 't2'):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    reference = reference_volumes(args.participants, args.regions)
    print(json.dumps({
        'reference': distribution(reference),
        'scan': {'t1': scan_marker(args.t1, reference), 't2': scan_marker(args.t2, reference)},
    }, indent=2))


if __name__ == '__main__':
    main()
