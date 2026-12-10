/* Classic / Legacy preset — local character behaviour. */

(function () {
    function getVar(varName) {
        return getComputedStyle(document.documentElement)
            .getPropertyValue(varName)
            .trim();
    }

    function getText(varName) {
        return getVar(varName)
            .replace(/^['"]|['"]$/g, '')
            .replace(/\\'/g, "'")
            .replace(/\\"/g, '"');
    }

    function getUrl(varName) {
        return cleanLink(getVar(varName));
    }

    function cleanLink(value) {
        return value
            .replace(/^url\(['"]?/, '')
            .replace(/['"]?\)$/, '')
            .replace(/^['"]|['"]$/g, '');
    }

    function isExternalUrl(url) {
        return /^(https?:|mailto:|data:|#)/.test(url) || url.startsWith('/');
    }

    function resolveDataUrl(url) {
        if (!url || isExternalUrl(url)) return url;

        return new URL(url, new URL('../assets/data/', window.location.href)).href;
    }

    function applyUrlVar(varName) {
        const url = resolveDataUrl(getUrl(varName));
        if (!url) return;

        document.documentElement.style.setProperty(varName, `url("${url}")`);
    }

    function getProjectRootUrl() {
        const currentUrl = new URL(window.location.href);
        const path = currentUrl.pathname;
        const folders = [
            '/Navigation/',
            '/Characters/',
            '/Regions/',
            '/Empires/',
            '/Timelines/',
            '/Aspects/',
            '/00_code/',
        ];

        for (const folder of folders) {
            const index = path.indexOf(folder);
            if (index !== -1) {
                return new URL(path.slice(0, index + 1), currentUrl);
            }
        }

        return new URL('./', currentUrl);
    }

    function resolveProjectLink(url) {
        if (/^(https?:|mailto:|data:|#)/.test(url) || url.startsWith('./') || url.startsWith('../') || url.startsWith('/')) {
            return url;
        }

        return new URL(url, getProjectRootUrl()).href;
    }

    function applyTexts() {
        document.querySelectorAll('[data-text]').forEach((el) => {
            const variable = el.getAttribute('data-text');
            const text = getText(variable);
            if (text) el.textContent = text;

            if (['--trivia', '--quote'].includes(variable) && text.includes('|')) {
                el.replaceChildren();
                text.split('|').forEach((line, index) => {
                    if (index) el.append(document.createElement('br'));
                    el.append(document.createTextNode(line.trim()));
                });
            }
        });
    }

    function applyLinks() {
        document.querySelectorAll('[data-link]').forEach((el) => {
            const url = getUrl(el.getAttribute('data-link'));
            if (!url) return;

            if (el.tagName === 'A') {
                el.href = resolveProjectLink(url);
                return;
            }

            el.src = resolveDataUrl(url);
        });

        document.querySelectorAll('source[data-link]').forEach((source) => {
            const url = getUrl(source.getAttribute('data-link'));
            if (!url) return;

            source.src = resolveDataUrl(url);

            const media = source.parentElement;
            if (media?.tagName === 'AUDIO' || media?.tagName === 'VIDEO') {
                media.load();
            }
        });
    }

    function applyAll() {
        applyTexts();
        applyUrlVar('--page-background');
        applyUrlVar('--background-main-pattern');
        applyLinks();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', applyAll);
    } else {
        applyAll();
    }
})();


document.addEventListener('DOMContentLoaded', () => {
  const galleryGrid = document.querySelector('.gallery-grid');
  if (!galleryGrid) return;

  const images = [...galleryGrid.querySelectorAll('img')];
  if (!images.length) return;

  const modal = document.createElement('div');
  modal.className = 'gallery-lightbox';
  modal.innerHTML = `
    <div class="lightbox-overlay"></div>
    <div class="lightbox-content">
      <button class="lightbox-close" type="button" aria-label="Close">&times;</button>
      <button class="lightbox-nav lightbox-prev" type="button" aria-label="Previous image">‹</button>
      <button class="lightbox-nav lightbox-next" type="button" aria-label="Next image">›</button>
      <img class="lightbox-image" src="" alt="">
    </div>
  `;
  document.body.appendChild(modal);

  const lightboxImage = modal.querySelector('.lightbox-image');
  const overlay = modal.querySelector('.lightbox-overlay');
  const closeBtn = modal.querySelector('.lightbox-close');
  const prevBtn = modal.querySelector('.lightbox-prev');
  const nextBtn = modal.querySelector('.lightbox-next');

  let currentImageIndex = 0;
  const hasMultiple = images.length > 1;

  function openLightbox(index) {
    if (index < 0 || index >= images.length) return;

    currentImageIndex = index;
    const img = images[index];
    lightboxImage.src = img.src;
    lightboxImage.alt = img.alt || '';
    modal.classList.add('active');
    document.body.style.overflow = 'hidden';
    prevBtn.style.display = hasMultiple ? 'flex' : 'none';
    nextBtn.style.display = hasMultiple ? 'flex' : 'none';
  }

  function closeLightbox() {
    modal.classList.remove('active');
    document.body.style.overflow = '';
  }

  function showPrevious() {
    openLightbox(currentImageIndex > 0 ? currentImageIndex - 1 : images.length - 1);
  }

  function showNext() {
    openLightbox(currentImageIndex < images.length - 1 ? currentImageIndex + 1 : 0);
  }

  images.forEach((img, index) => {
    img.style.cursor = 'pointer';
    img.addEventListener('click', (e) => {
      e.preventDefault();
      openLightbox(index);
    });
  });

  overlay.addEventListener('click', closeLightbox);
  closeBtn.addEventListener('click', closeLightbox);
  prevBtn.addEventListener('click', (e) => { e.stopPropagation(); showPrevious(); });
  nextBtn.addEventListener('click', (e) => { e.stopPropagation(); showNext(); });
  lightboxImage.addEventListener('click', (e) => e.stopPropagation());

  document.addEventListener('keydown', (e) => {
    if (!modal.classList.contains('active')) return;

    if (e.key === 'Escape') closeLightbox();
    else if (e.key === 'ArrowLeft') showPrevious();
    else if (e.key === 'ArrowRight') showNext();
  });
});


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


(function () {
    const valueFromYaml = (source, key) => {
        const match = source.match(new RegExp(`^\\s*${key}\\s*:\\s*["']?([^"'\\r\\n]+)`, 'm'));
        return match?.[1].trim() || '';
    };

    function characterName() {
        const title = document.title.trim();
        const fromTitle = title.replace(/\s*[-—|]\s*Character Profile.*$/i, '').trim();
        if (fromTitle && fromTitle.toLowerCase() !== 'character profile') return fromTitle;
        const parts = decodeURIComponent(window.location.pathname).split('/').filter(Boolean);
        return parts.at(-3) || parts.at(-2) || 'Character profile';
    }

    async function applyHeaderTemplate() {
        try {
            const characterYaml = await fetch(new URL('../.character/character.yaml', window.location.href), { cache: 'no-store' }).then((response) => response.ok ? response.text() : '');
            const headerId = valueFromYaml(characterYaml, 'header');
            if (!/^[a-z0-9-]+$/i.test(headerId)) return;
            const base = new URL(`../../../Headers/${headerId}/`, window.location.href);
            const headerYaml = await fetch(new URL('header.yaml', base), { cache: 'no-store' }).then((response) => response.ok ? response.text() : '');
            const background = valueFromYaml(headerYaml, 'background') || 'assets/header-background.gif';
            const logo = valueFromYaml(headerYaml, 'logo') || 'assets/name.png';
            const stylesheet = valueFromYaml(headerYaml, 'stylesheet');
            const banner = document.querySelector('.header-banner > img');
            const logoImage = document.querySelector('.logo-holder img');
            if (banner) banner.src = new URL(background, base).href;
            if (logoImage) logoImage.src = new URL(logo, base).href;
            if (stylesheet) {
                let link = document.querySelector('#character-header-template-style');
                if (!link) { link = document.createElement('link'); link.id = 'character-header-template-style'; link.rel = 'stylesheet'; document.head.append(link); }
                link.href = new URL(stylesheet, base).href;
            }
        } catch { /* Existing static header assets remain as a safe fallback. */ }
    }

    function buildSidebar(name) {
        document.querySelector('.character-page-sidebar')?.remove();
        document.querySelector('.hero-layout')?.setAttribute('id', 'hero');
        const sidebar = document.createElement('aside');
        sidebar.className = 'character-page-sidebar';
        sidebar.setAttribute('aria-label', 'Character sections');
        const profile = document.createElement('div');
        profile.className = 'character-page-sidebar-profile';
        const icon = document.createElement('img');
        icon.src = new URL('../assets/icon.png', window.location.href).href;
        icon.alt = '';
        const label = document.createElement('span');
        label.textContent = name;
        profile.append(icon, label);
        const nav = document.createElement('nav');
        [['Hero', '#hero'], ['Description', '#description'], ['Appearance', '#appearance'], ['Information', '#information'], ['Gallery', '#gallery']].forEach(([labelText, href]) => {
            const link = document.createElement('a');
            link.href = href;
            link.textContent = labelText;
            nav.append(link);
        });
        sidebar.append(profile, nav);
        document.querySelector('header')?.after(sidebar);
    }

    function updateHeaderScroll() {
        const progress = Math.max(0, Math.min(window.scrollY / 250, 1));
        document.documentElement.style.setProperty('--scroll', progress);
    }

    function buildHeader() {
        document.querySelectorAll('.external-site-nav, .external-site-sidebar').forEach((item) => item.remove());
        document.querySelector('.sidebar:not(.site-main-sidebar)')?.remove();
        const nav = document.querySelector('.header-nav');
        if (!nav) return;
        const name = characterName();
        const title = document.createElement('span');
        title.className = 'engine-character-name';
        title.textContent = name;
        nav.replaceChildren(title);
        buildSidebar(name);
        /* Header assets are local to this character. */
    }

    window.addEventListener('scroll', updateHeaderScroll, { passive: true });
    window.addEventListener('pageshow', updateHeaderScroll);
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => { buildHeader(); updateHeaderScroll(); });
    } else {
        buildHeader();
        updateHeaderScroll();
    }
}());

document.addEventListener('DOMContentLoaded', () => {
  // The quote belongs to the character introduction; keep playlist markup as
  // the source so existing pages need no individual HTML migration.
  document.querySelectorAll('.playlist-quote').forEach((quote) => {
    const hero = document.querySelector('.hero-layout');
    if (!hero || document.querySelector('.hero-quote')) return;
    quote.classList.remove('playlist-quote');
    quote.classList.add('hero-quote');
    hero.insertAdjacentElement('afterend', quote);
  });

  const ICONS = {
    play: '▶',
    pause: '⏸',
    prev: '⏮',
    next: '⏭',
  };

  const playlistRoots = [...document.querySelectorAll('.playlist-layout')]
    .filter((root) => root.querySelector('.track'));

  if (!playlistRoots.length && document.querySelector('.track')) {
    playlistRoots.push(document);
  }

  let activePlayer = null;

  playlistRoots.forEach((root) => {
    const tracks = [...root.querySelectorAll('.track')];
    if (!tracks.length) return;

    const nowPlayingTrack = root.querySelector('.now-playing-track');
    const nowPlayingArtist = root.querySelector('.now-playing-artist');
    const playPauseBtn = root.querySelector('.play-pause-btn');
    const prevBtn = root.querySelector('.prev-btn');
    const nextBtn = root.querySelector('.next-btn');
    const progressBar = root.querySelector('.progress-bar');
    const progressFill = root.querySelector('.progress-fill');
    const progressTimeStart = root.querySelector('.progress-time-start');
    const progressTimeEnd = root.querySelector('.progress-time-end');

    let currentAudio = null;
    let currentTrack = null;
    let isPlaying = false;
    let progressInterval = null;

    function formatTime(seconds) {
      if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
      const mins = Math.floor(seconds / 60);
      const secs = Math.floor(seconds % 60);
      return `${mins}:${secs.toString().padStart(2, '0')}`;
    }

    function updateNowPlaying(trackName, trackArtist) {
      if (nowPlayingTrack) nowPlayingTrack.textContent = trackName || 'No track playing';
      if (nowPlayingArtist) nowPlayingArtist.textContent = trackArtist || '-';
    }

    function updateProgress() {
      if (!currentAudio || !progressFill || !progressTimeStart || !progressTimeEnd) return;

      if (!Number.isFinite(currentAudio.duration) || currentAudio.duration <= 0) {
        progressFill.style.width = '0%';
        progressTimeStart.textContent = formatTime(currentAudio.currentTime || 0);
        progressTimeEnd.textContent = '0:00';
        return;
      }

      const progress = (currentAudio.currentTime / currentAudio.duration) * 100;
      progressFill.style.width = `${progress}%`;
      progressTimeStart.textContent = formatTime(currentAudio.currentTime);
      progressTimeEnd.textContent = formatTime(currentAudio.duration);
    }

    function startProgressTracking() {
      clearInterval(progressInterval);
      progressInterval = setInterval(updateProgress, 100);
    }

    function stopProgressTracking() {
      clearInterval(progressInterval);
      progressInterval = null;
    }

    function setPlayButtons(activeTrack) {
      root.querySelectorAll('.track-play').forEach((btn) => {
        btn.textContent = ICONS.play;
      });

      if (activeTrack) {
        const button = activeTrack.querySelector('.track-play');
        if (button) button.textContent = ICONS.pause;
      }
    }

    function stopCurrentTrack(resetTime = true) {
      if (!currentAudio || !currentTrack) return;

      currentAudio.pause();
      if (resetTime) currentAudio.currentTime = 0;
      currentTrack.classList.remove('playing');
      isPlaying = false;
      if (playPauseBtn) playPauseBtn.textContent = ICONS.play;
      setPlayButtons(null);
      stopProgressTracking();
    }

    function pauseTrack() {
      stopCurrentTrack(false);
    }

    function playTrack(track) {
      const audio = track.querySelector('.audio-player');
      if (!audio) return;

      if (activePlayer && activePlayer !== player) {
        activePlayer.stopCurrentTrack(false);
      }
      activePlayer = player;

      const trackName = track.querySelector('.track-name')?.textContent || 'Unknown track';
      const trackArtist = track.querySelector('.track-artist')?.textContent || '-';

      if (currentAudio && currentTrack && currentTrack !== track) {
        stopCurrentTrack(true);
      }

      currentAudio = audio;
      currentTrack = track;
      isPlaying = true;

      updateNowPlaying(trackName, trackArtist);
      track.classList.add('playing');
      if (playPauseBtn) playPauseBtn.textContent = ICONS.pause;
      setPlayButtons(track);

      audio.play().then(() => {
        updateProgress();
        startProgressTracking();
      }).catch((error) => {
        isPlaying = false;
        track.classList.remove('playing');
        if (playPauseBtn) playPauseBtn.textContent = ICONS.play;
        setPlayButtons(null);
        stopProgressTracking();
        console.error('Error playing audio:', error);
      });

      audio.onended = playNext;
    }

    function togglePlayPause() {
      if (!currentAudio) {
        playTrack(tracks[0]);
        return;
      }

      if (isPlaying) {
        pauseTrack();
        return;
      }

      isPlaying = true;
      currentTrack?.classList.add('playing');
      if (playPauseBtn) playPauseBtn.textContent = ICONS.pause;
      setPlayButtons(currentTrack);

      currentAudio.play().then(startProgressTracking).catch((error) => {
        isPlaying = false;
        currentTrack?.classList.remove('playing');
        if (playPauseBtn) playPauseBtn.textContent = ICONS.play;
        setPlayButtons(null);
        console.error('Error playing audio:', error);
      });
    }

    function playNext() {
      const currentIndex = currentTrack ? tracks.indexOf(currentTrack) : -1;
      playTrack(tracks[(currentIndex + 1) % tracks.length]);
    }

    function playPrev() {
      const currentIndex = currentTrack ? tracks.indexOf(currentTrack) : 0;
      playTrack(tracks[currentIndex <= 0 ? tracks.length - 1 : currentIndex - 1]);
    }

    const player = {
      stopCurrentTrack,
    };

    if (prevBtn) prevBtn.textContent = ICONS.prev;
    if (playPauseBtn) playPauseBtn.textContent = ICONS.play;
    if (nextBtn) nextBtn.textContent = ICONS.next;

    tracks.forEach((track) => {
      const playBtn = track.querySelector('.track-play');
      const audio = track.querySelector('.audio-player');

      playBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (currentTrack === track && isPlaying) {
          pauseTrack();
        } else {
          playTrack(track);
        }
      });

      track.addEventListener('click', (e) => {
        if (e.target !== playBtn) playBtn?.click();
      });

      audio?.addEventListener('loadedmetadata', () => {
        const trackTime = track.querySelector('.track-time');
        if (trackTime) trackTime.textContent = formatTime(audio.duration);
        updateProgress();
      });
    });

    playPauseBtn?.addEventListener('click', togglePlayPause);
    nextBtn?.addEventListener('click', playNext);
    prevBtn?.addEventListener('click', playPrev);

    progressBar?.addEventListener('click', (e) => {
      if (!currentAudio || !Number.isFinite(currentAudio.duration) || currentAudio.duration <= 0) return;

      const rect = progressBar.getBoundingClientRect();
      currentAudio.currentTime = ((e.clientX - rect.left) / rect.width) * currentAudio.duration;
      updateProgress();
    });

    const firstTrack = tracks[0];
    currentTrack = firstTrack;
    updateNowPlaying(
      firstTrack.querySelector('.track-name')?.textContent,
      firstTrack.querySelector('.track-artist')?.textContent
    );
    setPlayButtons(null);
  });
});

document.addEventListener('DOMContentLoaded', () => {
  const links = [...document.querySelectorAll('.playlist-rail [data-section-target]')];
  if (!links.length) return;

  const sections = links
    .map((link) => document.getElementById(link.dataset.sectionTarget))
    .filter(Boolean);

  const updateActiveSection = () => {
    const marker = window.innerHeight * 0.38;
    const current = sections.reduce((closest, section) => {
      const distance = Math.abs(section.getBoundingClientRect().top - marker);
      return !closest || distance < closest.distance ? { section, distance } : closest;
    }, null)?.section;

    links.forEach((link) => {
      link.classList.toggle('is-active', link.dataset.sectionTarget === current?.id);
    });
  };

  updateActiveSection();
  window.addEventListener('scroll', updateActiveSection, { passive: true });
  window.addEventListener('resize', updateActiveSection);
});

