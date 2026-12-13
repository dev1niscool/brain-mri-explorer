import {icon} from './studio-kit.js?v=2';
import {regionFromSlug} from './atlas-regions.js?v=2';
import {initializeReading} from './review-exhibit.js?v=2';

const assetDirectory = new URL('./public/images/ai-review/', import.meta.url);
const assetVersion = new URL(import.meta.url).search;

const cases = [
  {
    id: 'posterior-fossa',
    tab: 'Posterior fossa',
    title: 'Behind the brainstem',
    images: ['posterior-fossa-t2'],
    guide: 'Fluid looks bright on T2. Find the fourth ventricle between the brainstem and the cerebellum.',
    visual: 'The bright fourth ventricle stays close to the center on slices 9–12. Fluid is visible on both sides of the pons. Neither side of the cerebellum appears to push the ventricle sideways.',
    medgemma: 'MedGemma 2 recognized the posterior fossa on these T2 views.',
    region: 'fourth-ventricle',
  },
  {
    id: 'pons',
    tab: 'Pons',
    title: 'Two views of the pons',
    images: ['pons-dwi', 'pons-adc'],
    views: ['DWI', 'ADC'],
    guide: 'Compare the same spot on both images. Restricted diffusion usually looks bright on diffusion-weighted imaging (DWI) and dark on the apparent diffusion coefficient (ADC) map.',
    visual: 'Faint bands cross both sides of the pons. On slices 9–11, no distinct bright spot matches a dark spot on ADC. The images give little support for restricted diffusion here.',
    medgemma: 'MedGemma 1.5 flagged a possible small area of restricted diffusion in the pons.',
    region: 'brainstem',
  },
  {
    id: 'thalamus',
    tab: 'Thalamus',
    title: 'Finding the thalami',
    images: ['thalamus-dwi', 'thalamus-adc'],
    views: ['DWI', 'ADC'],
    guide: 'The thalami sit on either side of the third ventricle. Compare each side across the diffusion image and the matching ADC map.',
    visual: 'The thalami look similar on slice 16. At the back of the left thalamus, no distinct bright spot on diffusion matches a dark spot on ADC.',
    medgemma: 'MedGemma 2 first placed a left thalamic observation on lower slices through the brainstem. Shown the thalami, it found no convincing focal difference.',
    region: 'thalamus',
  },
  {
    id: 'midline',
    tab: 'Midline',
    title: 'Following the midline',
    images: ['midline-t2', 'midline-flair'],
    views: ['T2', 'FLAIR'],
    guide: 'The same fluid looks bright on T2 and dark on FLAIR. Follow the thin partition between the lateral ventricles in both views.',
    visual: 'The right lateral ventricle looks slightly wider here. The partition stays near the center on neighboring slices. The axial and coronal views show no convincing shift or persistent right-sided white matter patch.',
    medgemma: 'MedGemma 1.5 saw no conspicuous focal change on four FLAIR slices. MedGemma 2 suggested right frontal and parietal white matter changes and a slight shift.',
    region: 'lateral-ventricles',
  },
  {
    id: 'right-sinus',
    tab: 'Right sinus',
    title: 'A spot in the right sinus',
    images: ['right-sinus-axial', 'right-sinus-coronal'],
    views: ['Axial', 'Coronal'],
    guide: 'The gold circles mark a roughly 8 mm spot in the air space under the right cheek. Turn off Landmarks to see both images without the circles.',
    visual: 'The rounded bright spot on axial T2 slice 5 lines up with the floor of the right sinus on coronal FLAIR slice 26. Most of the sinus looks air-filled. The cause of the spot is uncertain.',
    medgemma: 'MedGemma 2 described the sinuses as clear. A separate image review flagged the circled area.',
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

  // A pair can be as small as 123 px per image on a narrow phone.
  const gap = .22;
  for (const side of sides) {
    side.sort((a, b) => a.y - b.y);
    let previous = .12 - gap;
    for (const point of side) {
      point.labelY = Math.max(.12, Math.min(.88, point.y), previous + gap);
      previous = point.labelY;
    }
    let next = .88 + gap;
    for (const point of [...side].reverse()) {
      point.labelY = Math.min(point.labelY, next - gap);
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
    const number = element('button', 'air-marker', String(numbers.get(mark.id)));
    number.type = 'button';
    number.setAttribute('aria-label', 'Highlight ' + mark.label + ' on ' + image.sequence);
    number.setAttribute('aria-pressed', 'false');
    number.dataset.landmark = mark.id;
    number.style.left = (mark.labelX * 100) + '%';
    number.style.top = (mark.labelY * 100) + '%';
    marks.append(target, number);
  }
  frame.append(marks);
  stage.append(frame);
  figure.append(stage);
  const orientation = element('p', 'air-orientation');
  orientation.append(element('b', '', 'R'), document.createTextNode(' Right on left'),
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
      <h2 id="air-heading">Annotated images</h2>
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
    const plate = element('div', 'air-plate');
    const controls = element('div', 'air-controls');
    const toggle = element('label', 'air-toggle');
    const check = element('input');
    check.type = 'checkbox';
    check.checked = showLandmarks;
    toggle.append(check, element('span', 'air-switch'), document.createTextNode('Landmarks'));
    controls.append(toggle);

    const figures = element('div', 'air-figures');
    const unique = new Map();
    for (const key of item.images) {
      for (const mark of images[key].landmarks) unique.set(mark.id, mark);
    }
    const numbers = new Map([...unique.keys()].map((id, i) => [id, i + 1]));
    for (const key of item.images) figures.append(scanFigure(images[key], numbers));
    if (item.views) {
      const choice = element('div', 'studio-switch air-choice');
      choice.setAttribute('role', 'group');
      choice.setAttribute('aria-label', 'Show a pair or enlarge one image');
      function show(index) {
        [...choice.children].forEach((b, i) => b.setAttribute('aria-pressed', String(index === i)));
        [...figures.children].forEach((f, i) => f.hidden = index !== 0 && index !== i + 1);
        figures.classList.toggle('air-pair', index === 0);
      }
      ['Both', ...item.views].forEach((text, i) => {
        const b = element('button', '', text);
        b.type = 'button';
        b.addEventListener('click', () => show(i));
        choice.append(b);
      });
      show(0);
      controls.prepend(choice);
    } else {
      const caption = element('span', 'air-slice');
      caption.innerHTML = icon('scan');
      const {sequence, slice} = images[item.images[0]];
      const count = slice.replace('Native slice ', '').replace(' of ', ' / ');
      const text = element('span');
      text.append(sequence + ' · ', element('span', 'air-slice-word', 'Slice '), count);
      caption.append(text);
      caption.title = slice;
      controls.prepend(caption);
      figures.querySelector('.air-figure-heading').hidden = true;
    }

    const legend = element('div', 'air-legend');
    legend.setAttribute('role', 'group');
    legend.setAttribute('aria-label', 'Highlight a landmark on the images');
    let selected = null;
    const marks = [...figures.querySelectorAll('[data-landmark]')];
    function highlight(id) {
      selected = selected === id ? null : id;
      for (const mark of marks) {
        const match = mark.dataset.landmark === selected;
        if (mark.matches('button')) mark.setAttribute('aria-pressed', String(match));
        mark.classList.toggle('air-muted-mark', selected !== null && !match);
        mark.classList.toggle('air-selected-mark', match);
      }
    }
    for (const [id, mark] of unique) {
      if (mark.ring) {
        legend.append(element('span', 'air-ring-legend', mark.label));
        continue;
      }
      const button = element('button', 'air-legend-item');
      button.type = 'button';
      button.dataset.landmark = id;
      button.setAttribute('aria-pressed', 'false');
      button.append(element('span', 'air-key', String(numbers.get(id))), document.createTextNode(mark.label));
      marks.push(button);
      legend.append(button);
    }
    for (const button of marks.filter(mark => mark.matches('button'))) {
      button.addEventListener('click', () => highlight(button.dataset.landmark));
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
    plate.append(controls, figures, legend);

    const copy = element('div', 'air-copy');
    const counter = element('span', 'air-index', 'View ' + String(index + 1).padStart(2, '0') + ' / ' + String(cases.length).padStart(2, '0'));
    const interpretation = element('div', 'air-comparison');
    for (const [name, observation] of [['Image review', item.visual], ['MedGemma', item.medgemma]]) {
      const reading = element('div');
      reading.append(element('h4', '', name), element('p', '', observation));
      interpretation.append(reading);
    }
    copy.append(counter, element('h3', '', item.title), element('p', 'air-guide', item.guide), interpretation);
    const region = regionFromSlug(item.region);
    if (region) {
      const link = element('a', 'air-atlas-link');
      link.href = '#region-' + region.slug;
      link.innerHTML = icon('cube') + region.name + ' in 3D ' + icon('right');
      copy.append(link);
    }
    panel.replaceChildren(plate, copy);
  }

  for (const [i, item] of cases.entries()) {
    const tab = element('button', 'air-tab');
    const thumb = element('img');
    thumb.width = thumb.height = 44;
    thumb.alt = '';
    const src = new URL(images[item.images[0]].file, assetDirectory);
    src.search = assetVersion;
    thumb.src = src.href;
    tab.append(thumb, element('span', '', item.tab));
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
  initializeReading(root.closest('#view-ai-interpretation'));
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
