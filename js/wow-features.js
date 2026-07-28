/**
 * NobleFrame - WOW Features JavaScript
 * Premium Interaktionen & Effekte
 */

// Matches the curtain timing in the critical CSS of index.html.
const CURTAIN_SETTLED_MS = 2600;

// Initialize WOW features. Each is isolated so one failure cannot strand the
// others — these effects sit on top of the page and must never break it.
document.addEventListener('DOMContentLoaded', () => {
    [
        initCustomCursor,
        initSpotlight,
        initCommandPalette,
        initScrollProgress,
        initMagneticButtons,
        initHeroReveal,
        initLightbox,
    ].forEach((init) => {
        try {
            init();
        } catch (error) {
            console.error(`${init.name} failed:`, error);
        }
    });
});

/**
 * Custom Cursor (Premium Gold Cursor)
 */
function initCustomCursor() {
    // Only on desktop
    if (window.matchMedia('(pointer: coarse)').matches) return;
    
    const cursor = document.createElement('div');
    cursor.className = 'custom-cursor';
    document.body.appendChild(cursor);
    
    const cursorDot = document.createElement('div');
    cursorDot.className = 'cursor-dot';
    document.body.appendChild(cursorDot);
    
    let mouseX = 0, mouseY = 0;
    let cursorX = 0, cursorY = 0;
    let dotX = 0, dotY = 0;
    
    document.addEventListener('mousemove', (e) => {
        mouseX = e.clientX;
        mouseY = e.clientY;
    });
    
    // Smooth follow animation
    function animate() {
        // Outer ring (slower)
        cursorX += (mouseX - cursorX) * 0.15;
        cursorY += (mouseY - cursorY) * 0.15;
        cursor.style.left = cursorX + 'px';
        cursor.style.top = cursorY + 'px';
        
        // Inner dot (faster)
        dotX += (mouseX - dotX) * 0.5;
        dotY += (mouseY - dotY) * 0.5;
        cursorDot.style.left = dotX + 'px';
        cursorDot.style.top = dotY + 'px';
        
        requestAnimationFrame(animate);
    }
    animate();
    
    // Hover effects
    const clickables = document.querySelectorAll('a, button, input, textarea, [role="button"]');
    clickables.forEach(el => {
        el.addEventListener('mouseenter', () => {
            cursor.classList.add('hover');
            cursorDot.classList.add('hover');
        });
        el.addEventListener('mouseleave', () => {
            cursor.classList.remove('hover');
            cursorDot.classList.remove('hover');
        });
    });
    
    // Click effect
    document.addEventListener('mousedown', () => {
        cursor.classList.add('click');
        cursorDot.classList.add('click');
    });
    document.addEventListener('mouseup', () => {
        cursor.classList.remove('click');
        cursorDot.classList.remove('click');
    });
}

/**
 * Spotlight Effect (follows cursor)
 */
function initSpotlight() {
    // Only on desktop
    if (window.matchMedia('(pointer: coarse)').matches) return;
    
    const spotlight = document.createElement('div');
    spotlight.className = 'spotlight';
    document.body.appendChild(spotlight);
    
    document.addEventListener('mousemove', (e) => {
        spotlight.style.left = e.clientX + 'px';
        spotlight.style.top = e.clientY + 'px';
    });
}

/**
 * Command Palette (Cmd+K)
 */
