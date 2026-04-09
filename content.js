// ShieldBlock - Content Script
// Cosmetic ad filtering: hides ad-related DOM elements

(function () {
    'use strict';

    let isEnabled = true;
    let isWhitelisted = false;

    // CSS selectors targeting common ad containers and elements
    const AD_SELECTORS = [
        // Google Ads
        'ins.adsbygoogle',
        '[id^="google_ads"]',
        '[id^="div-gpt-ad"]',
        '.google-auto-placed',
        'iframe[src*="googlesyndication"]',
        'iframe[src*="doubleclick"]',

        // Generic ad containers
        '[class*="ad-container"]',
        '[class*="ad-wrapper"]',
        '[class*="ad-banner"]',
        '[class*="ad-slot"]',
        '[class*="ad-unit"]',
        '[class*="ad-block"]',
        '[class*="ad-placement"]',
        '[class*="ad-leaderboard"]',
        '[class*="ad-sidebar"]',
        '[class*="ad-footer"]',
        '[class*="ad-header"]',
        '[class*="ad-box"]',
        '[class*="ad-panel"]',
        '[class*="advert-"]',
        '[class*="advertisement"]',
        '[class*="sponsored-"]',
        '[class*="sponsored_"]',

        // ID-based ad selectors
        '[id*="ad-container"]',
        '[id*="ad-wrapper"]',
        '[id*="ad-banner"]',
        '[id*="ad-slot"]',
        '[id*="sidebar-ad"]',
        '[id*="banner-ad"]',
        '[id*="header-ad"]',
        '[id*="footer-ad"]',

        // Data attribute selectors
        '[data-ad]',
        '[data-ad-slot]',
        '[data-ad-client]',
        '[data-adunit]',
        '[data-ad-manager-id]',

        // Outbrain / Taboola / Other content recommendation widgets
        '.OUTBRAIN',
        '[class*="outbrain"]',
        '#taboola-below-article',
        '[id^="taboola-"]',
        '[class*="taboola"]',
        '.mgbox',
        '[id^="mgid"]',
        '[class*="revcontent"]',

        // Social ad elements
        '[data-testid="placementTracking"]',

        // Common popup/overlay ads
        '[class*="popup-ad"]',
        '[class*="overlay-ad"]',
        '[class*="interstitial"]',
        '[class*="lightbox-ad"]',

        // iFrames with ad content
        'iframe[src*="ad."]',
        'iframe[src*="ads."]',
        'iframe[src*="/ads/"]',
        'iframe[src*="adserver"]',
        'iframe[src*="adframe"]',
        'iframe[id*="google_ad"]',
        'iframe[name*="google_ad"]',

        // Sticky / floating ads
        '[class*="sticky-ad"]',
        '[class*="floating-ad"]',
        '[class*="fixed-ad"]',

        // Misc
        'a[href*="click.linksynergy.com"]',
        'a[href*="clickserve.dartsearch.net"]',
        'amp-ad',
        'amp-embed[type="ad"]'
    ];

    const SELECTOR_STRING = AD_SELECTORS.join(', ');

    // Inject a style to hide ads immediately (before DOM is fully loaded)
    function injectHidingStyles() {
        if (document.getElementById('shieldblock-hide-style')) return;
        const style = document.createElement('style');
        style.id = 'shieldblock-hide-style';
        style.textContent = `
      ${SELECTOR_STRING} {
        display: none !important;
        visibility: hidden !important;
        height: 0 !important;
        width: 0 !important;
        overflow: hidden !important;
        opacity: 0 !important;
        pointer-events: none !important;
        position: absolute !important;
        z-index: -9999 !important;
      }
    `;
        (document.head || document.documentElement).appendChild(style);
    }

    // Remove the hiding styles
    function removeHidingStyles() {
        const style = document.getElementById('shieldblock-hide-style');
        if (style) style.remove();
    }

    // Count and remove ad elements from the DOM
    function removeAds() {
        if (!isEnabled || isWhitelisted) return;

        const ads = document.querySelectorAll(SELECTOR_STRING);
        let count = 0;

        ads.forEach((el) => {
            if (!el.dataset.shieldblockHidden) {
                el.dataset.shieldblockHidden = 'true';
                count++;
            }
        });

        // Report blocked count to background
        if (count > 0) {
            try {
                chrome.runtime.sendMessage({ action: 'adBlocked', count });
            } catch (e) {
                // Extension context might be invalidated
            }
        }
    }

    // MutationObserver to catch dynamically injected ads
    let observer = null;

    function startObserver() {
        if (observer) observer.disconnect();

        observer = new MutationObserver((mutations) => {
            let shouldCheck = false;
            for (const mutation of mutations) {
                if (mutation.addedNodes.length > 0) {
                    shouldCheck = true;
                    break;
                }
            }
            if (shouldCheck) {
                requestAnimationFrame(removeAds);
            }
        });

        observer.observe(document.documentElement || document.body, {
            childList: true,
            subtree: true
        });
    }

    function stopObserver() {
        if (observer) {
            observer.disconnect();
            observer = null;
        }
    }

    // Listen for state changes from background
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        if (message.action === 'stateChanged') {
            isEnabled = message.enabled;

            // Check whitelist
            try {
                const hostname = window.location.hostname;
                isWhitelisted = message.whitelist && message.whitelist.includes(hostname);
            } catch (e) {
                isWhitelisted = false;
            }

            if (isEnabled && !isWhitelisted) {
                injectHidingStyles();
                removeAds();
                startObserver();
            } else {
                removeHidingStyles();
                stopObserver();
                // Unhide previously hidden elements
                document.querySelectorAll('[data-shieldblock-hidden]').forEach((el) => {
                    delete el.dataset.shieldblockHidden;
                });
            }
        }
    });

    // Initialize: check current state with background
    async function initialize() {
        try {
            const state = await chrome.runtime.sendMessage({ action: 'getState' });
            isEnabled = state.enabled;

            const hostname = window.location.hostname;
            isWhitelisted = state.whitelist && state.whitelist.includes(hostname);

            if (isEnabled && !isWhitelisted) {
                injectHidingStyles();
                // Wait for DOM ready to remove ads
                if (document.readyState === 'loading') {
                    document.addEventListener('DOMContentLoaded', () => {
                        removeAds();
                        startObserver();
                    });
                } else {
                    removeAds();
                    startObserver();
                }
            }
        } catch (e) {
            // Extension might not be ready yet, try with defaults
            injectHidingStyles();
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', () => {
                    removeAds();
                    startObserver();
                });
            } else {
                removeAds();
                startObserver();
            }
        }
    }

    initialize();
})();
