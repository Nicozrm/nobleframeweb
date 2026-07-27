/**
 * NobleFrame - Main JavaScript
 * Optimized for performance and accessibility
 */

// Initialize when DOM is ready. Each feature is isolated: one throwing must not
// take the rest of the page down with it.
document.addEventListener('DOMContentLoaded', () => {
    // The curtain first and on its own — it covers the whole viewport, so
    // nothing else may ever come between it and being dismissed.
    boot(initCurtain);

    [
        registerServiceWorker,
        initNavigation,
        initMobileMenu,
        initCookieBanner,
        initNewsletterForm,
        initSmoothScroll,
        initScrollEffects,
        initLazyImages,
        initBackToTop,
        initThemeToggle,
        initPageTransitions,
    ].forEach(boot);
});

function boot(init) {
    try {
        init();
    } catch (error) {
        console.error(`${init.name} failed:`, error);
    }
}

/**
 * Register Service Worker
 */
function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('./sw.js')
            .then((registration) => {
                console.log('SW registered:', registration.scope);
            })
            .catch((error) => {
                console.log('SW registration failed:', error);
            });
    }
}

/**
 * Curtain Loading Animation
 *
 * The parting is driven entirely by CSS, so it happens with or without this
 * function. All that is done here is taking the spent element out of the
 * document. It is deliberately not gated on `load`: a single stalled font or
 * image on a phone would otherwise hold a full-screen black overlay in place
 * indefinitely, which is exactly the black screen this replaces.
 */
const CURTAIN_TOTAL_MS = 3200; // 1.8s hold + 1.2s parting, matching the CSS

function initCurtain() {
    const curtain = document.getElementById('curtainOverlay');
    if (!curtain) return;

    setTimeout(() => curtain.remove(), CURTAIN_TOTAL_MS);
}

/**
 * Navigation - Sticky Header
 */
function initNavigation() {
    const nav = document.getElementById('navWrapper');
    if (!nav) return;

    const handleScroll = () => {
        if (window.scrollY > 50) {
            nav.classList.add('scrolled');
        } else {
            nav.classList.remove('scrolled');
        }
    };

    handleScroll();
    window.addEventListener('scroll', throttle(handleScroll, 16), { passive: true });
}

/**
 * Mobile Menu
 *
 * The markup and styling for this existed but nothing ever opened it, which
 * left phones with no navigation at all below the desktop breakpoint.
 */
function initMobileMenu() {
    const toggle = document.getElementById('navMobileToggle');
    const menu = document.getElementById('mobileMenu');
    if (!toggle || !menu) return;

    const setOpen = (open) => {
        menu.classList.toggle('open', open);
        toggle.setAttribute('aria-expanded', String(open));
        toggle.setAttribute('aria-label', open ? 'Menü schließen' : 'Menü öffnen');
        menu.setAttribute('aria-hidden', String(!open));
        document.body.style.overflow = open ? 'hidden' : '';
    };

    toggle.addEventListener('click', () => {
        setOpen(!menu.classList.contains('open'));
    });

    // Following a link should close the menu behind it.
    menu.querySelectorAll('a').forEach((link) => {
        link.addEventListener('click', () => setOpen(false));
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && menu.classList.contains('open')) {
            setOpen(false);
            toggle.focus();
        }
    });

    // Rotating into the desktop layout hides the menu; drop the scroll lock too.
    window.matchMedia('(min-width: 1024px)').addEventListener('change', (e) => {
        if (e.matches) setOpen(false);
    });
}

/**
 * Cookie Consent Banner
 */
function initCookieBanner() {
    const banner = document.getElementById('cookieBanner');
    const acceptBtn = document.getElementById('cookieAccept');
    const declineBtn = document.getElementById('cookieDecline');
    
    if (!banner) return;
    
    const consent = localStorage.getItem('cookieConsent');
    if (!consent) {
        setTimeout(() => {
            banner.classList.add('show');
        }, 1000);
    }
    
    if (acceptBtn) {
        acceptBtn.addEventListener('click', () => {
            localStorage.setItem('cookieConsent', 'accepted');
            banner.classList.remove('show');
        });
    }
    
    if (declineBtn) {
        declineBtn.addEventListener('click', () => {
            localStorage.setItem('cookieConsent', 'declined');
            banner.classList.remove('show');
        });
    }
}

/**
 * Back to Top Button
 */
function initBackToTop() {
    const button = document.getElementById('backToTop');
    if (!button) return;
    
    const toggleVisibility = () => {
        if (window.scrollY > 500) {
            button.classList.add('show');
        } else {
            button.classList.remove('show');
        }
    };
    
    window.addEventListener('scroll', throttle(toggleVisibility, 100));
    
    button.addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
    });
}

/**
 * Theme Toggle (Dark/Light Mode)
 */