function initCommandPalette() {
    const palette = document.createElement('div');
    palette.className = 'command-palette';
    palette.innerHTML = `
        <div class="palette-overlay"></div>
        <div class="palette-container">
            <div class="palette-input-wrapper">
                <svg class="palette-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <circle cx="11" cy="11" r="8"></circle>
                    <path d="M21 21l-4.35-4.35"></path>
                </svg>
                <input type="text" class="palette-input" placeholder="Suchen oder Befehl eingeben..." autocomplete="off">
                <kbd class="palette-shortcut">ESC</kbd>
            </div>
            <div class="palette-results"></div>
            <div class="palette-footer">
                <span><kbd>↑</kbd> <kbd>↓</kbd> navigieren</span>
                <span><kbd>↵</kbd> auswählen</span>
            </div>
        </div>
    `;
    document.body.appendChild(palette);
    
    const input = palette.querySelector('.palette-input');
    const results = palette.querySelector('.palette-results');
    const overlay = palette.querySelector('.palette-overlay');
    
    // Commands
    const commands = [
        { name: 'Startseite', url: './index.html', icon: '🏠' },
        { name: 'Über uns', url: './pages/about.html', icon: '👥' },
        { name: 'Kompetenzen', url: './pages/kompetenzen.html', icon: '🛠️' },
        { name: 'Portfolio', url: './pages/portfolio.html', icon: '🎨' },
        { name: 'Kontakt', url: './pages/kontakt.html', icon: '📧' },
        { name: 'Team', url: './pages/team.html', icon: '👤' },
        { name: 'Impressum', url: './pages/impressum.html', icon: '⚖️' },
        { name: 'Datenschutz', url: './pages/datenschutz.html', icon: '🔒' },
        { name: 'AGB', url: './pages/agb.html', icon: '📋' },
        { name: 'Dark Mode', action: 'toggleTheme', icon: '🌙' },
        { name: 'Light Mode', action: 'toggleTheme', icon: '☀️' },
        { name: 'Nach oben', action: 'scrollTop', icon: '⬆️' },
    ];
    
    let selectedIndex = 0;
    let filteredCommands = [...commands];
    
    // Open/Close
    function openPalette() {
        palette.classList.add('open');
        input.value = '';
        input.focus();
        filteredCommands = [...commands];
        renderResults();
        document.body.style.overflow = 'hidden';
    }
    
    function closePalette() {
        palette.classList.remove('open');
        document.body.style.overflow = '';
    }
    
    // Keyboard shortcut
    document.addEventListener('keydown', (e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
            e.preventDefault();
            palette.classList.contains('open') ? closePalette() : openPalette();
        }
        if (e.key === 'Escape' && palette.classList.contains('open')) {
            closePalette();
        }
        if (!palette.classList.contains('open')) return;
        
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            selectedIndex = (selectedIndex + 1) % filteredCommands.length;
            renderResults();
        }
        if (e.key === 'ArrowUp') {
            e.preventDefault();
            selectedIndex = (selectedIndex - 1 + filteredCommands.length) % filteredCommands.length;
            renderResults();
        }
        if (e.key === 'Enter') {
            executeCommand(filteredCommands[selectedIndex]);
        }
    });
    
    overlay.addEventListener('click', closePalette);
    
    // Search
    input.addEventListener('input', (e) => {
        const query = e.target.value.toLowerCase();
        filteredCommands = commands.filter(cmd => 
            cmd.name.toLowerCase().includes(query)
        );
        selectedIndex = 0;
        renderResults();
    });
    
    function renderResults() {
        results.innerHTML = filteredCommands.map((cmd, i) => `
            <div class="palette-item ${i === selectedIndex ? 'selected' : ''}" data-index="${i}">
                <span class="palette-item-icon">${cmd.icon}</span>
                <span class="palette-item-name">${cmd.name}</span>
            </div>
        `).join('');
        
        results.querySelectorAll('.palette-item').forEach(item => {
            item.addEventListener('click', () => {
                executeCommand(filteredCommands[item.dataset.index]);
            });
        });
    }
    
    function executeCommand(cmd) {
        if (!cmd) return;
        
        if (cmd.url) {
            window.location.href = cmd.url;
        } else if (cmd.action === 'toggleTheme') {
            document.getElementById('themeToggle')?.click();
            closePalette();
        } else if (cmd.action === 'scrollTop') {
            window.scrollTo({ top: 0, behavior: 'smooth' });
            closePalette();
        }
    }
}

/**
 * Scroll Progress Indicator
 */
function initScrollProgress() {
    const progressBar = document.createElement('div');
    progressBar.className = 'scroll-progress';
    document.body.appendChild(progressBar);
    
    window.addEventListener('scroll', throttle(() => {
        const winScroll = document.body.scrollTop || document.documentElement.scrollTop;
        const height = document.documentElement.scrollHeight - document.documentElement.clientHeight;
        const scrolled = (winScroll / height) * 100;
        progressBar.style.width = scrolled + '%';
    }, 10));
}

