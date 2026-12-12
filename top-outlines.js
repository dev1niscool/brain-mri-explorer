// The two displayed contours are the same projection, reflected about x = 0.
// Widths are measured on the source triangles before SVG simplification.
export async function initializeOutlines(root) {
  const response = await fetch(new URL('./public/data/top-outlines.json?v=1', import.meta.url));
  if (!response.ok) throw new Error('Outline data unavailable.');
  const profiles = await response.json();
  const find = selector => root.querySelector(selector);
  const buttons = root.querySelectorAll('[data-profile], [data-level]');
  const marker = find('[data-width-line]');
  const result = find('[data-width-note]');
  const mirror = find('[data-show-mirror]');
  const levels = ['At the front', 'Near the middle', 'At the back'];
  let profile = 'b2p', level = 2;

  function update() {
    const model = profiles[profile];
    const [left, right] = model.levels[level];
    const gap = Math.abs(right + left);
    const side = right + left > 0 ? 'right' : 'left';
    root.dataset.model = profile;
    find('#projected-edge').setAttribute('d', model.path);
    find('[data-mirror]').setAttribute('d', model.path);
    marker.setAttribute('transform', 'translate(0 ' + (level-1)*45 + ')');
    const line = find('[data-span]');
    line.setAttribute('x1', left);
    line.setAttribute('x2', right);
    find('[data-left-end]').setAttribute('cx', left);
    find('[data-right-end]').setAttribute('cx', right);
    for (const button of buttons) {
      const pressed = button.dataset.profile ? button.dataset.profile === profile : Number(button.dataset.level) === level;
      button.setAttribute('aria-pressed',String(pressed));
    }
    const comparison = gap <= 1 ? 'the two sides extend about equally far from the midline (within 1 mm).'
      : 'the '+side+' edge reaches about '+Math.round(gap)+' mm farther out from the midline.';
    result.textContent = levels[level]+', '+comparison;
    find('[data-mirror]').style.display = mirror.checked ? '' : 'none';
  }
  for (const button of buttons) {
    button.addEventListener('click', () => {
      if (button.dataset.profile) profile = button.dataset.profile;
      else level = Number(button.dataset.level);
      update();
    });
  }
  mirror.addEventListener('change',update);
  update();
  root.hidden = false;
}
