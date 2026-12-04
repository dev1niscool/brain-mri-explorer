// The embedded viewer displays its own loading message once its HTML arrives.
(() => {
  const frame = document.querySelector('#brain2print-frame');
  const status = document.querySelector('#welcome-frame-status');
  const fallback = document.querySelector('#welcome-frame-link');
  if (!frame || !status || !fallback) return;

  let poll;
  let deadline;
  let ready = false;

  function stopWatching() {
    clearInterval(poll);
    clearTimeout(deadline);
    frame.removeEventListener('load', checkFrame);
  }

  function checkFrame() {
    const doc = frame.contentDocument;
    if (!doc?.getElementById('loading')) return;
    ready = true;
    status.hidden = true;
    stopWatching();
  }

  function watchFrame() {
    if (ready || !frame.getAttribute('src')) return;
    observer.disconnect();
    stopWatching();
    status.hidden = false;
    checkFrame();
    if (ready) return;
    frame.addEventListener('load', checkFrame);
    poll = setInterval(checkFrame, 125);
    deadline = setTimeout(() => {
      clearInterval(poll);
      fallback.hidden = false;
    }, 8000);
  }

  // Other atlas views can open before the home frame receives a URL.
  const observer = new MutationObserver(watchFrame);
  observer.observe(frame, { attributes: true, attributeFilter: ['src'] });
  watchFrame();
  window.addEventListener('pagehide', stopWatching);
  window.addEventListener('pageshow', event => { if (event.persisted) watchFrame(); });
})();
