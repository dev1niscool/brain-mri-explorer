const svgNamespace = 'http://www.w3.org/2000/svg';
const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const initialized = new WeakSet();

function svgElement(name, attributes, content) {
  const element = document.createElementNS(svgNamespace, name);
  for (const [attribute, value] of Object.entries(attributes)) element.setAttribute(attribute, value);
  if (content !== undefined) element.textContent = content;
  return element;
}

function validData({ reference, scan } = {}) {
  if (!reference || !scan) return false;
  const { n, meanMl, sdMl, medianMl, binEdgesMl: edges, counts } = reference;
  if (![meanMl, sdMl, medianMl].every(Number.isFinite) || sdMl <= 0 || !Number.isSafeInteger(n) || n <= 0) return false;
  if (!Array.isArray(edges) || !Array.isArray(counts) || !counts.length || counts.length + 1 !== edges.length) return false;
  const width = edges[1] - edges[0];
  if (width <= 0 || !edges.every((e, i) => Number.isFinite(e) && (i === 0 || e - edges[i - 1] === width))) return false;
  if (!counts.every(v => Number.isSafeInteger(v) && v >= 0) || counts.reduce((sum, v) => sum + v, 0) !== n) return false;
  return ['t1', 't2'].every(key => Number.isFinite(scan[key]?.ml) && Number.isSafeInteger(scan[key].below) && scan[key].below >= 0 && scan[key].below <= n);
}

function tickStep(interval) {
  const unit = 10 ** Math.floor(Math.log10(interval));
  return [1, 2, 2.5, 5, 10].find(step => step * unit >= interval) * unit;
}

function countTable({ counts, binEdgesMl: edges }) {
  const details = document.createElement('details');
  details.className = 'bv-counts';
  const summary = document.createElement('summary');
  summary.textContent = 'View histogram counts';
  const table = document.createElement('table');
  table.createCaption().textContent = 'Observed participants in each volume range';
  const head = table.createTHead().insertRow();
  for (const title of ['Brain tissue volume (mL)', 'Participants']) {
    const th = document.createElement('th');
    th.scope = 'col'; th.textContent = title; head.append(th);
  }
  const body = table.createTBody();
  counts.forEach((count, i) => {
    const row = body.insertRow();
    const label = document.createElement('th');
    label.scope = 'row';
    label.textContent = number.format(edges[i]) + (i === counts.length - 1 ? ' to ' : ' to <') + number.format(edges[i + 1]);
    row.append(label);
    row.insertCell().textContent = count;
  });
  details.append(summary, table);
  return details;
}

