const defaultSettings = {
  isActive: false,
  preventNewTabs: true,
  preventNewWindows: true,
  preventWindowOpen: true,
  blockRedirects: true,
  blockAdNavigation: true,
  blockIframeRedirects: true
};

let settings = { ...defaultSettings };
let bridgeReadyPromise = null;

init();

async function init() {
  try {
    await ensureBridgeInjected();
  } catch (err) {
    // bridge injection failed, continue with degraded functionality
  }
  await hydrateSettings();
  setupDomObservers();
}

async function hydrateSettings() {
  try {
    const response = await sendMessage({ type: "getState" });
    if (response?.settings) {
      settings = { ...settings, ...response.settings };
    }
  } catch (err) {
    console.warn("Popup Blocker: unable to load state", err);
  }
  broadcastSettingsToPage();
  // Check whitelist after loading settings
  await checkWhitelist();
}

function sendMessage(message) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        resolve(undefined);
        return;
      }
      resolve(response);
    });
  });
}

function broadcastSettingsToPage() {
  const payload = JSON.parse(JSON.stringify(settings));
  window.dispatchEvent(new CustomEvent("popup-blocker:settings-updated", { detail: payload }));
}

// Check if current domain is whitelisted
async function checkWhitelist() {
  try {
    const response = await sendMessage({ type: "getCurrentTabDomain" });
    if (response?.isWhitelisted) {
      // Disable blocking for whitelisted domains
      settings.isActive = false;
      broadcastSettingsToPage();
    }
  } catch (err) {
    console.debug("Popup Blocker: Could not check whitelist", err);
  }
}

// Check whitelist when settings are updated
chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "stateUpdated" && message.payload) {
    settings = { ...settings, ...message.payload };
    broadcastSettingsToPage();
    checkWhitelist();
  }
  if (message?.type === "cancelFrame" && settings.blockIframeRedirects) {
    dismissIframeByUrl(message.url);
  }
});

function ensureBridgeInjected() {
  if (bridgeReadyPromise) return bridgeReadyPromise;
  bridgeReadyPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = chrome.runtime.getURL("pageBridge.js");
    script.onload = () => {
      script.remove();
      resolve();
    };
    script.onerror = (err) => {
      script.remove();
      console.warn("Popup Blocker: bridge failed to load", err);
      reject(err);
    };
    (document.documentElement || document.head || document.body).appendChild(script);
  });
  return bridgeReadyPromise;
}

window.addEventListener("popup-blocker:blocked", (event) => {
  chrome.runtime.sendMessage({
    type: "logBlock",
    payload: {
      page: location.href,
      detail: event.detail
    }
  });
});

function setupDomObservers() {
  const observer = new MutationObserver((mutations) => {
    if (!settings.isActive) return;
    mutations.forEach((mutation) => {
      mutation.addedNodes.forEach((node) => {
        if (!(node instanceof HTMLElement)) return;
        if (settings.blockIframeRedirects && node.tagName === "IFRAME") {
          handleIframe(node);
        }
        if (settings.blockRedirects && node.tagName === "META") {
          const httpEquiv = (node.getAttribute("http-equiv") || "").toLowerCase();
          if (httpEquiv === "refresh") {
            node.remove();
            chrome.runtime.sendMessage({ type: "logBlock", payload: { kind: "meta-refresh", page: location.href } });
          }
        }
        if (settings.blockAdNavigation && node.tagName === "SCRIPT") {
          const text = node.textContent || "";
          // Enhanced script redirect detection
          const redirectPatterns = [
            /location\.(assign|replace|href)\s*=\s*["']([^"']+)["']/i,
            /window\.location\s*=\s*["']([^"']+)["']/i,
            /document\.location\s*=\s*["']([^"']+)["']/i,
            /location\.replace\s*\(["']([^"']+)["']\)/i,
            /location\.assign\s*\(["']([^"']+)["']\)/i
          ];
          
          for (const pattern of redirectPatterns) {
            const match = text.match(pattern);
            if (match) {
              const redirectUrl = match[2] || match[1] || "";
              if (isRedirectUrl(redirectUrl) || /ad|redirect|click|affiliate|track/i.test(text)) {
                node.remove();
                chrome.runtime.sendMessage({ 
                  type: "logBlock", 
                  payload: { kind: "script-redirect", page: location.href, url: redirectUrl } 
                });
                break;
              }
            }
          }
        }
      });
    });
  });
  observer.observe(document.documentElement || document.body, { subtree: true, childList: true });
}

