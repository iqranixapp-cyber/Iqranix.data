/* ============================================================
   IQRANIX — CHAT VIEWPORT & CALL LAYER MANAGER
   Add after messages.js, messages-livekit.js and community-nav.js.
   Does not replace or intercept message/call actions.
============================================================ */

(() => {
  "use strict";

  const root = document.documentElement;
  const app = document.getElementById("messagingApp");
  const callOverlay = document.getElementById("callOverlay");
  const incomingOverlay = document.getElementById("incomingCallOverlay");
  const navMount = document.getElementById("communityNavMount");

  if (!app || root.dataset.iqxViewportManager === "ready") return;
  root.dataset.iqxViewportManager = "ready";

  let frame = 0;

  function visible(element) {
    return !!element && !element.hidden &&
      getComputedStyle(element).display !== "none";
  }

  function syncLayers() {
    frame = 0;

    const chatOpen = app.classList.contains("chat-open");
    const callOpen = visible(callOverlay) || visible(incomingOverlay);

    root.classList.toggle("iqx-chat-open", chatOpen);
    root.classList.toggle("iqx-call-open", callOpen);

    // The community navigation script relocates this mount to <html>.
    // Re-apply the state after that relocation if it happens late.
    if (navMount && navMount.parentElement !== root) {
      root.appendChild(navMount);
    }
  }

  function scheduleSync() {
    if (frame) return;
    frame = requestAnimationFrame(syncLayers);
  }

  const appObserver = new MutationObserver(scheduleSync);
  appObserver.observe(app, {
    attributes: true,
    attributeFilter: ["class"],
    subtree: false
  });

  [callOverlay, incomingOverlay].forEach(element => {
    if (!element) return;
    new MutationObserver(scheduleSync).observe(element, {
      attributes: true,
      attributeFilter: ["hidden", "class", "style"]
    });
  });

  // A visual-viewport change is expected when Android opens its keyboard.
  // The nav is already hidden for an open chat; this keeps class state
  // synchronized without moving the page or applying transforms.
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", scheduleSync, { passive: true });
    window.visualViewport.addEventListener("scroll", scheduleSync, { passive: true });
  }

  document.addEventListener("focusin", event => {
    if (event.target?.matches?.("#messageInput")) scheduleSync();
  }, true);

  document.addEventListener("focusout", scheduleSync, true);
  window.addEventListener("pageshow", scheduleSync);
  window.addEventListener("resize", scheduleSync, { passive: true });

  // Also catch the first call/chat state before observers receive mutations.
  syncLayers();

  console.info("[IQRANIX] Chat viewport and call layer manager ready.");
})();
