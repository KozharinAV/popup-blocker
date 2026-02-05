# Popup Blocker

A powerful Chrome extension that protects users from unwanted popups, redirects, and intrusive windows while browsing. Built with Manifest V3 for modern Chrome browsers.

## 🛡️ Features

### Core Protection
- **Popup Blocking**: Blocks `window.open()` calls and prevents programmatically opened tabs and windows
- **Redirect Protection**: Blocks redirect attempts to suspicious domains, ad auto-navigation, and iframe redirectors
- **Advanced Detection**: Detects and blocks major ad networks (DoubleClick, Outbrain, Taboola, Revcontent)
- **Pattern Matching**: Uses regex patterns to identify suspicious URLs and known malicious domains

### Key Capabilities
- ✅ Prevent new tabs opened without user intent
- ✅ Prevent forced popup windows
- ✅ Block scripted window spawning (`window.open()`)
- ✅ Cancel navigation to redirect domains
- ✅ Stop known ad landing URLs
- ✅ Remove hijacking iframes
- ✅ Block meta refresh redirects
- ✅ Intercept History API redirects (pushState/replaceState)
- ✅ Monitor and block fetch-based redirects

## 📦 Installation

### From Chrome Web Store
1. Visit the Chrome Web Store
2. Search for "Popup Blocker"
3. Click "Add to Chrome"

### Manual Installation (Development)
1. Clone this repository:
   ```bash
   git clone https://github.com/yourusername/PopupBlocker.git
   ```
2. Open Chrome and navigate to `chrome://extensions/`
3. Enable "Developer mode" (toggle in top right)
4. Click "Load unpacked"
5. Select the `PopupBlocker` directory

## 🚀 Usage

1. Click the extension icon in your browser toolbar
2. Toggle the "Start" button to activate protection
3. Configure individual blocking options:
   - Prevent new tabs
   - Prevent new windows
   - Block window.open()
   - Block redirect attempts
   - Block ad auto-navigation
   - Block iframe redirectors

### Whitelisting Sites
- Click the extension icon while on a website
- Use the "Allow popups" button to whitelist the current domain
- The extension will not block popups from whitelisted domains

## 🔧 Technical Details

### Architecture
- **Manifest V3**: Built using the latest Chrome extension standard
- **Content Scripts**: Injected at document start to intercept popup attempts
- **Background Service Worker**: Monitors tab/window creation and navigation
- **DeclarativeNetRequest**: Network-level blocking of suspicious URLs
- **Page Bridge**: Injects into page context to override native APIs

### Technologies
- Vanilla JavaScript (ES6+)
- Chrome Extension APIs:
  - `tabs` API for tab management
  - `webNavigation` API for navigation monitoring
  - `declarativeNetRequest` API for network-level blocking
  - `storage` API for local settings persistence

### Privacy
- ✅ All processing happens locally
- ✅ No data collection or tracking
- ✅ No external server connections
- ✅ Settings stored locally in browser storage
- ✅ No analytics or telemetry

## 📁 Project Structure

```
PopupBlocker/
├── manifest.json          # Extension manifest (Manifest V3)
├── background.js          # Service worker for background tasks
├── content.js             # Content script injected into pages
├── pageBridge.js          # Script injected into page context
├── popup.html             # Extension popup UI
├── popup.js               # Popup logic and UI handlers
├── styles.css             # Popup styling
├── rules/
│   └── redirect_rules.json # DeclarativeNetRequest rules
├── icons/                 # Extension icons (16x16, 48x48, 128x128)
├── welcome/               # Welcome page for new users
└── _locales/              # Internationalization files (50+ languages)
```

## 🌍 Internationalization

The extension supports 50+ languages including:
- English, Russian, Spanish, French, German, Chinese, Japanese, Korean, and many more

## 📝 Permissions

The extension requires the following permissions:
- `tabs`: To detect and block unwanted popup windows and tabs
- `storage`: To save extension settings locally
- `webNavigation`: To intercept and block redirect attempts
- `declarativeNetRequest`: To block network requests to known popup and redirect URLs
- `host_permissions` (all URLs): To allow the extension to work on all websites

All permissions are used exclusively for blocking functionality. No data is collected or transmitted.

## 🤝 Contributing

Contributions are welcome! Please feel free to submit a Pull Request. For major changes, please open an issue first to discuss what you would like to change.

## 📄 License

This project is open source and available for use. When using this code, please:

- **Credit the original author**: Include attribution to the original author
- **Maintain attribution**: Keep any existing copyright notices
- **Respect the work**: Use responsibly and ethically

**Author**: shooteralex7@gmail.com

You are free to:
- Use the code for personal or commercial projects
- Modify and adapt the code
- Distribute the code

**With the condition that**:
- You provide attribution to the original author
- You include a link to this repository (if applicable)
- You do not claim the original work as your own

## 📧 Contact

For questions, issues, or support, please contact: shooteralex7@gmail.com

## 🙏 Acknowledgments

- Built with privacy and user experience in mind
- No dependencies on external libraries or services
- Lightweight and efficient implementation

## 📊 Version History

- **1.0.2** - Current version
  - Enhanced redirect detection
  - Improved whitelist functionality
  - Better statistics tracking
  - UI improvements

---

**Note**: This extension is designed to work alongside Chrome's built-in popup blocker, providing additional layers of protection against modern popup and redirect techniques.
