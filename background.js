const defaultSettings = {
  isActive: false,
  preventNewTabs: true,
  preventNewWindows: true,
  preventWindowOpen: true,
  blockRedirects: true,
  blockAdNavigation: true,
  blockIframeRedirects: true
};

const BADGE = {
  active: { text: "ON", color: "#4CAF50" },
  inactive: { text: "", color: "#9E9E9E" }
};

let state = { ...defaultSettings };
let initialized = false;
let blockedCount = 0; // Statistics counter
const whitelistedDomains = new Set(); // Whitelist for allowed domains
const suspiciousPatterns = [
  /click[-_]?redirect|redirect[-_]?click/i,
  /track(er|ing)[-_]?redirect|redirect[-_]?track/i,
  /doubleclick|googlesyndication/i,
  /adservice|ad[-_]?service|adserver|adtracking/i,
  /popup(ad|redirect)|redirect.*popup/i,
  /push(subscribe|traffic|notification)/i,
  /outbrain|taboola|revcontent|contentad/i,
  /adnxs|rubicon|openx|pubmatic|indexexchange|appnexus/i,
  /adsystem|advertising|adtech|adnetwork|adnetwork/i,
  /affiliate.*redirect|rotator|banner.*redirect/i,
  /offerwall|survey.*redirect|promo.*redirect/i,
  /ad[-_]?(click|serve|track|delivery|exchange|gateway|link|manager|redirect|rotate|tag|traffic)/i,
  /(track|analytics|stats|metric).*redirect|conversion.*redirect/i,
  /advertising[-_]?redirect|sponsor.*redirect/i,
  /click.*redirect|redirect.*click/i,
  /utm_source.*redirect|campaign.*redirect/i
];

chrome.runtime.onInstalled.addListener((details) => {
  init();
  if (details.reason === "install") {
    showWelcomePage();
  }
});

chrome.runtime.onStartup.addListener(() => init());

init();

function init() {
  if (initialized) return;
  initialized = true;
  loadSettings().then(() => {
    updateBadge();
    refreshDeclarativeRules();
  });
}

async function loadSettings() {
  const [localData, syncData] = await Promise.all([
    chrome.storage.local.get(["settings", "whitelistedDomains", "blockedCount"]),
    chrome.storage.sync.get("settings")
  ]);
  const stored = localData.settings || syncData.settings || {};
  state = { ...defaultSettings, ...stored };
  
  // Load whitelist
  if (localData.whitelistedDomains) {
    whitelistedDomains.clear();
    localData.whitelistedDomains.forEach(domain => whitelistedDomains.add(domain));
  }
  
  // Load statistics
  blockedCount = localData.blockedCount || 0;
  
  await persistState();
}

async function persistState() {
  await Promise.all([
    chrome.storage.local.set({ 
      settings: state,
      whitelistedDomains: Array.from(whitelistedDomains),
      blockedCount: blockedCount
    }),
    chrome.storage.sync.set({ settings: state })
  ]);
  updateBadge();
  await refreshDeclarativeRules();
  notifyClients();
}

function notifyClients() {
  try {
    chrome.runtime.sendMessage({ type: "stateUpdated", payload: state }, () => void chrome.runtime.lastError);
  } catch (err) {
    console.debug("Popup Blocker: no popup connected", err?.message);
  }
}

function updateBadge() {
  const badge = state.isActive ? BADGE.active : BADGE.inactive;
  chrome.action.setBadgeText({ text: badge.text });
  chrome.action.setBadgeBackgroundColor({ color: badge.color });
}

