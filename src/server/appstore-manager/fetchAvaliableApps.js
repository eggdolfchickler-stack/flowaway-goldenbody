const fsp = require("fs").promises;
const fs = require("fs");
const path = require("path");

const dirPath = path.resolve(__dirname, "../../app-store");

// Central helper to prevent path traversal.
function safePath(basePath, ...segments) {
  const base = path.resolve(basePath);
  const target = path.resolve(base, ...segments);

  if (target === base || !target.startsWith(base + path.sep)) {
    throw new Error("Invalid path");
  }

  return target;
}

if (!fs.existsSync(dirPath)) {
  fs.mkdirSync(dirPath, { recursive: true });
}

async function handleFetchApps(req, res) {
  const origin = req.headers.origin;
  res.setHeader('Access-Control-Allow-Origin', origin === 'null' ? 'null' : '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-App-Name, X-Get-Apps, X-Get-Entry, X-Get-Icon, X-Get-Package');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  let entryData = {};
  const urlPath = req.url || "/";
  const appName = req.headers["x-app-name"];
  const getApps = req.getApps || req.headers["x-get-apps"] === "true" || urlPath === "/" || urlPath === "/getApps";
  const getEntry = req.getEntry || req.headers["x-get-entry"] === "true" || urlPath === "/entry";
  const getIcon = req.getIcon || req.headers["x-get-icon"] === "true" || urlPath === "/icon";
  const getPackage = req.getAppInstallationPackage || req.headers["x-get-package"] === "true" || urlPath === "/package";

  if (getApps) {
    const items = await fsp.readdir(dirPath, { withFileTypes: true });
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify(items.filter((item) => item.isDirectory()).map((item) => item.name)));
  }

  if (getEntry || getIcon) {
    const entryPath = safePath(dirPath, appName, "entry.json");
    entryData = await fsp.readFile(entryPath, "utf-8");
  }

  if (getIcon) {
    const entry = JSON.parse(entryData);
    const iconPath = safePath(dirPath, appName, entry.iconFile);
    const iconData = await fsp.readFile(iconPath);
    res.writeHead(200, { "Content-Type": "image/png" });
    return res.end(iconData);
  }

  if (getEntry) {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(entryData);
  }

  if (getPackage) {
    const packagePath = safePath(dirPath, appName, "package.zip");
    res.writeHead(200, { "Content-Type": "application/zip" });
    return fs.createReadStream(packagePath).pipe(res);
  }
  res.writeHead(400);
  return res.end("Invalid request");
}

module.exports = { handleFetchApps };