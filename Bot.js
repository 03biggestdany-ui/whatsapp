// Optional always-on no-API WhatsApp listener (Baileys)
// Run locally (`npm start`) or host on Render/Railway/Koyeb.
// Commands: /code, /run, /latest, /save, /ping, /help
import makeWASocket, {
  DisconnectReason,
  downloadMediaMessage,
  useMultiFileAuthState,
} from "@whiskeysockets/baileys";
import { Boom } from "@hapi/boom";
import express from "express";
import cors from "cors";
import QRCode from "qrcode";
import pino from "pino";
import fs from "fs";
import path from "path";

const PORT = process.env.PORT || 3000;
const ALLOWED_NUMBER = process.env.ALLOWED_NUMBER || ""; // Digits only, e.g. 233XXXXXXXXX
const GITHUB_OWNER = process.env.GITHUB_OWNER || "";
const GITHUB_REPO = process.env.GITHUB_REPO || "";
const GITHUB_BRANCH = process.env.GITHUB_BRANCH || "main";
const GITHUB_TOKEN = process.env.GITHUB_TOKEN || "";

// Command prefix that separates normal chat messages from bot commands
const PREFIX = process.env.BOT_PREFIX || "/";
const SAVED_DIR = path.resolve("./saved");

let botStatus = "starting";
let qrDataUrl = null;

// Status endpoint polled by index.html on Netlify
const app = express();
app.use(cors());
app.get("/status", (req, res) => {
  res.json({ status: botStatus, qr: qrDataUrl });
});
app.listen(PORT, () => console.log(`Status server listening on port ${PORT}`));

function getMessageText(message) {
  return (
    message?.conversation ||
    message?.extendedTextMessage?.text ||
    message?.imageMessage?.caption ||
    message?.videoMessage?.caption ||
    message?.documentMessage?.caption ||
    message?.documentWithCaptionMessage?.message?.documentMessage?.caption ||
    ""
  ).trim();
}

function isViewOnce(msgObj) {
  if (!msgObj) return false;
  if (
    msgObj.viewOnceMessage ||
    msgObj.viewOnceMessageV2 ||
    msgObj.viewOnceMessageV2Extension
  ) {
    return true;
  }
  const inner =
    msgObj.imageMessage ||
    msgObj.videoMessage ||
    msgObj.audioMessage ||
    msgObj.documentMessage;
  return Boolean(inner?.viewOnce);
}

function unwrapViewOnce(msgObj) {
  if (!msgObj) return null;

  const wrapper =
    msgObj.viewOnceMessage ||
    msgObj.viewOnceMessageV2 ||
    msgObj.viewOnceMessageV2Extension;

  const unwrapped = wrapper?.message || msgObj;

  if (unwrapped.imageMessage?.viewOnce) {
    return { ...unwrapped, imageMessage: { ...unwrapped.imageMessage, viewOnce: false } };
  }
  if (unwrapped.videoMessage?.viewOnce) {
    return { ...unwrapped, videoMessage: { ...unwrapped.videoMessage, viewOnce: false } };
  }
  if (unwrapped.audioMessage?.viewOnce) {
    return { ...unwrapped, audioMessage: { ...unwrapped.audioMessage, viewOnce: false } };
  }
  if (unwrapped.documentMessage?.viewOnce) {
    return { ...unwrapped, documentMessage: { ...unwrapped.documentMessage, viewOnce: false } };
  }

  return unwrapped;
}

function extractRegularMedia(msgObj) {
  const cleanMsg = unwrapViewOnce(msgObj);
  if (!cleanMsg) return null;

  if (cleanMsg.imageMessage) {
    return { type: "image", ext: ".jpg", name: null, target: cleanMsg };
  }
  if (cleanMsg.videoMessage) {
    return { type: "video", ext: ".mp4", name: null, target: cleanMsg };
  }
  if (cleanMsg.ptvMessage) {
    return { type: "videonote", ext: ".mp4", name: null, target: cleanMsg };
  }
  if (cleanMsg.audioMessage) {
    return { type: "audio", ext: ".ogg", name: null, target: cleanMsg };
  }
  if (cleanMsg.stickerMessage) {
    return { type: "sticker", ext: ".webp", name: null, target: cleanMsg };
  }
  if (cleanMsg.documentMessage) {
    return {
      type: "document",
      ext: "",
      name: cleanMsg.documentMessage.fileName || "document",
      target: cleanMsg,
    };
  }
  const docCap = cleanMsg.documentWithCaptionMessage?.message;
  if (docCap?.documentMessage) {
    return {
      type: "document",
      ext: "",
      name: docCap.documentMessage.fileName || "document",
      target: docCap,
    };
  }
  return null;
}

async function saveRegularMedia(m, sock, jid) {
  // Check if /save was sent as a caption on a file, OR as a reply to one
  const quoted = m.message?.extendedTextMessage?.contextInfo?.quotedMessage;
  const targetMsg = quoted || m.message;

  const info = extractRegularMedia(targetMsg);
  if (!info) {
    await sock.sendMessage(jid, {
      text: `[bot] Reply to a photo, video, video note, audio, sticker, or document with ${PREFIX}save (or put ${PREFIX}save in its caption).`,
    });
    return;
  }

  try {
    fs.mkdirSync(SAVED_DIR, { recursive: true });
    const fakeMsg = { key: m.key, message: info.target };
    const buffer = await downloadMediaMessage(
      fakeMsg,
      "buffer",
      {},
      { logger: pino({ level: "silent" }), reuploadRequest: sock.updateMediaMessage }
    );

    const safeBase = info.name
      ? path.basename(info.name).replace(/[^a-zA-Z0-9._-]/g, "_")
      : `${info.type}${info.ext}`;
    const filename = `${Date.now()}_${safeBase}`;
    const fullPath = path.join(SAVED_DIR, filename);
    fs.writeFileSync(fullPath, buffer);

    await sock.sendMessage(jid, { text: `[bot] Saved file: saved/${filename}` });
  } catch (err) {
    await sock.sendMessage(jid, {
      text: `[bot] Could not save file: ${err.message}`,
    });
  }
}

