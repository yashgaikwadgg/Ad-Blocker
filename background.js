// ShieldBlock - Background Service Worker
// Manages extension state, blocked count tracking, and whitelist

const DEFAULT_STATE = {
  enabled: true,
  totalBlocked: 0,
  whitelist: [],
  sessionBlocked: 0
};

// Initialize extension state on install
chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get('state');
  if (!existing.state) {
    await chrome.storage.local.set({ state: DEFAULT_STATE });
  } else {
    // Preserve total count but reset session count
    await chrome.storage.local.set({
      state: { ...existing.state, sessionBlocked: 0 }
    });
  }
  await updateRulesetState();
  updateBadge();
});

// On startup, reset session and sync state
chrome.runtime.onStartup.addListener(async () => {
  const { state } = await chrome.storage.local.get('state');
  if (state) {
    state.sessionBlocked = 0;
    await chrome.storage.local.set({ state });
  }
  await updateRulesetState();
  updateBadge();
});

// Track blocked requests via declarativeNetRequest matched rules
if (chrome.declarativeNetRequest.onRuleMatchedDebug) {
  chrome.declarativeNetRequest.onRuleMatchedDebug.addListener(async (info) => {
    const { state } = await chrome.storage.local.get('state');
    if (state) {
      state.totalBlocked++;
      state.sessionBlocked++;
      await chrome.storage.local.set({ state });
      updateBadge(state);
    }
  });
}

// Message handler for popup and content scripts
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender).then(sendResponse);
  return true; // Keep message channel open for async response
});

async function handleMessage(message, sender) {
  const { state } = await chrome.storage.local.get('state');

  switch (message.action) {
    case 'getState':
      return state || DEFAULT_STATE;

    case 'toggle':
      state.enabled = !state.enabled;
      await chrome.storage.local.set({ state });
      await updateRulesetState();
      updateBadge(state);
      // Notify all content scripts
      notifyAllTabs({ action: 'stateChanged', enabled: state.enabled, whitelist: state.whitelist });
      return state;

    case 'toggleWhitelist': {
      const url = message.url;
      if (!url) return state;
      let hostname;
      try {
        hostname = new URL(url).hostname;
      } catch (e) {
        return state;
      }

      const idx = state.whitelist.indexOf(hostname);
      if (idx === -1) {
        state.whitelist.push(hostname);
      } else {
        state.whitelist.splice(idx, 1);
      }
      await chrome.storage.local.set({ state });
      notifyAllTabs({ action: 'stateChanged', enabled: state.enabled, whitelist: state.whitelist });
      return state;
    }

    case 'isWhitelisted': {
      const tabUrl = message.url;
      if (!tabUrl) return { whitelisted: false };
      try {
        const hostname = new URL(tabUrl).hostname;
        return { whitelisted: state.whitelist.includes(hostname) };
      } catch (e) {
        return { whitelisted: false };
      }
    }

    case 'adBlocked':
      // Content script reports a cosmetic ad was hidden
      state.totalBlocked++;
      state.sessionBlocked++;
      await chrome.storage.local.set({ state });
      updateBadge(state);
      return { success: true };

    case 'getStats':
      return {
        totalBlocked: state.totalBlocked,
        sessionBlocked: state.sessionBlocked
      };

    default:
      return { error: 'Unknown action' };
  }
}

// Enable/disable the ruleset based on state
async function updateRulesetState() {
  const { state } = await chrome.storage.local.get('state');
  if (!state) return;

  try {
    if (state.enabled) {
      await chrome.declarativeNetRequest.updateEnabledRulesets({
        enableRulesetIds: ['ruleset_ads']
      });
    } else {
      await chrome.declarativeNetRequest.updateEnabledRulesets({
        disableRulesetIds: ['ruleset_ads']
      });
    }
  } catch (e) {
    console.error('ShieldBlock: Error updating rulesets:', e);
  }
}

// Update the badge on the extension icon
function updateBadge(state) {
  if (!state) {
    chrome.storage.local.get('state').then(({ state: s }) => {
      if (s) updateBadge(s);
    });
    return;
  }

  if (!state.enabled) {
    chrome.action.setBadgeText({ text: 'OFF' });
    chrome.action.setBadgeBackgroundColor({ color: '#6b7280' });
  } else {
    const count = state.sessionBlocked;
    const text = count > 999 ? `${Math.floor(count / 1000)}k` : count > 0 ? String(count) : '';
    chrome.action.setBadgeText({ text });
    chrome.action.setBadgeBackgroundColor({ color: '#6d28d9' });
  }
}

// Notify all open tabs about state changes
async function notifyAllTabs(message) {
  try {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      try {
        await chrome.tabs.sendMessage(tab.id, message);
      } catch (e) {
        // Tab might not have content script loaded
      }
    }
  } catch (e) {
    console.error('ShieldBlock: Error notifying tabs:', e);
  }
}