async function refreshDeclarativeRules() {
  const ruleIds = [1001, 1002, 1003, 1004, 1005];
  const addRules = [];
  
  if (state.isActive && (state.blockRedirects || state.blockAdNavigation)) {
    // Block URLs containing redirect patterns, but exclude trusted Google domains
    const excludedGoogleDomains = [
      "google.com", "www.google.com", "googleapis.com", "gstatic.com", 
      "googletagmanager.com", "googlesyndication.com", "googleusercontent.com", 
      "google-analytics.com", "doubleclick.net", "docs.google.com", 
      "drive.google.com", "sheets.google.com", "slides.google.com", 
      "sites.google.com", "script.google.com"
    ];
    
    addRules.push(
      {
        id: 1001,
        priority: 1,
        action: { type: "block" },
        condition: {
          urlFilter: "|*redirect*",
          resourceTypes: ["main_frame", "sub_frame"],
          excludedRequestDomains: excludedGoogleDomains
        }
      },
      {
        id: 1002,
        priority: 1,
        action: { type: "block" },
        condition: {
          urlFilter: "|*adclick*",
          resourceTypes: ["main_frame", "sub_frame"],
          excludedRequestDomains: excludedGoogleDomains
        }
      },
      {
        id: 1003,
        priority: 1,
        action: { type: "block" },
        condition: {
          urlFilter: "|*adservice*",
          resourceTypes: ["main_frame", "sub_frame"],
          excludedRequestDomains: excludedGoogleDomains
        }
      },
      {
        id: 1004,
        priority: 1,
        action: { type: "block" },
        condition: {
          urlFilter: "|*affiliate*",
          resourceTypes: ["main_frame", "sub_frame"],
          excludedRequestDomains: excludedGoogleDomains
        }
      }
    );
    // Removed doubleclick rule (id: 1005) as it's part of trusted Google domains
  }
  
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: ruleIds,
    addRules
  });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message?.type) return;
  switch (message.type) {
    case "getState":
      sendResponse({ 
        settings: state,
        blockedCount: blockedCount,
        whitelistedDomains: Array.from(whitelistedDomains)
      });
      break;
    case "toggleActive":
      state.isActive = message.payload?.isActive ?? !state.isActive;
      persistState();
      sendResponse({ settings: state });
      break;
    case "updateSettings":
      state = { ...state, ...message.payload };
      persistState();
      sendResponse({ settings: state });
      break;
    case "logBlock":
      console.info("Popup Blocker", message.payload);
      break;
    case "getCurrentTabDomain":
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs[0]) {
          const domain = getDomainFromUrl(tabs[0].url);
          sendResponse({ 
            domain,
            isWhitelisted: domain ? whitelistedDomains.has(domain) : false
          });
        } else {
          sendResponse({ domain: null, isWhitelisted: false });
        }
      });
      return true; // Keep channel open for async response
    case "toggleWhitelist":
      const domain = message.payload?.domain;
      if (domain) {
        if (whitelistedDomains.has(domain)) {
          whitelistedDomains.delete(domain);
        } else {
          whitelistedDomains.add(domain);
        }
        persistState();
        sendResponse({ 
          whitelistedDomains: Array.from(whitelistedDomains),
          isWhitelisted: whitelistedDomains.has(domain)
        });
      }
      break;
    case "resetStats":
      blockedCount = 0;
      persistState();
      sendResponse({ blockedCount: 0 });
      break;
    default:
      break;
  }
  return true;
});

chrome.tabs.onCreated.addListener((tab) => {
  if (!state.isActive || !state.preventNewTabs) return;
  if (!tab.id) return;
  const url = tab.pendingUrl || tab.url || "";
  
  // Don't block empty URLs, about:blank, chrome://newtab, trusted domains, or whitelisted domains
  if (!url || isTrustedDomain(url) || isWhitelisted(url)) return;
  
  // Only block if URL is suspicious AND tab was created programmatically
  // If tab has openerTabId, it was likely created by script
  const scriptCreated = typeof tab.openerTabId === "number";
  if (scriptCreated && isSuspiciousUrl(url)) {
    chrome.tabs.remove(tab.id);
    reportBlock("tab", { url, tabId: tab.id });
  }
});

chrome.windows.onCreated.addListener((window) => {
  if (!state.isActive || !state.preventNewWindows) return;
  chrome.tabs.query({ windowId: window.id }, (tabs) => {
    if (chrome.runtime.lastError) return;
    const firstTab = tabs?.[0];
    if (!firstTab) return;
    const url = firstTab.pendingUrl || firstTab.url || "";
    
    // Don't block empty URLs, about:blank, chrome://newtab, or trusted domains
    if (!url || isTrustedDomain(url)) return;
    
    const suspicious = isSuspiciousUrl(url);
    const scriptCreated = typeof firstTab.openerTabId === "number";
    // Only block if it's a popup window OR (suspicious URL AND script-created)
    if (window.type === "popup" || (suspicious && scriptCreated)) {
      chrome.windows.remove(window.id);
      reportBlock("window", { url, windowId: window.id });
    }
  });
});

