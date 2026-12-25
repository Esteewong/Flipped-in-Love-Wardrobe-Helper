# Privacy Policy — FiL Wardrobe Helper (怦然助手)

**Last updated:** December 25, 2026

FiL Wardrobe Helper (怦然助手) is an unofficial, free, community-made browser extension for `https://outfit.flippedinlove.app/`.

## 1. Data We Collect
**We do not collect, transmit, sell, or share any personal data.**
The extension has **no external backend server**, **no analytics**, **no tracking pixels**, and **no third-party advertising SDKs**.

## 2. How Local Browser Data Is Used
All features operate entirely inside your own browser on `https://outfit.flippedinlove.app/`:
- **Outfit Catalog & Score Calculation**: Reads the static outfit catalog and stage data already loaded by `https://outfit.flippedinlove.app/` in your browser tab to compute 13-slot Top-6 outfit scores locally on your device.
- **Wardrobe Sync (Optional, User-Initiated Only)**: When you are signed in to `https://outfit.flippedinlove.app/`, the extension reads your existing session token (`localStorage.fil_jwt`) solely to fetch your wardrobe list from `https://api.flippedinlove.app/outfit/wardrobe/` and—only when you explicitly click the Add/Remove button while Read-Only Mode is disabled—sync that single item with `https://api.flippedinlove.app/`. Your session token is **never** sent to any domain other than `https://api.flippedinlove.app/`.
- **Local Preferences & 3-Star Stage Progress**: Your UI settings (`fil_helper_settings_v1`) and manually tracked 3-star dating stage progress (`fil_helper_cleared_stages_v1`) are saved exclusively in your browser's `localStorage` and can be exported/imported locally as a JSON file at any time.

## 3. Permissions Justification
- **Host access (`https://outfit.flippedinlove.app/*`)**: Required solely to display scoring overlays, optimal outfit comparisons, 3-star progress management, and optional quick wardrobe buttons on the Flipped in Love Outfit Builder website. The extension does not run on or read any other website.

## 4. Disclaimer
This is an independent, unofficial fan-made utility and is not affiliated with, endorsed by, or officially connected to More2Game Ltd. or the creators of *Flipped in Love* or `outfit.flippedinlove.app`.

## 5. Contact
If you have any questions or privacy concerns, please contact the developer via the support email listed on the Chrome Web Store / Microsoft Edge Add-ons page or the project's GitHub repository.
