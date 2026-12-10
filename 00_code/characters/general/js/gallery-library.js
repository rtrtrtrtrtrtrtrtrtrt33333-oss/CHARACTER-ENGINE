/* Character gallery library: assets/gallery/gallery.json is the source of truth. */
document.addEventListener('DOMContentLoaded', async () => {
  const grid = document.querySelector('[data-gallery-library]');
  if (!grid) return;

  try {
    const response = await fetch(new URL('../assets/gallery/gallery.json', window.location.href), { cache: 'no-store' });
    const entries = await response.json();
    if (!Array.isArray(entries)) throw new Error('Gallery manifest must be an array');
    entries.forEach((entry) => {
      const item = typeof entry === 'string' ? { src: entry } : entry;
      if (!item?.src) return;
      const image = document.createElement('img');
      image.src = /^(https?:|data:)/.test(item.src)
        ? item.src
        : new URL(`../assets/gallery/${item.src}`, window.location.href).href;
      image.alt = item.alt || '';
      image.loading = 'lazy';
      grid.append(image);
    });
  } catch (error) {
    console.warn('Character gallery could not load.', error);
  }

  const modal = document.createElement('div');
  modal.className = 'gallery-lightbox';
  modal.innerHTML = '<div class="lightbox-overlay"></div><div class="lightbox-content"><button class="lightbox-close" type="button" aria-label="Close">&times;</button><button class="lightbox-nav lightbox-prev" type="button" aria-label="Previous image">&#8249;</button><button class="lightbox-nav lightbox-next" type="button" aria-label="Next image">&#8250;</button><img class="lightbox-image" src="" alt=""></div>';
  document.body.append(modal);

  const view = modal.querySelector('.lightbox-image');
  const previous = modal.querySelector('.lightbox-prev');
  const next = modal.querySelector('.lightbox-next');
  let index = 0;
  const images = () => [...grid.querySelectorAll('img')];
  const close = () => { modal.classList.remove('active'); document.body.style.overflow = ''; };
  const open = (requestedIndex) => {
    const collection = images();
    if (!collection.length) return;
    index = (requestedIndex + collection.length) % collection.length;
    const image = collection[index];
    view.src = image.src; view.alt = image.alt;
    previous.hidden = next.hidden = collection.length < 2;
    modal.classList.add('active'); document.body.style.overflow = 'hidden';
  };
  grid.addEventListener('click', (event) => {
    const image = event.target.closest('img');
    if (image) open(images().indexOf(image));
  });
  modal.querySelector('.lightbox-overlay').addEventListener('click', close);
  modal.querySelector('.lightbox-close').addEventListener('click', close);
  previous.addEventListener('click', () => open(index - 1));
  next.addEventListener('click', () => open(index + 1));
  document.addEventListener('keydown', (event) => {
    if (!modal.classList.contains('active')) return;
    if (event.key === 'Escape') close();
    if (event.key === 'ArrowLeft') open(index - 1);
    if (event.key === 'ArrowRight') open(index + 1);
  });
});
