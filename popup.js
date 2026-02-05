const toggleFields = [
  "preventNewTabs",
  "preventNewWindows",
  "preventWindowOpen",
  "blockRedirects",
  "blockAdNavigation",
  "blockIframeRedirects"
];

const toggleElements = Object.fromEntries(
  toggleFields.map((id) => [id, document.getElementById(id)])
);
const toggleButton = document.getElementById("toggleExtension");
const statusIndicator = document.getElementById("statusIndicator");
const blockedCountEl = document.getElementById("blockedCount");
const resetStatsBtn = document.getElementById("resetStats");
const currentSiteSection = document.getElementById("currentSiteSection");
const currentSiteName = document.getElementById("currentSiteName");
const toggleWhitelistBtn = document.getElementById("toggleWhitelist");
const statsSection = document.getElementById("statsSection");

let settings = null;
let currentDomain = null;
let isWhitelisted = false;

init();

async function init() {
  toggleButton.disabled = true;
  const response = await sendMessage({ type: "getState" });
  settings = response?.settings;
  if (!settings) {
    settings = getDefaultSettings();
  }
  
  // Load statistics
  if (response?.blockedCount !== undefined) {
    blockedCountEl.textContent = response.blockedCount;
    statsSection.style.display = 'block';
  }
  
  // Load current tab domain
  try {
    const tabResponse = await sendMessage({ type: "getCurrentTabDomain" });
    if (tabResponse?.domain) {
      currentDomain = tabResponse.domain;
      isWhitelisted = tabResponse.isWhitelisted || false;
      currentSiteName.textContent = currentDomain;
      toggleWhitelistBtn.textContent = isWhitelisted ? "Block popups" : "Allow popups";
      currentSiteSection.style.display = 'block';
    }
  } catch (err) {
    console.debug("Could not get current tab domain", err);
  }
  
  applySettingsToUi();
  toggleButton.disabled = false;
  registerEvents();
}

function registerEvents() {
  toggleButton.addEventListener("click", async () => {
    const nextActive = !settings.isActive;
    const response = await sendMessage({ type: "toggleActive", payload: { isActive: nextActive } });
    settings = response?.settings || settings;
    applySettingsToUi();
  });

  toggleFields.forEach((field) => {
    toggleElements[field].addEventListener("change", async (event) => {
      const response = await sendMessage({
        type: "updateSettings",
        payload: { [field]: event.target.checked }
      });
      settings = response?.settings || settings;
      applySettingsToUi();
    });
  });

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === "stateUpdated" && message.payload) {
      settings = { ...settings, ...message.payload };
      applySettingsToUi();
    }
  });

  // Reset stats button
  if (resetStatsBtn) {
    resetStatsBtn.addEventListener("click", async () => {
      const response = await sendMessage({ type: "resetStats" });
      if (response?.blockedCount !== undefined) {
        blockedCountEl.textContent = response.blockedCount;
      }
    });
  }

  // Toggle whitelist for current site
  if (toggleWhitelistBtn) {
    toggleWhitelistBtn.addEventListener("click", async () => {
      if (!currentDomain) return;
      const response = await sendMessage({ 
        type: "toggleWhitelist", 
        payload: { domain: currentDomain } 
      });
      if (response) {
        isWhitelisted = response.isWhitelisted;
        toggleWhitelistBtn.textContent = isWhitelisted ? "Block popups" : "Allow popups";
      }
    });
  }
}

function applySettingsToUi() {
  if (!settings) return;
  toggleFields.forEach((field) => {
    toggleElements[field].checked = Boolean(settings[field]);
  });
  if (settings.isActive) {
    statusIndicator.textContent = "Active";
    statusIndicator.classList.replace("status--inactive", "status--active");
    toggleButton.textContent = "Stop";
    toggleButton.classList.add("primary--danger");
  } else {
    statusIndicator.textContent = "Inactive";
    statusIndicator.classList.replace("status--active", "status--inactive");
    toggleButton.textContent = "Start";
    toggleButton.classList.remove("primary--danger");
  }
}

function getDefaultSettings() {
  return {
    isActive: false,
    preventNewTabs: true,
    preventNewWindows: true,
    preventWindowOpen: true,
    blockRedirects: true,
    blockAdNavigation: true,
    blockIframeRedirects: true
  };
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

// Set popup height to fit content
function adjustPopupHeight() {
  const popup = document.querySelector('.popup');
  if (popup) {
    const height = popup.scrollHeight;
    document.documentElement.style.height = height + 'px';
    document.body.style.height = height + 'px';
  }
}

// Adjust height after content loads
window.addEventListener('load', () => {
  adjustPopupHeight();
  setTimeout(adjustPopupHeight, 100);
});

// Adjust height when content changes
new MutationObserver(() => {
  adjustPopupHeight();
}).observe(document.body, { childList: true, subtree: true });