/**
 * Magnetic Buttons (follow cursor slightly)
 */
function initMagneticButtons() {
    // Only on desktop
    if (window.matchMedia('(pointer: coarse)').matches) return;
    
    const buttons = document.querySelectorAll('.cta-btn, .nav-cta, .submit-btn');
    
    buttons.forEach(btn => {
        btn.addEventListener('mousemove', (e) => {
            const rect = btn.getBoundingClientRect();
            const x = e.clientX - rect.left - rect.width / 2;
            const y = e.clientY - rect.top - rect.height / 2;
            
            btn.style.transform = `translate(${x * 0.2}px, ${y * 0.2}px)`;
        });
        
        btn.addEventListener('mouseleave', () => {
            btn.style.transform = '';
        });
    });
}

/**
 * Hero Title Reveal
 *
 * Staggers the existing title lines in. The markup is never emptied — an
 * earlier version retyped the title character by character from `textContent`,
 * which threw away the styled spans and left the hero blank for seconds (a
 * black first screen on phones) whenever the timer was throttled or the script
 * was interrupted.
 */
function initHeroReveal() {
    const heroTitle = document.querySelector('.hero h1, .hero-title');
    if (!heroTitle) return;

    const lines = heroTitle.querySelectorAll('.title-line');
    if (!lines.length || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    lines.forEach((line, i) => {
        line.style.animationDelay = `${CURTAIN_SETTLED_MS + i * 140}ms`;
        line.classList.add('title-line-reveal');
    });
}

/**
 * Image Lightbox
 */
function initLightbox() {
    const images = document.querySelectorAll('.portfolio-item img, .showcase-image, .gallery-image');
    if (!images.length) return;
    
    const lightbox = document.createElement('div');
    lightbox.className = 'lightbox';
    lightbox.innerHTML = `
        <div class="lightbox-overlay"></div>
        <button class="lightbox-close" aria-label="Schließen">×</button>
        <button class="lightbox-nav lightbox-prev" aria-label="Vorheriges">‹</button>
        <button class="lightbox-nav lightbox-next" aria-label="Nächstes">›</button>
        <img class="lightbox-image" src="" alt="">
        <div class="lightbox-caption"></div>
    `;
    document.body.appendChild(lightbox);
    
    const imgEl = lightbox.querySelector('.lightbox-image');
    const captionEl = lightbox.querySelector('.lightbox-caption');
    let currentIndex = 0;
    const imageList = Array.from(images);
    
    function open(index) {
        currentIndex = index;
        const img = imageList[index];
        imgEl.src = img.src;
        captionEl.textContent = img.alt || '';
        lightbox.classList.add('open');
        document.body.style.overflow = 'hidden';
    }
    
    function close() {
        lightbox.classList.remove('open');
        document.body.style.overflow = '';
    }
    
    function next() {
        open((currentIndex + 1) % imageList.length);
    }
    
    function prev() {
        open((currentIndex - 1 + imageList.length) % imageList.length);
    }
    
    images.forEach((img, i) => {
        img.style.cursor = 'pointer';
        img.addEventListener('click', () => open(i));
    });
    
    lightbox.querySelector('.lightbox-overlay').addEventListener('click', close);
    lightbox.querySelector('.lightbox-close').addEventListener('click', close);
    lightbox.querySelector('.lightbox-next').addEventListener('click', next);
    lightbox.querySelector('.lightbox-prev').addEventListener('click', prev);
    
    document.addEventListener('keydown', (e) => {
        if (!lightbox.classList.contains('open')) return;
        if (e.key === 'Escape') close();
        if (e.key === 'ArrowRight') next();
        if (e.key === 'ArrowLeft') prev();
    });
}

/**
 * Utility: Throttle
 */
function throttle(func, limit) {
    let inThrottle;
    return function(...args) {
        if (!inThrottle) {
            func.apply(this, args);
            inThrottle = true;
            setTimeout(() => inThrottle = false, limit);
        }
    };
}
