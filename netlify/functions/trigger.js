// Netlify Function: keeps GITHUB_TOKEN secret and dispatches any script to GitHub Actions
const WORKFLOW_FILE = "run-code.yml";

export async function handler(event) {
  const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  };

  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers, body: "" };
  }

  const owner = process.env.GITHUB_OWNER;
  const repo = process.env.GITHUB_REPO;
  const branch = process.env.GITHUB_BRANCH || "main";
  const token = process.env.GITHUB_TOKEN;

  // GET: fetch latest output/latest.json from GitHub
  if (event.httpMethod === "GET") {
    if (!owner || !repo || !token) {
      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({
          mode: "unconfigured",
          message: "Set GITHUB_OWNER, GITHUB_REPO, and GITHUB_TOKEN in Netlify.",
        }),
      };
    }

    try {
      const url = `https://api.github.com/repos/${owner}/${repo}/contents/output/latest.json?ref=${branch}`;
      const res = await fetch(url, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "whatsapp-github-bot",
        },
      });
      if (!res.ok) {
        return {
          statusCode: res.status,
          headers,
          body: JSON.stringify({ error: `GitHub API returned ${res.status}` }),
        };
      }
      const meta = await res.json();
      const decoded = Buffer.from(meta.content, "base64").toString("utf8");
      return { statusCode: 200, headers, body: decoded };
    } catch (err) {
      return {
        statusCode: 500,
        headers,
        body: JSON.stringify({ error: String(err.message || err) }),
      };
    }
  }

  // POST: dispatch any script directly to GitHub Actions
  if (event.httpMethod === "POST") {
    if (!owner || !repo || !token) {
      return {
        statusCode: 500,
        headers,
        body: JSON.stringify({
          error: "Missing GITHUB_OWNER, GITHUB_REPO, or GITHUB_TOKEN env vars.",
        }),
      };
    }

    try {
      const body = JSON.parse(event.body || "{}");
      const language = String(body.language || "shell").trim().toLowerCase();
      const code = String(body.code || "").trim();

      if (!code) {
        return {
          statusCode: 400,
          headers,
          body: JSON.stringify({ error: "Script cannot be empty." }),
        };
      }

      const dispatchUrl = `https://api.github.com/repos/${owner}/${repo}/actions/workflows/${WORKFLOW_FILE}/dispatches`;
      const res = await fetch(dispatchUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
          "User-Agent": "whatsapp-github-bot",
        },
        body: JSON.stringify({
          ref: branch,
          inputs: { language, code },
        }),
      });

      if (res.status === 204) {
        return {
          statusCode: 200,
          headers,
          body: JSON.stringify({
            ok: true,
            message: "Script dispatched to GitHub Actions. Wait ~20s and refresh Latest Output.",
          }),
        };
      }

      const errText = await res.text();
      return {
        statusCode: res.status,
        headers,
        body: JSON.stringify({ error: errText || `GitHub returned ${res.status}` }),
      };
    } catch (err) {
      return {
        statusCode: 500,
        headers,
        body: JSON.stringify({ error: String(err.message || err) }),
      };
    }
  }

  return { statusCode: 405, headers, body: JSON.stringify({ error: "Method not allowed" }) };
}