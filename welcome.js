// The home iframe owns its renderer. Hand the page back as soon as that frame
// has a surface or a loading message, with an in-place fallback on slow loads.
(() => {
  const html = document.documentElement;
  const screen = document.querySelector('#welcome-screen');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const minimum = 300;
  const deadline = 1000;
  let releaseTimer;
  let finishTimer;
  let frame;
  let status;
  let framePoll;
  let frameTimeout;
  let frameMounted = false;

  function done() {
    clearTimeout(releaseTimer);
    clearTimeout(finishTimer);
    html.removeAttribute('data-welcome');
    if (screen.contains(document.activeElement)) document.querySelector('.tab.active')?.focus({ preventScroll: true });
  }

  function leave(immediate = false) {
    if (!html.hasAttribute('data-welcome')) return;
    if (immediate || reduced.matches || document.hidden) {
      done();
      return;
    }
    if (html.dataset.welcome === 'leaving') return;
    if (!document.querySelector('main') && document.readyState === 'loading') return;
    html.dataset.welcome = 'leaving';
    screen.addEventListener('transitionend', done, { once: true });
    finishTimer = setTimeout(done, 220);
  }

  function handOff() {
    if (html.dataset.welcome !== 'opening') return;
    clearTimeout(releaseTimer);
    releaseTimer = setTimeout(leave, Math.max(0, minimum - performance.now()));
  }

  function stopWatchingFrame() {
    clearInterval(framePoll);
    clearTimeout(frameTimeout);
    frame?.removeEventListener('load', checkFrame);
  }

  function checkFrame() {
    if (!frame?.getAttribute('src')) return;
    try {
      const doc = frame.contentDocument;
      if (!doc || doc.URL === 'about:blank') return;
      // This node is present in the iframe's HTML, before any model download.
      // If navigation failed, let the browser/iframe present its own error UI.
      if (!doc.querySelector('#loading') && doc.readyState !== 'complete') return;
    } catch {
      // The browser can supply its own error document.
    }
    status.hidden = true;
    stopWatchingFrame();
    handOff();
  }

  function mountFrame() {
    if (frameMounted) return;
    frame = document.querySelector('#brain2print-frame');
    status = document.querySelector('#welcome-frame-status');
    if (!frame || !status) return;
    frameMounted = true;
    status.hidden = false;
    frame.addEventListener('load', checkFrame);
    framePoll = setInterval(checkFrame, 100);
    frameTimeout = setTimeout(() => {
      clearInterval(framePoll);
      // A slow document may still be about:blank. Keep its status visible and
      // its load listener active without continuing to poll a background tab.
      if (!status.hidden) document.querySelector('#welcome-frame-link').hidden = false;
    }, 8000);
    if (performance.now() >= deadline || (location.hash && location.hash !== '#brain2print')) handOff();
    checkFrame();
  }

  const observer = new MutationObserver(() => {
    mountFrame();
    if (frameMounted) observer.disconnect();
  });
  mountFrame();
  if (!frameMounted) observer.observe(document.documentElement, { childList: true, subtree: true });

  if (html.dataset.welcome === 'opening') {
    releaseTimer = setTimeout(leave, Math.max(0, deadline - performance.now()));
    document.addEventListener('focusin', (e) => {
      if (html.hasAttribute('data-welcome') && !screen.contains(e.target)) leave(true);
    });
    reduced.addEventListener('change', () => { if (reduced.matches) leave(true); });
  }
  window.addEventListener('pagehide', () => {
    done();
    observer.disconnect();
    stopWatchingFrame();
  });
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    done();
    if (frame && status && !status.hidden) {
      frame.addEventListener('load', checkFrame);
      document.querySelector('#welcome-frame-link').hidden = false;
      checkFrame();
    }
  });
})();
