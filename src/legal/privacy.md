# Privacy Policy

**Last Updated:** December 27, 2026  
**Project:** Pathfinder 2e Web Character Sheet (`PF2-WebSheet`)  
**Operator:** LasToPe  
**Contact:** [GitHub Issues](https://github.com/LasToPe/PF2-WebSheet/issues)

This Privacy Policy explains how information is handled when you visit and use the **Pathfinder 2e Web Character Sheet** website (`PF2-WebSheet`).

---

## 1. Summary: What We Collect

**We do not collect, store, or process your personal data or character sheets on our own servers.**

- **No user accounts** or login systems.
- **No cookies** (no tracking, advertising, or preference cookies).
- **No analytics or error-tracking services** (no Google Analytics, Sentry, or similar telemetry).
- **No server-side storage** controlled by LasToPe.

---

## 2. Local Browser Storage (`localStorage`)

To make the character sheet work across page reloads, PF2-WebSheet saves your characters and sheet state directly inside your browser’s **`localStorage`**.

- **Where it lives:** Strictly on your own device. This data is never transmitted to LasToPe.
- **JSON Import & Export:** You can export your character data as a JSON file to your device or import existing JSON files (including Pathbuilder 2e JSON exports). File parsing occurs locally in your browser.
- **How to delete it:** You can delete characters inside the application or clear your browser’s site data / `localStorage` at any time through your browser settings.

---

## 3. Third-Party Services & Network Requests

Even though PF2-WebSheet does not collect data itself, using a website on the internet involves standard network connections to third-party infrastructure:

### 3.1 Website Hosting (GitHub Pages)
This website is hosted on **GitHub Pages** (operated by GitHub, Inc. / GitHub B.V.). When you load the website, your browser connects to GitHub’s servers, and GitHub may collect and log technical connection data—such as your **IP address**, browser user-agent, timestamp, and requested URL—in order to deliver the site, maintain security, and comply with legal obligations.  
- For details, please refer to the [GitHub Privacy Statement](https://docs.github.com/en/site-privacy/privacy-policies/github-general-privacy-statement).

### 3.2 External Game Data Lookups (Archives of Nethys)
When you use features that enrich imported character data (such as Pathbuilder 2e JSON import) by looking up rules or items from **Archives of Nethys**, your browser may send direct requests to Archives of Nethys servers.
- When this happens, Archives of Nethys and its hosting/CDN providers will receive standard HTTP request information (including your **IP address** and request headers) in accordance with their own privacy practices and server logs.
- Local fallback data is used where external lookups are unavailable or not triggered.

### 3.3 Contacting Us via GitHub Issues
If you choose to report a bug or contact LasToPe through [GitHub Issues](https://github.com/LasToPe/PF2-WebSheet/issues), any information you submit is processed by GitHub under your GitHub account and becomes **publicly visible** in the repository’s issue tracker. Please do not include sensitive personal information in GitHub Issues.

---

## 4. Legal Basis & GDPR Notice (EU/EEA Visitors)

Because LasToPe does not operate a backend server or collect personal data from visitors, we do not act as a data controller over server logs or character sheet data stored solely on your device. To the extent any processing occurs in connection with delivering the static site or handling voluntary GitHub issue inquiries:
- **Legitimate interests** (Art. 6(1)(f) GDPR): Providing a secure, functioning static web application via GitHub Pages and responding to voluntary bug reports or legal inquiries.
- **Consent / User Action** (Art. 6(1)(a) / 6(1)(b) GDPR): Initiating an optional import/lookup or voluntarily submitting a GitHub Issue.

### Your Rights Under GDPR
If you reside in the EU/EEA, you generally have rights of access, rectification, erasure, restriction, objection, and data portability under the GDPR, as well as the right to lodge a complaint with your local data protection supervisory authority.

- For data stored locally in `localStorage`, you have direct control and can view, export (port), modify, or erase it yourself at any time in your browser.
- For logs processed by GitHub Pages or Archives of Nethys, please consult their respective privacy policies to exercise rights directly with those providers.
- For any questions directed to LasToPe, please open an issue at [https://github.com/LasToPe/PF2-WebSheet/issues](https://github.com/LasToPe/PF2-WebSheet/issues).

---

## 5. Changes to This Privacy Policy

We may update this Privacy Policy if the application’s architecture changes (for example, if new external services or optional storage features are added). Any updates will be posted on this page with an updated "Last Updated" date.