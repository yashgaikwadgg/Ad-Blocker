// ShieldBlock - Popup Script
// Handles UI interactions, state sync, and stats display

document.addEventListener('DOMContentLoaded', async () => {
    const toggleSwitch = document.getElementById('toggleSwitch');
    const statusDot = document.getElementById('statusDot');
    const statusText = document.getElementById('statusText');
    const statusCard = document.getElementById('statusCard');
    const pulseRing = document.getElementById('pulseRing');
    const totalBlockedEl = document.getElementById('totalBlocked');
    const sessionBlockedEl = document.getElementById('sessionBlocked');
    const whitelistBtn = document.getElementById('whitelistBtn');
    const whitelistText = document.getElementById('whitelistText');
    const siteUrl = document.getElementById('siteUrl');

    let currentTabUrl = '';
    let currentHostname = '';

    // Get current tab info
    try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab && tab.url) {
            currentTabUrl = tab.url;
            try {
                currentHostname = new URL(tab.url).hostname;
                siteUrl.textContent = currentHostname;
            } catch (e) {
                siteUrl.textContent = 'Internal page';
            }
        }
    } catch (e) {
        siteUrl.textContent = 'Unknown';
    }

    // Load current state
    async function loadState() {
        try {
            const state = await chrome.runtime.sendMessage({ action: 'getState' });
            if (!state) return;

            // Update toggle
            toggleSwitch.checked = state.enabled;
            updateStatusUI(state.enabled);

            // Update stats with animation
            animateNumber(totalBlockedEl, state.totalBlocked);
            animateNumber(sessionBlockedEl, state.sessionBlocked);

            // Update whitelist button
            if (currentHostname && state.whitelist) {
                const isWhitelisted = state.whitelist.includes(currentHostname);
                updateWhitelistUI(isWhitelisted);
            }
        } catch (e) {
            console.error('ShieldBlock: Error loading state:', e);
        }
    }

    // Update status indicator UI
    function updateStatusUI(enabled) {
        if (enabled) {
            statusDot.classList.remove('inactive');
            statusText.textContent = 'Protection Active';
            statusCard.classList.remove('disabled');
            pulseRing.classList.remove('inactive');
        } else {
            statusDot.classList.add('inactive');
            statusText.textContent = 'Protection Disabled';
            statusCard.classList.add('disabled');
            pulseRing.classList.add('inactive');
        }
    }

    // Update whitelist button UI
    function updateWhitelistUI(isWhitelisted) {
        if (isWhitelisted) {
            whitelistBtn.classList.add('active');
            whitelistText.textContent = 'Remove from Whitelist';
        } else {
            whitelistBtn.classList.remove('active');
            whitelistText.textContent = 'Whitelist This Site';
        }
    }

    // Animate number change
    function animateNumber(element, target) {
        const current = parseInt(element.textContent) || 0;
        if (current === target) return;

        const duration = 400;
        const steps = 20;
        const increment = (target - current) / steps;
        let step = 0;

        element.classList.add('bump');
        setTimeout(() => element.classList.remove('bump'), 200);

        const interval = setInterval(() => {
            step++;
            if (step >= steps) {
                element.textContent = formatNumber(target);
                clearInterval(interval);
            } else {
                element.textContent = formatNumber(Math.round(current + increment * step));
            }
        }, duration / steps);
    }

    // Format large numbers
    function formatNumber(num) {
        if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
        if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
        return String(num);
    }

    // Toggle switch handler
    toggleSwitch.addEventListener('change', async () => {
        try {
            const state = await chrome.runtime.sendMessage({ action: 'toggle' });
            if (state) {
                updateStatusUI(state.enabled);
            }
        } catch (e) {
            console.error('ShieldBlock: Error toggling:', e);
        }
    });

    // Whitelist button handler
    whitelistBtn.addEventListener('click', async () => {
        if (!currentTabUrl) return;

        try {
            const state = await chrome.runtime.sendMessage({
                action: 'toggleWhitelist',
                url: currentTabUrl
            });

            if (state && state.whitelist) {
                const isWhitelisted = state.whitelist.includes(currentHostname);
                updateWhitelistUI(isWhitelisted);

                // Add click feedback
                whitelistBtn.style.transform = 'scale(0.97)';
                setTimeout(() => {
                    whitelistBtn.style.transform = '';
                }, 150);
            }
        } catch (e) {
            console.error('ShieldBlock: Error toggling whitelist:', e);
        }
    });

    // Auto-refresh stats every 2 seconds
    setInterval(async () => {
        try {
            const stats = await chrome.runtime.sendMessage({ action: 'getStats' });
            if (stats) {
                const currentTotal = parseInt(totalBlockedEl.textContent.replace(/[KM]/g, '')) || 0;
                if (stats.totalBlocked !== currentTotal) {
                    animateNumber(totalBlockedEl, stats.totalBlocked);
                    animateNumber(sessionBlockedEl, stats.sessionBlocked);
                }
            }
        } catch (e) {
            // Popup might be closing
        }
    }, 2000);

    // Initial load
    loadState();
});