function initThemeToggle() {
    const toggle = document.getElementById('themeToggle');
    if (!toggle) return;
    
    const html = document.documentElement;
    const savedTheme = localStorage.getItem('theme');
    
    if (savedTheme) {
        html.setAttribute('data-theme', savedTheme);
        updateThemeIcon(savedTheme);
    }
    
    toggle.addEventListener('click', () => {
        const currentTheme = html.getAttribute('data-theme') || 'dark';
        const newTheme = currentTheme === 'light' ? 'dark' : 'light';
        
        html.setAttribute('data-theme', newTheme);
        localStorage.setItem('theme', newTheme);
        updateThemeIcon(newTheme);
    });
}

function updateThemeIcon(theme) {
    const toggle = document.getElementById('themeToggle');
    if (!toggle) return;
    
    const sunIcon = `<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" fill="none"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>`;
    
    const moonIcon = `<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" fill="none"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;
    
    toggle.innerHTML = theme === 'light' ? moonIcon : sunIcon;
}

/**
 * Page Transitions
 */
function initPageTransitions() {
    const overlay = document.getElementById('pageTransition');
    if (!overlay) return;
    
    document.querySelectorAll('a[href^="./"], a[href^="../"]').forEach(link => {
        link.addEventListener('click', (e) => {
            const href = link.getAttribute('href');
            if (href.startsWith('#') || href.startsWith('http')) return;
            
            e.preventDefault();
            overlay.classList.add('active');
            
            setTimeout(() => {
                window.location.href = href;
            }, 300);
        });
    });
}

/**
 * Newsletter Form
 */
function initNewsletterForm() {
    const form = document.getElementById('newsletterForm');
    if (!form) return;

    form.addEventListener('submit', (e) => {
        e.preventDefault();
        const email = form.querySelector('input[type="email"]').value;
        
        if (validateEmail(email)) {
            showToast('Vielen Dank für deine Anmeldung!', 'success');
            form.reset();
        } else {
            showToast('Bitte gib eine gültige E-Mail-Adresse ein.', 'error');
        }
    });
}

/**
 * Smooth Scroll
 */
function initSmoothScroll() {
    document.querySelectorAll('a[href^="#"]').forEach(anchor => {
        anchor.addEventListener('click', function(e) {
            const targetId = this.getAttribute('href');
            if (targetId === '#') return;
            
            const target = document.querySelector(targetId);
            if (target) {
                e.preventDefault();
                target.scrollIntoView({
                    behavior: 'smooth',
                    block: 'start'
                });
            }
        });
    });
}

/**
 * Scroll Effects
 */
function initScrollEffects() {
    // Each entry maps a selector to the class that reveals it. `.stagger-item`
    // was previously left out, so those cards never became visible.
    const groups = [
        ['.fade-in, .fade-in-left, .fade-in-right', 'visible'],
        ['.stagger-item', 'in-view'],
    ];

    const observer = new IntersectionObserver((entries, obs) => {
        entries.forEach(entry => {
            if (!entry.isIntersecting) return;
            entry.target.classList.add(entry.target.dataset.revealClass);
            obs.unobserve(entry.target);
        });
    }, { threshold: 0.1, rootMargin: '0px 0px -50px 0px' });

    groups.forEach(([selector, revealClass]) => {
        document.querySelectorAll(selector).forEach(el => {
            el.dataset.revealClass = revealClass;
            observer.observe(el);
        });
    });
}

/**
 * Lazy Load Images
 */
function initLazyImages() {
    const lazyImages = document.querySelectorAll('img[data-src]');
    
    if (!lazyImages.length) return;

    const imageObserver = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                const img = entry.target;
                img.src = img.dataset.src;
                img.removeAttribute('data-src');
                img.classList.add('loaded');
                imageObserver.unobserve(img);
            }
        });
    });

    lazyImages.forEach(img => imageObserver.observe(img));
}

/**
 * Toast Notifications
 */
function showToast(message, type = 'info') {
    const existingToast = document.querySelector('.toast');
    if (existingToast) existingToast.remove();

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    
    document.body.appendChild(toast);

    requestAnimationFrame(() => {
        toast.classList.add('show');
    });

    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 300);
    }, 3000);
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

/**
 * Utility: Validate Email
 */
function validateEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/**
 * Utility: Validate Phone
 */
function validatePhone(phone) {
    return /^[\d\s\-\+\(\)]{10,}$/.test(phone);
}

/**
 * Utility: Button Loading State
 */
function setButtonLoading(button, loading) {
    if (loading) {
        button.dataset.originalText = button.textContent;
        button.innerHTML = '<span class="loading-spinner"></span>';
        button.disabled = true;
    } else {
        button.textContent = button.dataset.originalText;
        button.disabled = false;
    }
}
