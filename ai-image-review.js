const assetDirectory = new URL('./public/images/ai-review/', import.meta.url);
const assetVersion = new URL(import.meta.url).search;

const cases = [
  {
    id: 'posterior-fossa',
    tab: 'Posterior fossa',
    title: 'The space behind the brainstem',
    images: ['posterior-fossa-t2'],
    guide: 'On T2, fluid is bright. Find the fourth ventricle between the brainstem and the cerebellum.',
    astra: 'The bright fourth ventricle stays near the center on T2 slices 9–12. I can follow the fluid around the pons on both sides, and neither cerebellar hemisphere appears to press the ventricle sideways.',
    medgemma: 'MedGemma 2 recognized the posterior fossa on the T2 views.',
  },
  {
    id: 'pons',
    tab: 'Pons',
    title: 'Compare the pons on diffusion and ADC',
    images: ['pons-dwi', 'pons-adc'],
    guide: 'Look at the same part of the pons in both images. Restricted diffusion usually appears bright on the diffusion image and dark on the apparent diffusion coefficient (ADC) map.',
    astra: 'I see faint horizontal bands across both sides of the pons. On slices 9–11, I can’t find a discrete bright spot that lines up with a dark spot on ADC. The paired images give little support for restricted diffusion here.',
    medgemma: 'MedGemma 1.5 flagged a possible small area of restricted diffusion in the pons.',
  },
  {
    id: 'thalamus',
    tab: 'Thalamus',
    title: 'Check the actual thalamic level',
    images: ['thalamus-dwi', 'thalamus-adc'],
    guide: 'The paired thalami sit on either side of the third ventricle. Compare each side across the diffusion image and its matching ADC map.',
    astra: 'At slice 16, the thalami look similar on either side of the thin, central third ventricle. At the back of the left thalamus, I see no distinct bright spot on diffusion with a matching dark spot on ADC.',
    medgemma: 'MedGemma 2 first placed a left thalamic finding on lower slices through the brainstem. When shown the thalami, it found no convincing focal difference.',
  },
  {
    id: 'midline',
    tab: 'Midline',
    title: 'Follow the midline on T2 and FLAIR',
    images: ['midline-t2', 'midline-flair'],
    guide: 'The same fluid looks bright on T2 and dark on FLAIR. Follow the thin partition between the lateral ventricles in both views.',
    astra: 'The right lateral ventricle looks a little wider on this slice, but the thin partition between the two stays near the center on neighboring slices. I see no convincing shift or persistent right-sided patch in the white matter across the axial and coronal views.',
    medgemma: 'MedGemma 1.5 saw no conspicuous focal change on four FLAIR slices. MedGemma 2 suggested right frontal and parietal white matter changes and a slight midline shift on those images.',
  },
  {
    id: 'right-sinus',
    tab: 'Right sinus',
    title: 'One small spot in the right maxillary sinus',
    images: ['right-sinus-axial', 'right-sinus-coronal'],
    guide: 'The gold circles mark the same roughly 8 mm spot in the air space under the right cheek. Patient right is on the left of both images. In the coronal view, the spot sits along the sinus floor. Switch off Landmarks to see it without the circles.',
    astra: 'I can match the rounded bright spot on axial T2 slice 5 to the floor of the right sinus on coronal FLAIR slice 26. Most of the sinus still looks air-filled. A small mucus-retention cyst is one possibility, though a polyp or a fold of the lining can look similar.',
    medgemma: 'MedGemma 2 described the sinuses as clear. A separate visual review flagged the circled area.',
  },
];