function drawChart(svg, width, { reference, scan }, selected) {
  const { binEdgesMl: edges, counts, meanMl, sdMl, medianMl, n } = reference;
  const binWidth = edges[1] - edges[0];
  const height = width < 500 ? 265 : 320;
  const left = width < 500 ? 30 : 39, right = width - 15, top = 55, bottom = height - 52;
  const first = edges[0], last = edges[edges.length - 1];
  const min = first + binWidth * Math.floor((Math.min(first, scan.t1.ml, scan.t2.ml) - first) / binWidth);
  const max = last + binWidth * Math.ceil((Math.max(last, scan.t1.ml, scan.t2.ml) - last) / binWidth);
  const peak = n * binWidth / (sdMl * Math.sqrt(2 * Math.PI));
  const yStep = Math.max(1, tickStep(Math.max(peak, ...counts) / 4));
  const yMax = Math.ceil(Math.max(peak, ...counts) / yStep) * yStep;
  const x = ml => left + (ml - min) / (max - min) * (right - left);
  const y = count => bottom - count / yMax * (bottom - top);
  const estimate = scan[selected].ml, markerX = x(estimate);
  const label = selected.toUpperCase() + ' · ' + number.format(Math.round(estimate)) + ' mL';

  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('height', height);
  svg.replaceChildren(
    svgElement('title', { id: 'bv-svg-title' }, 'Brain tissue volume distribution and selected scan estimate'),
    svgElement('desc', { id: 'bv-svg-desc' }, `Bars show ${n} observed reference measurements. The smooth line is a normal fit with mean ${number.format(meanMl)} mL and standard deviation ${number.format(sdMl)} mL, in expected participants per ${binWidth} mL. The median is ${number.format(medianMl)} mL. The vertical marker shows ${label}.`)
  );
  const text = (px, py, content, cls, anchor = 'start') => svg.append(svgElement('text', { x: px, y: py, class: cls, 'text-anchor': anchor }, content));
  text(left, 18, `Participants per ${binWidth} mL`, 'bv-axis-title');
  for (let t = 0; t <= yMax; t += yStep) {
    svg.append(svgElement('line', { x1: left, x2: right, y1: y(t), y2: y(t), class: 'bv-grid' }));
    text(left - 6, y(t) + 4, number.format(t), 'bv-axis-label', 'end');
  }

  counts.forEach((count, i) => {
    const bar = svgElement('rect', { x: x(edges[i]) + 1, y: y(count), width: Math.max(1, x(edges[i + 1]) - x(edges[i]) - 2), height: bottom - y(count), class: 'bv-bar' });
    bar.append(svgElement('title', {}, `${number.format(edges[i])}–${number.format(edges[i + 1])} mL · ${count} participants`));
    svg.append(bar);
  });
  const path = [];
  for (let i = 0; i <= 180; i++) {
    const ml = min + (max - min) * i / 180;
    const count = peak * Math.exp(-.5 * ((ml - meanMl) / sdMl) ** 2);
    path.push(`${i ? 'L' : 'M'}${x(ml).toFixed(2)} ${y(count).toFixed(2)}`);
  }
  svg.append(svgElement('path', { d: path.join(' '), class: 'bv-curve' }));
  const xStep = tickStep((max - min) / Math.max(2, Math.min(7, Math.floor((right - left) / 68))));
  for (let t = Math.ceil(min / xStep) * xStep; t <= max; t += xStep) {
    svg.append(svgElement('line', { x1: x(t), x2: x(t), y1: bottom, y2: bottom + 4, class: 'bv-grid' }));
    const anchor = x(t) > right - 15 ? 'end' : x(t) < left + 15 ? 'start' : 'middle';
    text(x(t), bottom + 21, number.format(t), 'bv-axis-label', anchor);
  }
  text((left + right) / 2, height - 5, 'Brain tissue volume (mL)', 'bv-axis-title', 'middle');

  svg.append(svgElement('line', { x1: markerX, x2: markerX, y1: top, y2: bottom, class: 'bv-marker' }));
  svg.append(svgElement('path', { d: `M${markerX} ${top - 4}l5 5-5 5-5-5z`, class: 'bv-diamond' }));
  const align = markerX < left + 57 ? 'start' : markerX > right - 57 ? 'end' : 'middle';
  text(markerX, top - 8, label, 'bv-marker-label', align);
}

export async function initializeBrainVolumeChart(root) {
  if (!root || initialized.has(root)) return;
  const plot = root.querySelector('[data-volume-plot]');
  const buttons = [...root.querySelectorAll('button[data-volume-marker]')];
  const status = root.querySelector('[data-volume-status]');
  if (!plot || !status || buttons.length !== 2 || !['t1', 't2'].every(key => buttons.some(b => b.dataset.volumeMarker === key))) return;
  initialized.add(root);

  try {
    const url = new URL('./public/data/brain-volume-comparison.json', import.meta.url);
    const response = await fetch(url);
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (!validData(data)) throw new Error();

    const svg = svgElement('svg', { class: 'bv-chart', role: 'img', 'aria-labelledby': 'bv-svg-title', 'aria-describedby': 'bv-svg-desc', width: '100%' });
    plot.replaceChildren(svg, countTable(data.reference));
    let selected = 't1', lastWidth = 0;
    function render(force = false) {
      const width = Math.round(svg.getBoundingClientRect().width);
      if (!width || (!force && width === lastWidth)) return;
      lastWidth = width;
      drawChart(svg, width, data, selected);
      buttons.forEach(button => { button.disabled = false; });
    }
    function select(key) {
      selected = key;
      buttons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.volumeMarker === key)));
      const { below } = data.scan[key];
      status.textContent = `${below} of ${data.reference.n} reference measurements were below the ${key.toUpperCase()} estimate (${Math.round(100 * below / data.reference.n)}%).`;
      render(true);
    }
    buttons.forEach(button => button.addEventListener('click', () => select(button.dataset.volumeMarker)));
    select(selected);
    new ResizeObserver(() => requestAnimationFrame(() => render())).observe(plot);
  } catch {
    initialized.delete(root);
    buttons.forEach(button => { button.disabled = true; });
    const retry = document.createElement('button');
    retry.type = 'button'; retry.className = 'bv-retry'; retry.textContent = 'Reload chart';
    retry.addEventListener('click', () => { retry.disabled = true; initializeBrainVolumeChart(root); }, { once: true });
    plot.replaceChildren('The distribution chart could not be loaded. ', retry);
  }
}
