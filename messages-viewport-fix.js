/* ============================================================
   IQRANIX MESSAGES — MOBILE INBOX / MEDIA REPAIR
   Load this classic script BEFORE messages.js.
   It corrects the media observer scroll root and gives stalled
   media loads a visible recovery state without changing Firebase.
============================================================ */
(() => {
  "use strict";

  const NativeIntersectionObserver = window.IntersectionObserver;

  if (NativeIntersectionObserver && !window.__iqranixMessageObserverFixed) {
    class IqranixMessageIntersectionObserver extends NativeIntersectionObserver {
      constructor(callback, options = {}) {
        const requestedRoot = options && options.root;
        const correctedRoot =
          requestedRoot && requestedRoot.id === "messageList"
            ? document.getElementById("chatArea")
            : requestedRoot;

        super(callback, { ...options, root: correctedRoot || null });
      }
    }

    window.IntersectionObserver = IqranixMessageIntersectionObserver;
    window.__iqranixMessageObserverFixed = true;
  }

  const RETRY_DELAY = 25000;

  function decorateMediaPlaceholders(root = document) {
    root.querySelectorAll?.(".message-media-placeholder").forEach(placeholder => {
      const isVoice = /voice message/i.test(placeholder.textContent || "");
      if (!isVoice) return;

      placeholder.classList.add("iqx-voice-loading");

      if (placeholder.dataset.iqxTimeoutInstalled === "true") return;
      placeholder.dataset.iqxTimeoutInstalled = "true";

      window.setTimeout(() => {
        if (!placeholder.isConnected) return;
        if (!/loading voice message/i.test(placeholder.textContent || "")) return;

        placeholder.classList.remove("iqx-voice-loading");
        placeholder.classList.add("iqx-media-failed");
        placeholder.textContent = "";

        const message = document.createElement("span");
        message.textContent = "Voice message is taking too long to load.";

        const retry = document.createElement("button");
        retry.type = "button";
        retry.className = "iqx-media-retry";
        retry.textContent = "Reload chat";
        retry.setAttribute("aria-label", "Reload chat and retry loading this voice message");

        placeholder.append(message, retry);
      }, RETRY_DELAY);
    });
  }

  const initialScan = () => decorateMediaPlaceholders();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initialScan, { once: true });
  } else {
    initialScan();
  }

  const observer = new MutationObserver(records => {
    for (const record of records) {
      record.addedNodes.forEach(node => {
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        if (node.matches?.(".message-media-placeholder")) {
          decorateMediaPlaceholders(node.parentElement || document);
        } else {
          decorateMediaPlaceholders(node);
        }
      });
    }
  });

  const startObserver = () => {
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
      decorateMediaPlaceholders();
    }
  };

  if (document.body) startObserver();
  else document.addEventListener("DOMContentLoaded", startObserver, { once: true });

  document.addEventListener("click", event => {
    const retry = event.target instanceof Element
      ? event.target.closest(".iqx-media-retry")
      : null;
    if (!retry) return;
    event.preventDefault();
    retry.disabled = true;
    retry.textContent = "Reloading…";
    window.location.reload();
  });

  console.info("[IQRANIX] Inbox and media viewport repair loaded.");
})();
