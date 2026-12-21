# WhatsApp Bot + GitHub Actions + Netlify

All files are named exactly as they should appear in your GitHub repository (`whatsapp-github-bot/`).

## Folder Structure
```text
whatsapp-github-bot/
├── .github/
│   └── workflows/
│       └── run-code.yml        # Runs any bash/Python/Node script on Ubuntu with common libraries
├── netlify/
│   └── functions/
│       └── trigger.js          # Hides GITHUB_TOKEN and triggers the workflow
├── output/
│   └── latest.json             # Stores the latest execution output
├── .gitignore                  # Ignores node_modules/, auth_info/, saved/, and .env
├── bot.js                      # Optional no-API WhatsApp listener (Baileys)
├── index.html                  # Netlify dashboard & local preview UI
├── netlify.toml                # Netlify build/functions config
├── package.json                # Dependencies for bot.js
└── README.md                   # This guide
```

## 1. Test the View Locally
Open **`index.html`** directly in your browser. It runs in **Local Preview Mode** so you can test the interface and run JavaScript snippets immediately.

## 2. Push to GitHub & Deploy to Netlify
1. Upload all 9 files into the exact paths shown above inside your GitHub repo (`whatsapp-github-bot`).
2. In GitHub **Settings → Actions → General → Workflow permissions**, enable **Read and write permissions**.
3. In **Netlify**, import the GitHub repo and add these **Environment variables**:
   - `GITHUB_OWNER` — your GitHub username
   - `GITHUB_REPO` — `whatsapp-github-bot`
   - `GITHUB_BRANCH` — `main`
   - `GITHUB_TOKEN` — fine-grained token with **Actions (Read & write)** and **Contents (Read)**

## 3. Optional: No-API WhatsApp Listener (`bot.js`)
Run `npm install && npm start` locally or on **Render**, **Railway**, or **Koyeb** with:
- `ALLOWED_NUMBER` — your phone number (country code + digits, no `+`)
- `BOT_PREFIX` — optional (default `/`)
- `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_BRANCH`, `GITHUB_TOKEN`

Paste your running server URL into the **WhatsApp QR Link** tab on Netlify and scan the QR code in WhatsApp → **Settings → Linked Devices**.

### Bot Commands
- `/ping` — Check bot status
- `/help` — Show command list
- `/code <script>` (or `/run <script>`) — Execute any command/script on GitHub Actions
- `/latest` — Read the latest output from `output/latest.json`
- `/save` — Reply to (or caption) any regular photo, video, video note, audio, sticker, or document to save it into `./saved/` (View Once media is skipped)

*(Never commit `auth_info/` or `saved/` to GitHub.)*