async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState("./auth_info");

  const sock = makeWASocket({
    auth: state,
    logger: pino({ level: "silent" }),
  });

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", async ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      botStatus = "qr_ready";
      qrDataUrl = await QRCode.toDataURL(qr);
      console.log("QR ready! Open your Netlify dashboard or /status to scan.");
    }
    if (connection === "open") {
      botStatus = "connected";
      qrDataUrl = null;
      console.log("WhatsApp connected!");
    }
    if (connection === "close") {
      const code = new Boom(lastDisconnect?.error)?.output?.statusCode;
      const shouldReconnect = code !== DisconnectReason.loggedOut;
      botStatus = shouldReconnect ? "reconnecting" : "logged_out";
      console.log("Connection closed. Reconnect:", shouldReconnect);
      if (shouldReconnect) startBot();
    }
  });

  sock.ev.on("messages.upsert", async ({ type, messages }) => {
    if (type !== "notify") return;

    for (const m of messages) {
      const jid = m.key.remoteJid;
      if (!jid || jid === "status@broadcast") continue;

      const text = getMessageText(m.message);

      // Ignore empty text or normal messages that do NOT start with PREFIX (e.g. "/")
      if (!text || !text.startsWith(PREFIX)) continue;

      // Avoid replying to the bot's own output messages
      if (text.startsWith("[bot]")) continue;

      // Who sent the command?
      // - If YOU typed it inside Kofi's chat or a group, m.key.fromMe is true (always allowed).
      // - Otherwise, check participant (for groups) or remoteJid (for DMs) against ALLOWED_NUMBER.
      const senderJid = m.key.participant || jid;
      const senderNumber = senderJid.split("@")[0].split(":")[0];
      if (!m.key.fromMe && ALLOWED_NUMBER && senderNumber !== ALLOWED_NUMBER) {
        continue;
      }

      const body = text.slice(PREFIX.length).trim();

      if (body === "ping") {
        await sock.sendMessage(jid, { text: "[bot] Pong! Bot is online." });
      } else if (body === "help") {
        await sock.sendMessage(jid, {
          text: [
            "[bot] Commands:",
            `${PREFIX}ping - Check bot status`,
            `${PREFIX}latest - Read latest GitHub Actions output`,
            `${PREFIX}save - Save a replied-to file to ./saved/`,
            `${PREFIX}code <script> - Execute any script on GitHub Actions (also works with ${PREFIX}run)`,
            `Example:\n${PREFIX}code echo "Hello Kofi"`,
          ].join("\n"),
        });
      } else if (body === "save") {
        await saveRegularMedia(m, sock, jid);
      } else if (body === "latest") {
        const latest = await fetchLatestOutput();
        await sock.sendMessage(jid, { text: `[bot] ${latest}` });
      } else if (
        body === "code" || body.startsWith("code ") || body.startsWith("code\n") ||
        body === "run" || body.startsWith("run ") || body.startsWith("run\n")
      ) {
        const cmdLen = body.startsWith("code") ? 4 : 3;
        const script = body.slice(cmdLen).trim();
        if (!script) {
          await sock.sendMessage(jid, {
            text: `[bot] Usage:\n${PREFIX}code echo "Hello"`,
          });
          continue;
        }
        const reply = await triggerGitHubWorkflow(script);
        await sock.sendMessage(jid, { text: `[bot] ${reply}` });
      }
    }
  });
}

async function triggerGitHubWorkflow(script) {
  if (!GITHUB_OWNER || !GITHUB_REPO || !GITHUB_TOKEN) {
    return "GitHub env vars (GITHUB_OWNER, GITHUB_REPO, GITHUB_TOKEN) are not set.";
  }

  const url = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/actions/workflows/run-code.yml/dispatches`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "User-Agent": "whatsapp-github-bot",
    },
    body: JSON.stringify({
      ref: GITHUB_BRANCH,
      inputs: { language: "shell", code: script },
    }),
  });

  if (res.status === 204) {
    return `Dispatched script on GitHub Actions. Send ${PREFIX}latest in ~20s to view output.`;
  }
  return `Failed to trigger GitHub Actions (${res.status}).`;
}

async function fetchLatestOutput() {
  if (!GITHUB_OWNER || !GITHUB_REPO || !GITHUB_TOKEN) {
    return "GitHub env vars are not set.";
  }
  const url = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/output/latest.json?ref=${GITHUB_BRANCH}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "whatsapp-github-bot",
    },
  });
  if (!res.ok) return `Could not fetch latest output (${res.status}).`;
  const meta = await res.json();
  const data = JSON.parse(Buffer.from(meta.content, "base64").toString("utf8"));
  return `[${data.language}] (${data.updatedAt})\n${data.output}`;
}

startBot();