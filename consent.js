/* ==========================================================================
   Screen Pet: cookie & privacy choices
   --------------------------------------------------------------------------
   Loaded on every page of the website with:  <script src="/consent.js" defer></script>

   What it does
   - Shows a small, non-blocking banner the first time someone visits (and again
     after 12 months, or if CONSENT_VERSION below is raised).
   - "Accept all" and "Reject non-essential" are equally prominent. Nothing optional
     is switched on until the visitor says so.
   - Saves the choice in the browser's localStorage under "screen-pet-consent".
     It never leaves the device. If storage is blocked, the choice only lasts for
     the current page view.
   - Any "Cookie settings" button marked with  data-cc-open  re-opens the choices.

   Optional category today
   - "external": loads Google Fonts on pages whose <html> tag has  data-uses-fonts
     (the 404 and legal pages). The home page loads nothing external.

   Adding something optional later (analytics, an embed, ...)
   1. Describe it in the Privacy Policy and Cookie Policy.
   2. Only load it after:   if (ScreenPetConsent.has('external')) { ... }
      and re-check when the visitor changes their mind:
      document.addEventListener('screen-pet:consent', () => { ... });
   3. Raise CONSENT_VERSION so everyone is asked again.
   ========================================================================== */
(() => {
    'use strict';

    if (window.ScreenPetConsent) return;

    const STORAGE_KEY = 'screen-pet-consent';
    const CONSENT_VERSION = 1;
    const MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;      // ask again after 12 months
    const FONTS_ID = 'sp-google-fonts';
    const FONTS_HREF = 'https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap';

    // --- storage ---------------------------------------------------------------------------
    let memoryChoice = null;                            // used only when localStorage is blocked

    function load() {
        let raw;
        try {
            raw = window.localStorage.getItem(STORAGE_KEY);
        } catch (_) {
            return memoryChoice;                        // storage blocked
        }
        if (!raw) return null;
        try {
            const c = JSON.parse(raw);
            const now = Date.now();
            const valid = c && c.v === CONSENT_VERSION
                && typeof c.external === 'boolean'
                && typeof c.ts === 'number'
                && c.ts <= now + 60000
                && now - c.ts < MAX_AGE_MS;
            return valid ? c : null;
        } catch (_) {
            return null;                                // damaged value: ask again
        }
    }

    function save(external) {
        const c = { v: CONSENT_VERSION, essential: true, external: !!external, ts: Date.now() };
        memoryChoice = c;
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(c));
        } catch (_) { /* blocked: the choice lasts for this page view only */ }
        return c;
    }

    let choice = load();

    // --- what a choice switches on or off ----------------------------------------------------
    function applyChoice() {
        if (!document.documentElement.hasAttribute('data-uses-fonts')) return;
        const existing = document.getElementById(FONTS_ID);
        if (choice && choice.external) {
            if (existing) return;
            const link = document.createElement('link');
            link.id = FONTS_ID;
            link.rel = 'stylesheet';
            link.href = FONTS_HREF;
            document.head.appendChild(link);
        } else if (existing) {
            existing.remove();                          // fonts fall back to the system fonts
        }
    }

    function commit(external) {
        choice = save(external);
        applyChoice();
        if (banner && banner.open) banner.close();
        document.dispatchEvent(new CustomEvent('screen-pet:consent', { detail: { ...choice } }));
    }

    // --- interface ---------------------------------------------------------------------------
    let banner = null;
    let modal = null;
    let externalBox = null;

    function build(html) {
        const tpl = document.createElement('template');
        tpl.innerHTML = html.trim();
        return tpl.content.firstElementChild;
    }

    function ensureBanner() {
        if (banner) return banner;
        banner = build(`
<dialog class="cc-banner" id="cc-banner" tabindex="-1" aria-labelledby="cc-banner-title" aria-describedby="cc-banner-text">
    <h2 class="cc-title" id="cc-banner-title">Your privacy choices</h2>
    <p class="cc-text" id="cc-banner-text">Screen Pet has no ads, analytics or tracking cookies. The only optional extra is loading fonts from Google Fonts on a few pages, which shares your IP address with Google. Your choice is saved in this browser only. <a href="/cookies/">Cookie Policy</a></p>
    <div class="cc-actions">
        <button type="button" class="cc-btn" data-cc="reject">Reject non-essential</button>
        <button type="button" class="cc-btn" data-cc="accept">Accept all</button>
        <button type="button" class="cc-btn cc-btn-quiet" data-cc="customize">Customize</button>
    </div>
</dialog>`);
        banner.addEventListener('click', (e) => {
            const action = e.target.closest('[data-cc]')?.dataset.cc;
            if (action === 'accept') commit(true);
            else if (action === 'reject') commit(false);
            else if (action === 'customize') openSettings();
        });
        document.body.prepend(banner);                  // first in the tab order
        return banner;
    }

    function ensureModal() {
        if (modal) return modal;
        modal = build(`
<dialog class="cc-modal" id="cc-modal" aria-labelledby="cc-modal-title" closedby="any">
    <form method="dialog" class="cc-form">
        <h1 class="cc-title" id="cc-modal-title">Cookie &amp; privacy settings</h1>
        <p class="cc-text">Choose what Screen Pet may do. You can change this at any time with the “Cookie settings” button at the bottom of every page.</p>
        <label class="cc-row" for="cc-essential">
            <span class="cc-row-text">
                <strong>Essential</strong>
                <span>Remembers your choice on this device, using your browser’s local storage. This is needed for this dialog to work, so it is always on.</span>
            </span>
            <input type="checkbox" id="cc-essential" checked disabled>
        </label>
        <label class="cc-row" for="cc-external">
            <span class="cc-row-text">
                <strong>External content</strong>
                <span>Loads fonts from Google Fonts on the 404 and legal pages. Google receives your IP address and browser details when this is on. Off unless you turn it on.</span>
            </span>
            <input type="checkbox" id="cc-external">
        </label>
        <div class="cc-actions">
            <button class="cc-btn" value="reject">Reject non-essential</button>
            <button class="cc-btn" value="accept">Accept all</button>
            <button class="cc-btn" value="save" autofocus>Save my choices</button>
        </div>
    </form>
</dialog>`);
        externalBox = modal.querySelector('#cc-external');
        modal.addEventListener('close', () => {
            const value = modal.returnValue;
            modal.returnValue = '';                     // Esc sets no value; do not let an old one leak
            if (value === 'accept') commit(true);
            else if (value === 'reject') commit(false);
            else if (value === 'save') commit(externalBox.checked);
        });
        document.body.appendChild(modal);
        return modal;
    }

    function openSettings() {
        ensureModal();
        externalBox.checked = !!(choice && choice.external);
        if (!modal.open) modal.showModal();
    }

    // --- start up ----------------------------------------------------------------------------
    function init() {
        applyChoice();
        if (!choice) {
            const b = ensureBanner();
            b.show();                                   // show(), not showModal(): the page stays usable
            b.focus({ preventScroll: true });           // announced by screen readers; Tab reaches the first button
        }

        document.addEventListener('click', (e) => {
            if (e.target.closest('[data-cc-open]')) {
                e.preventDefault();
                openSettings();
            }
        });

        // Keep several open tabs in step
        window.addEventListener('storage', (e) => {
            if (e.key !== STORAGE_KEY) return;
            choice = load();
            applyChoice();
            if (choice && banner && banner.open) banner.close();
        });
    }

    window.ScreenPetConsent = {
        /** The saved choice ({ v, essential, external, ts }) or null if nobody has chosen yet. */
        get: () => (choice ? { ...choice } : null),
        /** True when a category is allowed. 'essential' is always true. */
        has: (category) => category === 'essential' || !!(choice && choice[category]),
        /** Opens the settings dialog. */
        open: openSettings,
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init, { once: true });
    } else {
        init();
    }
})();
