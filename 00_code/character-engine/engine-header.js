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
        void applyHeaderTemplate();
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