/** Play the existing printer vignette on request, after its preview is ready. */
export class PrintIntro {
  constructor(stage) {
    this.stage = stage;
    this.overlay = stage.querySelector('#print-intro');
    this.content = stage.querySelector('#print-content');
    this.image = stage.querySelector('#printer-head-preview');
    this.trigger = stage.querySelector('.print-animation-trigger');
    this.motion = matchMedia('(prefers-reduced-motion: reduce)');
    this.trigger.addEventListener('click', () => {
      if (this.overlay.hidden) this.play();
      else this.finish();
    });
    this.motion.addEventListener('change', () => {
      if (this.motion.matches) this.finish();
    });
    document.addEventListener('keydown', event => {
      if (!this.overlay.hidden && event.key === 'Escape') {
        event.preventDefault();
        this.finish();
      }
    });
  }

  setActive(active) {
    if (!active) this.finish();
  }

  async setPreview(url) {
    this.image.src = url;
    try {
      await this.image.decode();
      this.trigger.disabled = false;
    } catch {
      this.trigger.hidden = true;
    }
  }

  play() {
    if (this.motion.matches || this.trigger.disabled) return;
    this.trigger.textContent = 'End animation';
    this.content.inert = true;
    this.overlay.hidden = false;
    this.stage.classList.add('is-printing');
    this.timer = setTimeout(() => this.finish(), 1300);
  }

  finish() {
    clearTimeout(this.timer);
    this.stage.classList.remove('is-printing');
    this.overlay.hidden = true;
    this.content.inert = false;
    this.trigger.textContent = 'Play printer animation';
  }
}
