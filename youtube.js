// ShieldBlock - YouTube Ad Skipper (v8)
// Fixes: DOM-ready crash, iframe injection, SPA navigation, main-world skipAd() call

(function () {
  "use strict";

  let isEnabled = true;
  let isWhitelisted = false;

  // Per-ad state — reset on every new ad
  let adIsPlaying = false;
  let originalMuted = false;
  let seekAttempted = false;

  console.log("ShieldBlock: YouTube Ad Skipper v8 loaded.");

  // ===========================================================================
  // PART 1: Main-world injection — calls YouTube's own internal skipAd()
  // Content scripts live in an isolated world, so we inject a <script> tag to
  // reach the page's JS context where player.skipAd() is accessible.
  // ===========================================================================
  function tryNativeSkip() {
    const script = document.createElement("script");
    script.textContent = `(function() {
      try {
        var p = document.getElementById("movie_player");
        if (!p) return;
        if (typeof p.skipAd === "function") { p.skipAd(); return; }
        if (typeof p.nextVideo === "function") { p.nextVideo(); }
      } catch(e) {}
    })();`;
    (document.head || document.documentElement).appendChild(script);
    script.remove();
  }

  // ===========================================================================
  // PART 2: Core skip logic
  // ===========================================================================
  function skipAd() {
    if (!isEnabled || isWhitelisted) return;

    const player = document.querySelector("#movie_player");
    const isAdShowing = player && player.classList.contains("ad-showing");
    const video = document.querySelector("video");

    // 1. Click any visible skip button — fastest possible skip
    const skipBtns = document.querySelectorAll(
      ".ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern, " +
      ".ytp-skip-button, .ytp-ad-skip-button-slot"
    );
    for (const btn of skipBtns) {
      if (btn && btn.offsetParent !== null) {
        btn.click();
        try { chrome.runtime.sendMessage({ action: "adBlocked", count: 1 }); } catch (_) {}
        return;
      }
    }

    // 2. Close overlay/banner ads
    document.querySelectorAll(".ytp-ad-overlay-close-button")
      .forEach(btn => btn && btn.click());

    // 3. Fast-forward non-skippable ads
    if (isAdShowing && video) {
      if (!adIsPlaying) {
        adIsPlaying = true;
        seekAttempted = false;
        originalMuted = video.muted;
        video.muted = true;            // silence the ad immediately
        tryNativeSkip();               // attempt YouTube's internal skip first
      }

      if (!seekAttempted && isFinite(video.duration) && video.duration > 0) {
        seekAttempted = true;
        video.currentTime = video.duration; // seek to the very end (fires 'ended')
        video.play().catch(() => {});        // keep the player alive so it transitions
        try { chrome.runtime.sendMessage({ action: "adBlocked", count: 1 }); } catch (_) {}
      }

      // Duration not yet known — crank speed so it ends as fast as possible
      if (!seekAttempted) {
        video.playbackRate = 16.0;
      }

    } else if (!isAdShowing && adIsPlaying) {
      // Ad just ended — restore original playback state
      adIsPlaying = false;
      seekAttempted = false;
      if (video) {
        video.muted = originalMuted;
        if (video.playbackRate > 1.0) video.playbackRate = 1.0;
      }
    }
  }

  function dismissAntiAdblockPopup() {
    if (!isEnabled || isWhitelisted) return;
    const popup = document.querySelector("ytd-enforcement-message-view-model");
    if (!popup) return;

    const closeBtn = popup.querySelector("#dismiss-button, .yt-core-button--icon-only");
    if (closeBtn && closeBtn.offsetParent !== null) {
      closeBtn.click();
    } else {
      const dialog = popup.closest("tp-yt-paper-dialog") || popup;
      dialog.remove();
      const backdrop = document.querySelector("tp-yt-iron-overlay-backdrop");
      if (backdrop) backdrop.remove();
      document.body.style.overflow = "";
      const app = document.querySelector("ytd-app");
      if (app) app.style.overflow = "";
    }

    const video = document.querySelector("video");
    if (video && video.paused) video.play().catch(() => {});
  }

  // ===========================================================================
  // PART 3: Engine — MutationObserver (instant) + interval (safety net)
  // ===========================================================================
  let engineInterval = null;
  let adClassObserver = null;
  let domObserver = null;

  // Called on every interval tick AND after SPA navigations.
  // Keeps retrying to attach the player observer until it succeeds.
  function tryAttachObservers() {
    if (!adClassObserver) {
      const playerNode = document.querySelector("#movie_player");
      if (playerNode) {
        adClassObserver = new MutationObserver(skipAd);
        adClassObserver.observe(playerNode, {
          attributes: true,
          attributeFilter: ["class"],
        });
        console.log("ShieldBlock: Attached player class observer.");
      }
    }

    if (!domObserver) {
      const appNode = document.querySelector("ytd-app") || document.body;
      if (appNode) {
        domObserver = new MutationObserver(dismissAntiAdblockPopup);
        domObserver.observe(appNode, { childList: true, subtree: true });
        console.log("ShieldBlock: Attached DOM observer.");
      }
    }
  }

  function startEngine() {
    if (engineInterval) return;
    console.log("ShieldBlock: Engine started.");

    tryAttachObservers(); // try immediately (DOM is ready at document_idle)

    engineInterval = setInterval(() => {
      skipAd();
      dismissAntiAdblockPopup();
      tryAttachObservers(); // re-attach after SPA navigation if observers were lost
    }, 300);
  }

  function stopEngine() {
    if (engineInterval) { clearInterval(engineInterval); engineInterval = null; }
    if (adClassObserver) { adClassObserver.disconnect(); adClassObserver = null; }
    if (domObserver) { domObserver.disconnect(); domObserver = null; }
    console.log("ShieldBlock: Engine stopped.");
  }

  // YouTube SPA navigation: reset per-ad state and re-attach player observer
  window.addEventListener("yt-navigate-finish", () => {
    adIsPlaying = false;
    seekAttempted = false;
    // Player element may have been re-created — detach stale observer
    if (adClassObserver) { adClassObserver.disconnect(); adClassObserver = null; }
    if (isEnabled && !isWhitelisted) tryAttachObservers();
  });

  // ===========================================================================
  // PART 4: State management
  // ===========================================================================
  chrome.runtime.onMessage.addListener((message) => {
    if (message.action === "stateChanged") {
      isEnabled = message.enabled;
      try {
        isWhitelisted = message.whitelist &&
          message.whitelist.includes(window.location.hostname);
      } catch (e) { isWhitelisted = false; }
      if (isEnabled && !isWhitelisted) startEngine();
      else stopEngine();
    }
  });

  async function initialize() {
    try {
      const state = await chrome.runtime.sendMessage({ action: "getState" });
      isEnabled = state.enabled;
      isWhitelisted = state.whitelist &&
        state.whitelist.includes(window.location.hostname);
    } catch (e) { /* default: enabled */ }
    if (isEnabled && !isWhitelisted) startEngine();
  }

  initialize();
})();
