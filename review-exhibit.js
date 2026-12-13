import {icon} from './studio-kit.js?v=2';

// These links stay ordinary page routes. Scrolling updates the reading position
// without adding history entries or changing the open research comparison.
function chapterNavigation(view) {
  const nav = view.querySelector('.review-nav');
  const links = [...nav.querySelectorAll('a')];
  const chapters = links.map(link => view.querySelector(link.dataset.heading));
  const compact = nav.querySelector('.review-compact');
  const select = compact.querySelector('select');
  links.forEach(link => select.add(new Option(link.textContent, link.hash)));
  const previous = compact.querySelector('[data-prev]');
  const next = compact.querySelector('[data-next]');
  previous.innerHTML = icon('left');
  next.innerHTML = icon('next');
  let current = links.findIndex(link => link.hasAttribute('aria-current'));
  select.onchange = () => links[select.selectedIndex].click();
  previous.onclick = () => links[current - 1]?.click();
  next.onclick = () => links[current + 1]?.click();

  // A second click on the same hash won't trigger the router's hashchange.
  nav.addEventListener('click', event => {
    const link = event.target.closest('a');
    if (!link || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey ||
        event.shiftKey || event.altKey || link.hash !== location.hash) return;
    event.preventDefault();
    const heading = chapters[links.indexOf(link)];
    heading.focus({preventScroll:true});
    if (heading === chapters[0]) window.scrollTo({top:0});
    else heading.scrollIntoView({block:'start'});
  });

  let queued = false;
  function update() {
    queued = false;
    if (view.hidden) return;
    const threshold = nav.getBoundingClientRect().bottom + Math.max(48, innerHeight * .12);
    let index = 0;
    for (let i = 1; i < chapters.length; i++) {
      if (chapters[i].getBoundingClientRect().top > threshold) break;
      index = i;
    }
    if (innerHeight + scrollY >= document.documentElement.scrollHeight - 3) index = links.length - 1;
    if (index === current) return;
    links[current]?.removeAttribute('aria-current');
    current = index;
    links[index].setAttribute('aria-current', 'location');
    nav.style.setProperty('--chapter', index);
    select.selectedIndex = index;
    previous.disabled = index === 0;
    next.disabled = index === links.length - 1;
  }
  function queue() {
    if (!queued && !view.hidden) {
      queued = true;
      requestAnimationFrame(update);
    }
  }
  window.addEventListener('scroll', queue, {passive:true});
  new ResizeObserver(queue).observe(view);
  update();
}

function labelComparison(view) {
  const pair = view.querySelector('.ai-seg-pair');
  const range = pair.querySelector('input');
  const [plain, labels] = pair.querySelectorAll('div span');
  function reveal() {
    pair.style.setProperty('--split', range.value + '%');
    const percent = range.valueAsNumber;
    plain.hidden = percent < 24;
    labels.hidden = percent > 57;
    range.setAttribute('aria-valuetext', 'Overlay visible on ' + (100 - percent) + '% of the image');
  }
  range.addEventListener('input', reveal);
  reveal();
}

export function initializeReading(view) {
  if (view.dataset.reading) return;
  view.dataset.reading = 'ready';
  chapterNavigation(view);
  labelComparison(view);
  function referenceNote() {
    if (location.hash === '#skull-measurements') view.querySelector('.ai-skull-note').open = true;
  }
  window.addEventListener('hashchange', referenceNote);
  referenceNote();
}