chrome.webNavigation.onBeforeNavigate.addListener((details) => {
  if (!state.isActive) return;
  const url = details.url || "";
  
  // Don't block trusted domains or whitelisted domains
  if (isTrustedDomain(url) || isWhitelisted(url)) return;
  
  if (details.frameId === 0) {
    if (state.blockRedirects && isAdRedirect(url)) {
      chrome.tabs.update(details.tabId, { url: "about:blank" });
      reportBlock("redirect", { url, tabId: details.tabId });
    } else if (state.blockAdNavigation && isSuspiciousUrl(url)) {
      chrome.tabs.update(details.tabId, { url: "about:blank" });
      reportBlock("ad-navigation", { url, tabId: details.tabId });
    }
  } else if (state.blockIframeRedirects && (isAdRedirect(url) || isSuspiciousUrl(url))) {
    chrome.tabs.sendMessage(details.tabId, { type: "cancelFrame", frameId: details.frameId, url }, () => void chrome.runtime.lastError);
    reportBlock("iframe", { url, tabId: details.tabId, frameId: details.frameId });
  }
}, { url: [{ schemes: ["http", "https"] }] });

function reportBlock(kind, meta) {
  blockedCount++;
  chrome.storage.local.set({ blockedCount });
  chrome.runtime.sendMessage({ type: "blockEvent", payload: { kind, meta, ts: Date.now() } }, () => void chrome.runtime.lastError);
}

function getDomainFromUrl(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

function isWhitelisted(url) {
  const domain = getDomainFromUrl(url);
  return domain && whitelistedDomains.has(domain);
}

// Whitelist of trusted domains that should never be blocked
const trustedDomains = [
  /^https?:\/\/(www\.)?(google\.com|googleapis\.com|gstatic\.com|googletagmanager\.com|googlesyndication\.com|googleusercontent\.com|google-analytics\.com|doubleclick\.net)\//i,
  /^https?:\/\/(docs|drive|sheets|slides|sites|script)\.google\.com\//i,
  /^chrome:\/\//i,
  /^about:(blank|newtab|home)$/i
];

function isTrustedDomain(url = "") {
  if (!url) return true; // Empty URLs are trusted (user-created tabs)
  return trustedDomains.some((pattern) => pattern.test(url));
}

function isSuspiciousUrl(url = "") {
  if (!url) return false;
  // Don't block trusted domains
  if (isTrustedDomain(url)) return false;
  return suspiciousPatterns.some((pattern) => pattern.test(url));
}

function isAdRedirect(url = "") {
  if (!url) return false;
  // Don't block trusted domains
  if (isTrustedDomain(url)) return false;
  const patterns = [
    /redirect|ad(click|serve|track|service|network|tech|server|exchange|delivery|manager|tag|link|gateway|redirect|traffic|rotate)/i,
    /affiliate|rotator|track(er|ing)|click[-_]?redirect/i,
    /popup(ad|redirect)|push(subscribe|traffic|notification)/i,
    /outbrain|taboola|revcontent|adnxs|rubicon|openx|pubmatic|indexexchange/i,
    /adsystem|advertising|adserver|adtracking|adtech/i,
    /banner|sponsor|promo.*redirect|offerwall|survey.*redirect/i,
    /(track|analytics|stats|metric).*redirect|conversion.*redirect/i
  ];
  // Note: Removed doubleclick and googlesyndication from patterns as they're part of trusted Google domains
  return patterns.some(pattern => pattern.test(url));
}

async function showWelcomePage() {
  try {
    const welcomeUrl = chrome.runtime.getURL("welcome/index.html");
    await chrome.tabs.create({ url: welcomeUrl });
  } catch (err) {
    console.error("Popup Blocker: Failed to open welcome page", err);
  }
}
