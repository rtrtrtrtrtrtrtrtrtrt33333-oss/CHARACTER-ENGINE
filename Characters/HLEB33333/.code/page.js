document.querySelectorAll('[data-text]').forEach(element => {
  const value = getComputedStyle(document.documentElement).getPropertyValue(element.dataset.text).trim();
  if (value) element.textContent = value.replace(/^['"]|['"]$/g, '');
});
document.querySelectorAll('.pc-audio').forEach(panel => {
  const button = panel.querySelector('[data-audio-toggle]'), audio = panel.querySelector('audio');
  if (!button || !audio) return;
  button.addEventListener('click', () => { if (!audio.src) return; audio.paused ? audio.play() : audio.pause(); });
  audio.addEventListener('play', () => { button.textContent = '❚❚'; });
  ['pause', 'ended'].forEach(type => audio.addEventListener(type, () => { button.textContent = '▶'; }));
});

const fitLayout = () => {
  const canvas = document.querySelector('.pc-page');
  if (!canvas) return;
  canvas.style.zoom = String(Math.min(1, window.innerWidth / 1920));
};
fitLayout();
addEventListener('resize', fitLayout);

const stickyPanels = [...document.querySelectorAll('[data-sticky]')];
const updateStickyPanels = () => {
  const canvas = document.querySelector('.pc-page');
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const scale = rect.width / 1920;
  stickyPanels.forEach(panel => {
    const x = Number(panel.dataset.stickyX || 0);
    const y = Number(panel.dataset.stickyY || 0);
    const areaY = Number(panel.dataset.stickyAreaY || y);
    const areaHeight = Number(panel.dataset.stickyAreaHeight || 720);
    const stickyTop = Number(panel.dataset.stickyTop || 20);
    panel.style.position = 'absolute'; panel.style.left = x + 'px'; panel.style.top = y + 'px';
    const panelHeight = panel.getBoundingClientRect().height / scale;
    const pageTop = rect.top + window.scrollY;
    const areaTop = pageTop + areaY * scale;
    const areaBottom = areaTop + areaHeight * scale - panelHeight * scale;
    const viewportMarker = window.scrollY + stickyTop;
    if (viewportMarker >= areaTop && viewportMarker <= areaBottom) {
      panel.style.position = 'fixed'; panel.style.left = (rect.left + x * scale) + 'px'; panel.style.top = stickyTop + 'px';
    } else if (viewportMarker > areaBottom) {
      panel.style.top = (areaY + areaHeight - panelHeight) + 'px';
    }
  });
};
addEventListener('scroll', updateStickyPanels, { passive: true });
addEventListener('resize', updateStickyPanels);
updateStickyPanels();
