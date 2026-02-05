(() => {
  if (window.__popupBlockerInjected) return;
  window.__popupBlockerInjected = true;

  const defaultSettings = {
    isActive: false,
    preventNewTabs: true,
    preventNewWindows: true,
    preventWindowOpen: true,
    blockRedirects: true,
    blockAdNavigation: true,
    blockIframeRedirects: true
  };

  window.__popupBlockerSettings = { ...defaultSettings };

  window.addEventListener("popup-blocker:settings-updated", (event) => {
    window.__popupBlockerSettings = { ...defaultSettings, ...(event?.detail || {}) };
  });

  // Whitelist of trusted domains that should never be blocked
  const trustedDomains = [
    /^https?:\/\/(www\.)?(google\.com|googleapis\.com|gstatic\.com|googletagmanager\.com|googlesyndication\.com|googleusercontent\.com|google-analytics\.com|doubleclick\.net)\//i,
    /^https?:\/\/(docs|drive|sheets|slides|sites|script)\.google\.com\//i
  ];

  function isTrustedDomain(url) {
    if (!url || typeof url !== "string") return false;
    return trustedDomains.some((pattern) => pattern.test(url));
  }

  function isBlockedUrl(url) {
    if (!url || typeof url !== "string") return false;
    // Don't block trusted domains
    if (isTrustedDomain(url)) return false;
    const blockedPatterns = [
      /redirect|ad(click|serve|track|service|network|tech|server|exchange|delivery|manager|tag|link|gateway|redirect|traffic|rotate)/i,
      /affiliate|rotator|track(er|ing)|click[-_]?redirect/i,
      /popup(ad|redirect)|push(subscribe|traffic|notification)/i,
      /outbrain|taboola|revcontent|adnxs|rubicon|openx|pubmatic|indexexchange/i,
      /adsystem|advertising|adserver|adtracking|adtech/i,
      /banner|sponsor|promo.*redirect|offerwall|survey.*redirect/i,
      /(track|analytics|stats|metric).*redirect|conversion.*redirect/i
    ];
    // Note: Removed doubleclick and googlesyndication from patterns as they're part of trusted Google domains
    return blockedPatterns.some(pattern => pattern.test(url));
  }

  // Track last user interaction to distinguish user-initiated vs script-initiated popups
  let lastUserInteraction = 0;
  const USER_INTERACTION_TIMEOUT = 1000; // 1 second window
  
  document.addEventListener('click', () => {
    lastUserInteraction = Date.now();
  }, true);
  document.addEventListener('keydown', () => {
    lastUserInteraction = Date.now();
  }, true);

  // Block window.open()
  const nativeOpen = window.open;
  window.open = function (...args) {
    const cfg = window.__popupBlockerSettings || defaultSettings;
    if (cfg.isActive && cfg.preventWindowOpen) {
      const url = args?.[0];
      if (url && isBlockedUrl(url)) {
        // Check if this was triggered by user interaction (within 1 second)
        const timeSinceInteraction = Date.now() - lastUserInteraction;
        const isUserInitiated = timeSinceInteraction < USER_INTERACTION_TIMEOUT;
        
        // Only block if not user-initiated
        if (!isUserInitiated) {
          window.dispatchEvent(
            new CustomEvent("popup-blocker:blocked", { detail: { kind: "windowOpen", url } })
          );
          return null;
        }
      }
    }
    return nativeOpen.apply(window, args);
  };

  // Intercept History API (pushState/replaceState)
  const nativePushState = history.pushState;
  const nativeReplaceState = history.replaceState;
  
  history.pushState = function(...args) {
    const cfg = window.__popupBlockerSettings || defaultSettings;
    if (cfg.isActive && cfg.blockRedirects) {
      const url = args?.[2];
      if (url && isBlockedUrl(url)) {
        // Check if this was triggered by user interaction
        const timeSinceInteraction = Date.now() - lastUserInteraction;
        const isUserInitiated = timeSinceInteraction < USER_INTERACTION_TIMEOUT;
        
        if (!isUserInitiated) {
          window.dispatchEvent(
            new CustomEvent("popup-blocker:blocked", { detail: { kind: "history-pushstate", url } })
          );
          return;
        }
      }
    }
    return nativePushState.apply(history, args);
  };

  history.replaceState = function(...args) {
    const cfg = window.__popupBlockerSettings || defaultSettings;
    if (cfg.isActive && cfg.blockRedirects) {
      const url = args?.[2];
      if (url && isBlockedUrl(url)) {
        // Check if this was triggered by user interaction
        const timeSinceInteraction = Date.now() - lastUserInteraction;
        const isUserInitiated = timeSinceInteraction < USER_INTERACTION_TIMEOUT;
        
        if (!isUserInitiated) {
          window.dispatchEvent(
            new CustomEvent("popup-blocker:blocked", { detail: { kind: "history-replacestate", url } })
          );
          return;
        }
      }
    }
    return nativeReplaceState.apply(history, args);
  };

  // Intercept location methods (safer than property interception)
  try {
    const originalLocation = window.location;
    const nativeAssign = originalLocation.assign;
    const nativeReplace = originalLocation.replace;
    
    if (nativeAssign) {
      originalLocation.assign = function(url) {
        const cfg = window.__popupBlockerSettings || defaultSettings;
        if (cfg.isActive && cfg.blockRedirects && url && isBlockedUrl(String(url))) {
          window.dispatchEvent(
            new CustomEvent("popup-blocker:blocked", { detail: { kind: "location-assign", url: String(url) } })
          );
          return;
        }
        return nativeAssign.call(this, url);
      };
    }

    if (nativeReplace) {
      originalLocation.replace = function(url) {
        const cfg = window.__popupBlockerSettings || defaultSettings;
        if (cfg.isActive && cfg.blockRedirects && url && isBlockedUrl(String(url))) {
          window.dispatchEvent(
            new CustomEvent("popup-blocker:blocked", { detail: { kind: "location-replace", url: String(url) } })
          );
          return;
        }
        return nativeReplace.call(this, url);
      };
    }

    // Intercept location.href setter (more compatible approach)
    try {
      const locationHrefDescriptor = Object.getOwnPropertyDescriptor(originalLocation, "href") ||
                                     Object.getOwnPropertyDescriptor(Object.getPrototypeOf(originalLocation), "href");
      
      if (locationHrefDescriptor && locationHrefDescriptor.configurable) {
        Object.defineProperty(originalLocation, "href", {
          get: locationHrefDescriptor.get,
          set: function(value) {
            const cfg = window.__popupBlockerSettings || defaultSettings;
            const urlStr = String(value || "");
            if (cfg.isActive && cfg.blockRedirects && urlStr && isBlockedUrl(urlStr)) {
              window.dispatchEvent(
                new CustomEvent("popup-blocker:blocked", { detail: { kind: "location-href", url: urlStr } })
              );
              return;
            }
            locationHrefDescriptor.set.call(this, value);
          },
          configurable: true,
          enumerable: true
        });
      }
    } catch (e) {
      // Location href interception failed, continue without it
      console.debug("Popup Blocker: Could not intercept location.href", e);
    }
  } catch (e) {
    // Location method interception failed, continue without it
    console.debug("Popup Blocker: Could not intercept location methods", e);
  }

  // Intercept Fetch API for redirect detection
  const nativeFetch = window.fetch;
  window.fetch = function(...args) {
    const cfg = window.__popupBlockerSettings || defaultSettings;
    if (cfg.isActive && cfg.blockRedirects) {
      const url = typeof args[0] === "string" ? args[0] : args[0]?.url || "";
      if (url && isBlockedUrl(url)) {
        window.dispatchEvent(
          new CustomEvent("popup-blocker:blocked", { detail: { kind: "fetch-redirect", url } })
        );
        return Promise.reject(new Error("Blocked by Popup Blocker"));
      }
    }
    const promise = nativeFetch.apply(this, args);
    if (cfg.isActive && cfg.blockRedirects) {
      return promise.then(response => {
        if (response.redirected) {
          const redirectUrl = response.url;
          const currentCfg = window.__popupBlockerSettings || defaultSettings;
          if (currentCfg.isActive && currentCfg.blockRedirects && isBlockedUrl(redirectUrl)) {
            window.dispatchEvent(
              new CustomEvent("popup-blocker:blocked", { detail: { kind: "fetch-response-redirect", url: redirectUrl } })
            );
            throw new Error("Redirect blocked by Popup Blocker");
          }
        }
        return response;
      }).catch(err => {
        if (err.message && err.message.includes("blocked")) {
          throw err;
        }
        // Re-throw other errors normally
        throw err;
      });
    }
    return promise;
  };

  // Block meta refresh tags
  const metaObserver = new MutationObserver((mutations) => {
    const cfg = window.__popupBlockerSettings || defaultSettings;
    if (!cfg.isActive || !cfg.blockRedirects) return;
    mutations.forEach((mutation) => {
      mutation.addedNodes.forEach((node) => {
        if (!(node instanceof HTMLElement)) return;
        if (node.tagName === "META" && (node.httpEquiv || "").toLowerCase() === "refresh") {
          const content = node.getAttribute("content") || "";
          const urlMatch = content.match(/url[=:]\s*(.+)/i);
          const url = urlMatch ? urlMatch[1].trim() : "";
          if (!url || isBlockedUrl(url)) {
            node.remove();
            window.dispatchEvent(
              new CustomEvent("popup-blocker:blocked", { detail: { kind: "meta-refresh", html: node.outerHTML, url } })
            );
          }
        }
      });
    });
  });

  metaObserver.observe(document.documentElement || document.head || document.body, {
    childList: true,
    subtree: true
  });
})();