const svgNamespace = 'http://www.w3.org/2000/svg';

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function svgElement(tag, attributes) {
  const node = document.createElementNS(svgNamespace, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

function calloutsFor(image) {
  const sides = [[], []];
  const positioned = image.landmarks.map((mark, i) => {
    const right = mark.x > .54 || (mark.x >= .46 && i % 2 === 1);
    const labelX = right ? (mark.x > .79 ? .70 : .90) : (mark.x < .21 ? .30 : .10);
    const point = { ...mark, labelX, labelY: mark.y };
    sides[Number(right)].push(point);
    return point;
  });

  for (const side of sides) {
    side.sort((a, b) => a.y - b.y);
    let previous = -.08;
    for (const point of side) {
      point.labelY = Math.max(.12, Math.min(.88, point.y), previous + .16);
      previous = point.labelY;
    }
    let next = 1.04;
    for (const point of [...side].reverse()) {
      point.labelY = Math.min(point.labelY, next - .16);
      next = point.labelY;
    }
  }
  return positioned;
}

function scanFigure(image, numbers) {
  const figure = element('figure', 'air-figure');
  const caption = element('figcaption', 'air-figure-heading');
  caption.append(element('strong', '', image.sequence), element('span', '', image.slice));
  figure.append(caption);

  const stage = element('div', 'air-scan-stage');
  const frame = element('div', 'air-scan-frame');
  frame.style.setProperty('--air-ratio', image.width / image.height);
  const img = element('img');
  const asset = new URL(image.file, assetDirectory);
  asset.search = assetVersion;
  img.src = asset.href;
  img.alt = image.alt;
  img.width = image.width;
  img.height = image.height;
  img.decoding = 'async';
  frame.append(img);

  const marks = element('div', 'air-callouts');
  marks.setAttribute('aria-hidden', 'true');
  const lines = svgElement('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true', focusable: 'false' });
  marks.append(lines);
  for (const mark of calloutsFor(image)) {
    if (mark.ring) {
      const ring = svgElement('ellipse', {
        cx: mark.x * 100, cy: mark.y * 100, rx: mark.ring.rx * 100, ry: mark.ring.ry * 100,
        class: 'air-focus-ring', 'vector-effect': 'non-scaling-stroke',
      });
      ring.dataset.landmark = mark.id;
      lines.append(ring);
      continue;
    }
    const line = svgElement('line', { x1: mark.labelX * 100, y1: mark.labelY * 100, x2: mark.x * 100, y2: mark.y * 100, 'vector-effect': 'non-scaling-stroke' });
    line.dataset.landmark = mark.id;
    lines.append(line);
    const target = element('i', 'air-target');
    target.dataset.landmark = mark.id;
    target.style.left = (mark.x * 100) + '%';
    target.style.top = (mark.y * 100) + '%';
    const number = element('span', 'air-marker', String(numbers.get(mark.id)));
    number.dataset.landmark = mark.id;
    number.style.left = (mark.labelX * 100) + '%';
    number.style.top = (mark.labelY * 100) + '%';
    marks.append(target, number);
  }
  frame.append(marks);
  stage.append(frame);
  figure.append(stage);
  const orientation = element('p', 'air-orientation');
  orientation.append(element('b', '', 'R'), document.createTextNode(' Patient right at left'),
    element('span', 'air-orientation-dot', '·'), document.createTextNode(image.orientationTop || 'Anterior at top'));
  figure.append(orientation);
  img.addEventListener('error', () => {
    frame.replaceChildren(element('span', 'air-missing', 'This image could not be loaded.'));
  }, { once: true });
  return figure;
}

function render(root, images) {
  root.innerHTML = `
    <section class="air-viewer" aria-labelledby="air-heading">
      <div class="air-heading"><h2 id="air-heading">Image review</h2></div>
      <div class="air-tablist" role="tablist" aria-label="Choose an anatomical comparison"></div>
      <div class="air-panel" id="air-case" role="tabpanel" tabindex="0"></div>
    </section>`;

  const nav = root.querySelector('.air-tablist');
  const panel = root.querySelector('.air-panel');
  let active = 0;
  let showLandmarks = true;

  function switchCase(index) {
    active = index;
    const item = cases[index];
    for (const [i, tab] of [...nav.children].entries()) {
      tab.setAttribute('aria-selected', String(i === index));
      tab.tabIndex = i === index ? 0 : -1;
    }
    panel.setAttribute('aria-labelledby', 'air-tab-' + item.id);
    panel.replaceChildren();
    const head = element('div', 'air-case-head');
    const copy = element('div');
    copy.append(element('h3', '', item.title), element('p', 'air-guide', item.guide));
    const toggle = element('label', 'air-toggle');
    const check = element('input');
    check.type = 'checkbox';
    check.checked = showLandmarks;
    toggle.append(check, element('span', 'air-switch'), document.createTextNode('Landmarks'));
    head.append(copy, toggle);

    const figures = element('div', 'air-figures');
    figures.classList.toggle('air-pair', item.images.length > 1);
    const unique = new Map();
    for (const key of item.images) {
      for (const mark of images[key].landmarks) unique.set(mark.id, mark);
    }
    const numbers = new Map([...unique.keys()].map((id, i) => [id, i + 1]));
    for (const key of item.images) figures.append(scanFigure(images[key], numbers));

    const legend = element('div', 'air-legend');
    legend.setAttribute('role', 'group');
    legend.setAttribute('aria-label', 'Highlight an anatomical landmark');
    let selected = null;
    const legendButtons = new Map();
    function highlight(id) {
      selected = selected === id ? null : id;
      for (const [key, button] of legendButtons) button.setAttribute('aria-pressed', String(key === selected));
      for (const mark of figures.querySelectorAll('[data-landmark]')) {
        mark.classList.toggle('air-muted-mark', selected !== null && mark.dataset.landmark !== selected);
      }
    }
    for (const [id, mark] of unique) {
      if (mark.ring) {
        legend.append(element('span', 'air-ring-legend', mark.label));
        continue;
      }
      const button = element('button', 'air-legend-item');
      button.type = 'button';
      button.setAttribute('aria-pressed', 'false');
      button.append(element('span', 'air-key', String(numbers.get(id))), document.createTextNode(mark.label));
      button.addEventListener('click', () => highlight(id));
      legendButtons.set(id, button);
      legend.append(button);
    }
    function visibility() {
      figures.classList.toggle('air-unmarked', !showLandmarks);
      legend.hidden = !showLandmarks;
    }
    check.addEventListener('change', () => {
      showLandmarks = check.checked;
      visibility();
    });
    visibility();

    const interpretation = element('div', 'air-comparison');
    for (const [model, observation] of [['GPT-6.3 Astra', item.astra], ['MedGemma', item.medgemma]]) {
      const reading = element('div');
      reading.append(element('h4', '', model), element('p', '', observation));
      interpretation.append(reading);
    }
    panel.append(head, figures, legend, interpretation);
  }

  for (const [i, item] of cases.entries()) {
    const tab = element('button', 'air-tab', item.tab);
    tab.type = 'button';
    tab.id = 'air-tab-' + item.id;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', 'air-case');
    tab.addEventListener('click', () => switchCase(i));
    nav.append(tab);
  }
  nav.addEventListener('keydown', (event) => {
    let next;
    if (event.key === 'ArrowRight') next = (active + 1) % cases.length;
    else if (event.key === 'ArrowLeft') next = (active + cases.length - 1) % cases.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = cases.length - 1;
    else return;
    event.preventDefault();
    switchCase(next);
    nav.children[next].focus();
  });
  const requested = new URLSearchParams(location.search).get('case');
  switchCase(Math.max(0, cases.findIndex(item => item.id === requested)));
  for (const link of document.querySelectorAll('.ai-case-link')) {
    const id = new URL(link.href).searchParams.get('case');
    const index = cases.findIndex(item => item.id === id);
    if (index < 0) continue;
    link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      switchCase(index);
      nav.children[index].focus({ preventScroll: true });
      root.scrollIntoView({ block: 'start' });
    });
  }
}

export async function initializeImageReview(root) {
  if (!root || root.dataset.airState) return;
  root.dataset.airState = 'loading';
  root.setAttribute('aria-busy', 'true');
  root.replaceChildren(element('p', 'air-loading', 'Loading MRI images…'));
  try {
    const index = new URL('images.json', assetDirectory);
    index.search = assetVersion;
    const response = await fetch(index);
    if (!response.ok) throw new Error('Image index unavailable');
    const images = await response.json();
    render(root, images);
    root.dataset.airState = 'ready';
  } catch {
    delete root.dataset.airState;
    const message = element('p', 'air-loading', 'The image review could not be loaded.');
    const retry = element('button', 'air-retry', 'Try again');
    retry.type = 'button';
    retry.addEventListener('click', () => initializeImageReview(root), { once: true });
    message.append(' ', retry);
    root.replaceChildren(message);
  } finally {
    root.removeAttribute('aria-busy');
  }
}