function handleIframe(iframe) {
  const src = iframe.src || iframe.getAttribute("src") || "";
  const dataSrc = iframe.getAttribute("data-src") || "";
  const srcdoc = iframe.getAttribute("srcdoc") || "";
  
  // Check multiple iframe source attributes
  if (isRedirectUrl(src) || isRedirectUrl(dataSrc)) {
    iframe.remove();
    chrome.runtime.sendMessage({ type: "logBlock", payload: { kind: "iframe", page: location.href, url: src || dataSrc } });
    return;
  }
  
  // Check srcdoc for inline redirects
  if (srcdoc && /location|redirect|meta.*refresh/i.test(srcdoc)) {
    if (settings.blockIframeRedirects) {
      iframe.remove();
      chrome.runtime.sendMessage({ type: "logBlock", payload: { kind: "iframe-srcdoc-redirect", url: src } });
      return;
    }
  }
  
  // Monitor iframe for dynamic changes
  const observer = new MutationObserver(() => {
    const currentSrc = iframe.src || "";
    if (currentSrc && isRedirectUrl(currentSrc)) {
      iframe.remove();
      observer.disconnect();
      chrome.runtime.sendMessage({ type: "logBlock", payload: { kind: "iframe-dynamic-redirect", url: currentSrc } });
    }
  });
  
  observer.observe(iframe, { attributes: true, attributeFilter: ["src", "data-src"] });
  
  iframe.addEventListener("load", () => {
    try {
      const doc = iframe.contentDocument;
      if (!doc) {
        // Cross-origin iframe - check src again on load
        if (settings.blockIframeRedirects && isRedirectUrl(src)) {
          iframe.remove();
          observer.disconnect();
        }
        return;
      }
      const meta = doc.querySelector("meta[http-equiv='refresh']");
      if (meta && settings.blockIframeRedirects) {
        iframe.remove();
        observer.disconnect();
        chrome.runtime.sendMessage({ type: "logBlock", payload: { kind: "iframe-refresh", url: src } });
      }
      // Check for script-based redirects in iframe
      const scripts = doc.querySelectorAll("script");
      scripts.forEach(script => {
        const scriptText = script.textContent || "";
        if (/location\.(assign|replace|href)\s*=/.test(scriptText) && isRedirectUrl(scriptText)) {
          iframe.remove();
          observer.disconnect();
          chrome.runtime.sendMessage({ type: "logBlock", payload: { kind: "iframe-script-redirect", url: src } });
        }
      });
    } catch (err) {
      // Cross-origin iframe - remove if suspicious
      if (settings.blockIframeRedirects && isRedirectUrl(src)) {
        iframe.remove();
        observer.disconnect();
      }
    }
  }, { once: true });
  
  // Cleanup observer if iframe is removed
  setTimeout(() => {
    if (!iframe.isConnected) {
      observer.disconnect();
    }
  }, 5000);
}

function dismissIframeByUrl(url) {
  if (!url) return;
  document.querySelectorAll("iframe").forEach((frame) => {
    if (frame.src && frame.src.includes(url)) {
      frame.remove();
    }
  });
}

// Whitelist of trusted domains that should never be blocked
const trustedDomains = [
  /^https?:\/\/(www\.)?(google\.com|googleapis\.com|gstatic\.com|googletagmanager\.com|googlesyndication\.com|googleusercontent\.com|google-analytics\.com|doubleclick\.net)\//i,
  /^https?:\/\/(docs|drive|sheets|slides|sites|script)\.google\.com\//i
];

function isTrustedDomain(url) {
  if (!url || typeof url !== "string") return false;
  return trustedDomains.some((pattern) => pattern.test(url));
}

function isRedirectUrl(url = "") {
  if (!url) return false;
  // Don't block trusted domains
  if (isTrustedDomain(url)) return false;
  const patterns = [
    /redirect|adservice|trk|affiliate/i,
    /ad(click|serve|track|service|network|tech|server|exchange|delivery|manager|tag|link|gateway|redirect|traffic|rotate)/i,
    /click[-_]?redirect|track(er|ing)[-_]?redirect|popup(ad|redirect)/i,
    /outbrain|taboola|revcontent|adnxs|rubicon|openx|pubmatic|indexexchange/i,
    /adsystem|advertising|adserver|adtracking|adtech/i,
    /banner|sponsor|promo.*redirect|offerwall|survey.*redirect/i,
    /push(subscribe|traffic|notification)/i,
    /(track|analytics|stats|metric).*redirect|conversion.*redirect/i
  ];
  // Note: Removed doubleclick, googlesyndication, and googletagservices from patterns as they're part of trusted Google domains
  return patterns.some(pattern => pattern.test(url));
}
