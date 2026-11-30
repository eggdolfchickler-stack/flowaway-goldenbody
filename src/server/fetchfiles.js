const fs = require("fs");
const path = require("path");
const fsp = require("fs/promises");
const { withUserLock, writeFileWithQuota, createDirectoryWithQuota, deletePathWithQuota, copyPathWithQuota } = require("./quotaFs");
const crypto = require("crypto");
const { populateCache } = require('./storageQuota');

function getUserShard(username) {
  return crypto
    .createHash("sha256")
    .update(String(username))
    .digest("hex")
    .slice(0, 3);
}

const MAX_BODY = 50 * 1024 * 1024;
const MIN_ENTRY_SIZE_BYTES = 4 * 1024;
const FS_ERROR_CODES = {
  INVALID_REQUEST: "FS_INVALID_REQUEST",
  UNAUTHORIZED: "FS_UNAUTHORIZED",
  PERMISSION_DENIED: "FS_PERMISSION_DENIED",
  NOT_FOUND: "FS_NOT_FOUND",
  ALREADY_EXISTS: "FS_ALREADY_EXISTS",
  INVALID_PATH: "FS_INVALID_PATH",
  INVALID_OPERATION: "FS_INVALID_OPERATION",
  QUOTA_EXCEEDED: "FS_QUOTA_EXCEEDED",
  TOO_MANY_REQUESTS: "FS_TOO_MANY_REQUESTS",
  MOVE_FAILED: "FS_MOVE_FAILED",
  UNKNOWN: "FS_UNKNOWN_ERROR",
  REQUEST_TOO_LARGE: "FS_REQUEST_TOO_LARGE",
};

function getFsErrorCode(err) {
  switch (err?.code) {
    case "EACCES": return FS_ERROR_CODES.PERMISSION_DENIED;
    case "ENOENT": return FS_ERROR_CODES.NOT_FOUND;
    case "EEXIST": return FS_ERROR_CODES.ALREADY_EXISTS;
    case "ENOTDIR": return FS_ERROR_CODES.INVALID_PATH;
    case "EINVAL": return FS_ERROR_CODES.INVALID_OPERATION;
    case "QUOTA_EXCEEDED": return FS_ERROR_CODES.QUOTA_EXCEEDED;
    case "TOO_MANY_PENDING": return FS_ERROR_CODES.TOO_MANY_REQUESTS;
    case "INVALID_USERNAME": return FS_ERROR_CODES.INVALID_REQUEST;
    default: return FS_ERROR_CODES.UNKNOWN;
  }
}

function jsonError(error, errorCode, extra = {}) {
  return { error, errorCode, ...extra };
}

function getEntryDiskSizeBytes(size) {
  const numeric = Number(size);
  if (!Number.isFinite(numeric) || numeric < 0) {
    return MIN_ENTRY_SIZE_BYTES;
  }
  return numeric + MIN_ENTRY_SIZE_BYTES;
}

async function exists(fullPath) {
  try {
    await fsp.access(fullPath);
    return true;
  } catch {
    return false;
  }
}
async function move(src, dest) {
  await fsp.rename(src, dest);
}
function sendSafeError(res, err, fallbackStatus = 500) {
  if (res.headersSent) return;

  let status = fallbackStatus;
  let message = "Operation Failed";

  if (err?.code === "EACCES") {
    status = 403;
    message = "Permission denied";
  } else if (err?.code === "ENOENT") {
    status = 404;
    message = "File or folder not found";
  } else if (err?.code === "EEXIST") {
    status = 409;
    message = "File or folder already exists";
  } else if (err?.code === "ENOTDIR") {
    status = 400;
    message = "Invalid path";
  } else if (err?.code === "EINVAL") {
    status = 400;
    message = "Invalid operation";
  } else if (err?.code === "QUOTA_EXCEEDED") {
    status = 413;
    message = "Storage Exceeded";
  } else if (err?.code === "TOO_MANY_PENDING") {
    status = 429;
    message = "Too many pending operations";
  }

  console.error("Filesystem operation failed:", err);

  res.writeHead(status, {
    "Content-Type": "application/json",
  });

  res.end(JSON.stringify({
    error: message,
    errorCode: getFsErrorCode(err),
  }));
}

function validatePath(value) {
  const raw = String(value ?? "");

  if (raw.includes("\\")) {
    const err = new Error("Backslashes are not allowed in paths. Use '/' instead.");
    err.code = "EINVAL";
    throw err;
  }

  return raw;
}

const limit = createLimiter(64, 5000);
function safeResolve(root, userPath = "") {
  const resolvedRoot = path.resolve(root);
  const raw = validatePath(userPath);
  const relative = raw.replace(/^\/+/, "");
  const resolved = relative ? path.resolve(resolvedRoot, relative) : resolvedRoot;

  if (resolved !== resolvedRoot && !resolved.startsWith(resolvedRoot + path.sep)) {
    const err = new Error("Invalid path");
    err.code = "ENOTDIR";
    throw err;
  }

  return resolved;
}
function createLimiter(maxConcurrent = 64, maxQueue = 2000) {
  let active = 0;
  const queue = [];

  return async (fn) => {
    if (active >= maxConcurrent) {
      if (queue.length >= maxQueue) {
        const err = new Error("Too many pending operations");
        err.code = "TOO_MANY_PENDING";
        throw err;
      }
      await new Promise((resolve) => queue.push(resolve));
    }
    active++;
    try {
      return await fn();
    } finally {
      active--;
      queue.shift()?.();
    }
  };
}
async function buildUserFileTree(rootPath) {
  const root = ["/", []];

  const queue = [{
    path: rootPath,
    children: root[1],
  }];

  let index = 0;

  const MAX_CONCURRENT_DIRS = 4;
  const MAX_ENTRIES_PER_BATCH = 32;

  async function processDirectory({ path: dir, children }) {
    let entries;

    try {
      entries = await limit(() =>
        fsp.readdir(dir, { withFileTypes: true })
      );
    } catch (err) {
      console.error("Failed to read directory:", dir, err);
      return [];
    }

    const directories = [];

    // Process entries in bounded batches.
    for (let i = 0; i < entries.length; i += MAX_ENTRIES_PER_BATCH) {
      const batch = entries.slice(i, i + MAX_ENTRIES_PER_BATCH);

      const results = await Promise.all(
        batch.map(async (entry) => {
          const fullPath = path.join(dir, entry.name);

          let stat;

          try {
            stat = await limit(() => fsp.stat(fullPath));
          } catch (err) {
            console.error("Failed to stat entry:", fullPath, err);
            return null;
          }

          if (entry.isDirectory()) {
            const dirChildren = [];

            return {
              node: [
                entry.name,
                dirChildren,
                { mtime: stat.mtimeMs },
              ],
              directory: {
                path: fullPath,
                children: dirChildren,
              },
            };
          }

          return {
            node: [
              entry.name,
              null,
              {
                size: stat.size,
                sizeOnDisk: getEntryDiskSizeBytes(stat.size),
                mtime: stat.mtimeMs,
              },
            ],
            directory: null,
          };
        })
      );

      for (const result of results) {
        if (!result) continue;

        children.push(result.node);

        if (result.directory) {
          directories.push(result.directory);
        }
      }
    }

    return directories;
  }

  while (index < queue.length) {
    const batch = queue.slice(
      index,
      index + MAX_CONCURRENT_DIRS
    );

    index += batch.length;

    const results = await Promise.all(
      batch.map(processDirectory)
    );

    for (const directories of results) {
      queue.push(...directories);
    }
  }

  return root;
}

async function getDirRealSizeBytes(root) {
  const queue = [root];
  const totals = {
    real: 0,
    disk: 0,
  };

  const MAX_CONCURRENT_DIRS = 4;
  const MAX_ENTRIES_PER_BATCH = 32;

  let index = 0;

  async function processDirectory(dir) {
    // Every directory consumes the minimum entry size.
    totals.disk += MIN_ENTRY_SIZE_BYTES;

    let entries;

    try {
      entries = await limit(() =>
        fsp.readdir(dir, { withFileTypes: true })
      );
    } catch (err) {
      console.error("Failed to read directory:", dir, err);
      return [];
    }

    const directories = [];

    for (let i = 0; i < entries.length; i += MAX_ENTRIES_PER_BATCH) {
      const batch = entries.slice(i, i + MAX_ENTRIES_PER_BATCH);

      const results = await Promise.all(
        batch.map(async (entry) => {
          const fullPath = path.join(dir, entry.name);

          if (entry.isDirectory()) {
            return {
              isDirectory: true,
              directoryPath: fullPath,
            };
          }

          if (!entry.isFile()) {
            return null;
          }

          try {
            const stat = await limit(() =>
              fsp.stat(fullPath)
            );

            totals.real += stat.size;
            totals.disk += getEntryDiskSizeBytes(stat.size);

            return null;
          } catch (err) {
            console.error("Failed to stat entry:", fullPath, err);
            return null;
          }
        })
      );

      for (const result of results) {
        if (result?.isDirectory) {
          directories.push(result.directoryPath);
        }
      }
    }

    return directories;
  }

  while (index < queue.length) {
    const batch = queue.slice(
      index,
      index + MAX_CONCURRENT_DIRS
    );

    index += batch.length;

    const discovered = await Promise.all(
      batch.map(processDirectory)
    );

    for (const directories of discovered) {
      queue.push(...directories);
    }
  }

  return totals;
}

async function authenticateUser(username, authHeader) {
  if (!username) return false;

  try {
    const userDir = getUserDirectory(username);
    const userFile = safeResolve(userDir, `${username}.txt`);
    const txt = await fsp.readFile(userFile, "utf8");
    const obj = JSON.parse(txt);

    if (!obj) return false;

    if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
      const token = authHeader.slice(7);
      const now = Date.now();
      const expires = Number(obj.authTokenExpires);

      return typeof obj.authToken === "string" &&
        obj.authToken === token &&
        Number.isFinite(expires) && expires > now;
    }

    return false;
  } catch {
    return false;
  }
}

let directoryPath = path.resolve(__dirname, "./zmcdfiles");
function getUserDirectory(username) {
  const safeUsername = String(username || "");

  if (!/^[A-Za-z0-9_-]{1,64}$/.test(safeUsername)) {
    const err = new Error("Invalid username");
    err.code = "INVALID_USERNAME";
    throw err;
  }

  const shard = getUserShard(safeUsername);

  return path.join(directoryPath, shard, safeUsername);
}
if (!fs.existsSync(directoryPath)) fs.mkdirSync(directoryPath, { recursive: true });

function removeUnwantedStuffInPath(value) {
  let raw = validatePath(value)
    ;

  if (!raw) return "/";

  const normalized = path.posix.normalize(raw.startsWith("/") ? raw : `/${raw}`);

  return normalized === "." ? "/" : normalized;
}

function stripLeadingSlash(value) {
  const text = validatePath(value);
  return text.replace(/^\/+/, "");
}

function isRootContainerPath(value) {
  if (value === undefined || value === null) return false;
  const text = validatePath(value);
  if (!text || text === "/") return true;
  const normalized = stripLeadingSlash(text);
  return normalized === "";
}

function getPermissionForRelativePath(relPath, permissionEntries) {
  const normalizedTarget = removeUnwantedStuffInPath(relPath);

  let matched = null;

  for (const row of permissionEntries || []) {
    const base = removeUnwantedStuffInPath(row && row.path);

    const isMatch = normalizedTarget === base || (base === "/" ? normalizedTarget.startsWith("/") : normalizedTarget.startsWith(`${base}/`));
    if (!isMatch) continue;

    if (!matched || base.length > matched.path.length) {
      matched = {
        path: base,
        perm: {
          read: row.perm?.read !== false,
          write: row.perm?.write !== false,
        },
      };
    }
  }

  // No matching permission
  if (!matched) {
    return {
      read: true,
      write: true,
    };
  }

  return matched.perm;
}

// ─────────────────────────────
// Helpers
// ─────────────────────────────

async function handleRawFileUpload(req, res) {
  function base64ToUtf8(base64Str) {
    return Buffer.from(base64Str, "base64").toString("utf8");
  }
  const headers = req.headers || {};
  const username = String(headers["x-username"] || "");
  const authHeader = headers.authorization || headers.Authorization || "";
  const relPath = base64ToUtf8(String(headers["x-file-path"] || ""));

  if (!username || !relPath) {
    res.writeHead(400);
    return res.end(JSON.stringify(jsonError("Missing username or file path", FS_ERROR_CODES.INVALID_REQUEST)));
  }

  if (!(await authenticateUser(username, authHeader))) {
    res.writeHead(401);
    return res.end(JSON.stringify(jsonError("unauthorized", FS_ERROR_CODES.UNAUTHORIZED)));
  }

  const normalizedPath = removeUnwantedStuffInPath(relPath);

  const userDir = getUserDirectory(username);
  const userRoot = safeResolve(userDir, "root");

  const authFilePath = safeResolve(userDir, `${username}.txt`);
  let userPathPermissions = [];
  let authObj = null;
  try { authObj = JSON.parse(await fsp.readFile(authFilePath, 'utf8')); userPathPermissions = authObj.pathPermissions; } catch (e) { }

  const parentRel = path.posix.dirname(normalizedPath);

  const parentPermission = getPermissionForRelativePath(parentRel, userPathPermissions);
  const filePermission = getPermissionForRelativePath(normalizedPath, userPathPermissions);

  if (!parentPermission.write || !filePermission.write) {
    res.writeHead(403);
    return res.end(JSON.stringify({
      error: "write permission denied",
      errorCode: FS_ERROR_CODES.PERMISSION_DENIED,
      path: normalizedPath,
    }));
  }

  const replace = String(headers["x-file-replace"] || "true") !== "false";
  const filePath = safeResolve(userRoot, normalizedPath);
  
  if (req.aborted || res.destroyed) {
    return;
  }
  const rawBody = req;
  await withUserLock(username, () => createDirectoryWithQuota(username, userRoot, path.dirname(filePath)));
  await writeFileWithQuota(username, userRoot, filePath, rawBody, replace);
  res.writeHead(200, { "Content-Type": "application/json" });
  return res.end(JSON.stringify({ success: true }));
}

// ─────────────────────────────
// Server
// ─────────────────────────────

async function handleFetchfiles(req, res) {
  const jsonResponse = (payload, status = 200) => {
    res.setHeader("Content-Type", "application/json");
    if (status !== 200) res.writeHead(status);
    return res.end(JSON.stringify(payload));
  };

  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Username, X-File-Path, X-File-Replace, X-File-Action");
  res.setHeader("Access-Control-Expose-Headers", "X-File-Size,X-Chunk-Index,X-Is-Last-Chunk,X-Total-Chunks");

  // Support simple streaming download endpoint for large files.
  if (req.method === "POST" && req.headers["content-type"] && req.headers["content-type"].startsWith("application/octet-stream") && req.headers["x-file-action"] === "write") {
    try {
      return await handleRawFileUpload(req, res);
    } catch (err) {
      sendSafeError(res, err);
    }
  }

  if (req.method !== "POST") {
    res.writeHead(405, { "Content-Type": "application/json" });
    return res.end(JSON.stringify(jsonError("Method not allowed", FS_ERROR_CODES.INVALID_REQUEST)));
  }

  let chunks = [];
  let total = 0;
  let requestTooLarge = false;
  req.on("data", (chunk) => { 
    total += chunk.length;
    if (total > 1e6) {
      requestTooLarge = true;
      chunks = [];
      return;
    }
    if (!requestTooLarge) chunks.push(chunk);
  });
  req.on("end", async () => {
    if (requestTooLarge) {
      res.writeHead(413, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(jsonError("Request body too large", FS_ERROR_CODES.REQUEST_TOO_LARGE)));
    }
    const body = Buffer.concat(chunks).toString("utf8");
    let data;

    try {
      data = JSON.parse(body);
    } catch {
      res.writeHead(400);
      return res.end(JSON.stringify(jsonError("Invalid JSON", FS_ERROR_CODES.INVALID_REQUEST)));
    }

    if (!data || typeof data !== "object") {
      res.writeHead(400);
      return res.end(JSON.stringify(jsonError("Invalid request body", FS_ERROR_CODES.INVALID_REQUEST)));
    }

    const username = typeof data.username === "string" ? data.username : "";
    if (!username) {
      res.writeHead(400);
      return res.end(JSON.stringify(jsonError("Missing username", FS_ERROR_CODES.INVALID_REQUEST)));
    }

    // Authenticate all POST actions using the bearer session token.
    const authHeader = (req.headers && (req.headers.authorization || req.headers.Authorization)) || "";
    if (!(await authenticateUser(username, authHeader))) {
      res.writeHead(401);
      return res.end(JSON.stringify(jsonError("unauthorized", FS_ERROR_CODES.UNAUTHORIZED)));
    }

    const userDir = getUserDirectory(username);
    const authFilePath = safeResolve(userDir, `${username}.txt`);

    let userPathPermissions = [];
    let authObj = null;
    try {
      const authContent = await fsp.readFile(authFilePath, "utf8");
      authObj = JSON.parse(authContent);
      userPathPermissions = authObj && authObj.pathPermissions;
    } catch (e) {
      userPathPermissions = [];
      authObj = null;
    }

    const userRoot = path.join(userDir, "root");
    await fsp.mkdir(userRoot, { recursive: true });

    try {
      try {
        const userDir = getUserDirectory(username);
        const userRoot = safeResolve(userDir, 'root');
        // populate the user's usage cache
        await populateCache(username, userRoot);
      } catch {}
      if (data.initFE) {
        const tree = await buildUserFileTree(userRoot);
        return res.end(JSON.stringify({ tree }));
      }

      if (data.requestFile) {
        const normalizedRequestPath = removeUnwantedStuffInPath(data.requestFileName);

        const permission = getPermissionForRelativePath(normalizedRequestPath, userPathPermissions);

        if (!permission.read) return jsonResponse(jsonError("read permission denied", FS_ERROR_CODES.PERMISSION_DENIED, { path: normalizedRequestPath }), 403);

        const fullPath = safeResolve(userRoot, normalizedRequestPath);

        let stat;
        try {
          stat = await fsp.stat(fullPath);
        } catch (e) {
          if (e?.code === "ENOENT") return jsonResponse(jsonError("File or folder not found", FS_ERROR_CODES.NOT_FOUND, { missing: true, kind: "missing", requestFileName: data.requestFileName }), 404);
          throw e;
        }

        if (stat.isDirectory()) {
          const dirents = await fsp.readdir(fullPath, { withFileTypes: true });

          const files = dirents.map((d) => ({
            name: d.name,
            type: d.isDirectory() ? "folder" : "file",
            relativePath: d.name,
          }));

          return jsonResponse({ kind: "folder", files });
        }

        if (!stat.isFile()) {
          return jsonResponse(jsonError("Unsupported path type", FS_ERROR_CODES.INVALID_OPERATION), 400);
        }

        res.setHeader("Content-Type", "application/octet-stream");
        res.setHeader("Content-Length", String(stat.size));

        return fs.createReadStream(fullPath).pipe(res);
      }

      if (data.requestFolder) {
        const normalizedRequestPath = removeUnwantedStuffInPath(data.requestFolderName);

        const wantDetails = Boolean(data.detail || data.wantDetails);

        const relForPerm = normalizedRequestPath || "";

        // folder permissions only apply to the files under folders

        const fullPath = safeResolve(userRoot, normalizedRequestPath);


        let stat;

        try {
          stat = await fsp.stat(fullPath);
        } catch (e) {
          if (e?.code === "ENOENT") {
            return jsonResponse(jsonError("File or folder not found", FS_ERROR_CODES.NOT_FOUND, {
              missing: true,
              kind: "missing",
              requestFolderName: data.requestFolderName,
            }), 404);
          }
          throw e;
        }

        if (!stat.isDirectory()) {
          return jsonResponse(jsonError("Not a directory", FS_ERROR_CODES.INVALID_PATH, { path: relForPerm }), 400);
        }

        const dirents = await fsp.readdir(fullPath, { withFileTypes: true });

        if (!wantDetails) {
          const files = dirents.map((d) => stripLeadingSlash(d.name));

          return res.end(
            JSON.stringify({
              kind: "folder",
              files,
            }),
          );
        }

        const files = await Promise.all(
          dirents.map(async (d) => {
            const entryPath = stripLeadingSlash(d.name);

            const type = d.isDirectory() ? "folder" : "file";

            const result = {
              path: entryPath,
              type,
            };

            try {
              const entryStat = await limit(() => fsp.stat(safeResolve(fullPath, d.name)));
              result.mtime = entryStat.mtimeMs;

              if (type === "file") {
                result.size = entryStat.size;
                result.sizeOnDisk = getEntryDiskSizeBytes(entryStat.size);
              }

              if (type === "folder") {
                const folderPath = safeResolve(fullPath, d.name);
                if (data.directoryDetail) {
                  const folderSize = await getDirRealSizeBytes(folderPath);
                  result.size = folderSize.real;
                  result.sizeOnDisk = folderSize.disk;
                }
              }
            } catch {}

            return result;
          }),
        );
        return res.end(
          JSON.stringify({
            kind: "folder",
            files,
          }),
        );
      }

      async function ensureDir(p) {
        await createDirectoryWithQuota(username, userRoot, p);
      }

      async function applyDirections(rootPath, directions, username, userPathPermissions, options = {}) {
        let success = true;
        let error = null;
        const moveMode = Boolean(options && options.move);
        // result object used to return information back to the caller
        const result = {};

        const getDirectionErrorCode = (message) => {
          const text = String(message || "");
          if (/permission denied/i.test(text)) return FS_ERROR_CODES.PERMISSION_DENIED;
          if (/does not exist|not exist/i.test(text)) return FS_ERROR_CODES.NOT_FOUND;
          if (/already exists|a file exists/i.test(text)) return FS_ERROR_CODES.ALREADY_EXISTS;
          if (/move failed/i.test(text)) return FS_ERROR_CODES.MOVE_FAILED;
          if (/invalid .*name|invalid clipboard|invalid path/i.test(text)) return FS_ERROR_CODES.INVALID_PATH;
          return FS_ERROR_CODES.INVALID_OPERATION;
        };

        const normalizePathInput = (p = "") => {
          if (!p) return "";

          let text = validatePath(p);
          while (text.startsWith("/")) text = text.slice(1);
          return text;
        };

        const resolvePath = (p = "") => {
          const normalized = normalizePathInput(p);
          if (!normalized) return rootPath;
          return safeResolve(rootPath, normalized);
        };

        const directionPathToRelative = (p = "") => {
          const normalized = normalizePathInput(p);
          if (!normalized) return "";
          return removeUnwantedStuffInPath(normalized);
        };

        const assertReadAllowed = (relativePath) => {
          const perm = getPermissionForRelativePath(relativePath, userPathPermissions);
          if (!perm.read) {
            const err = new Error(`Read permission denied: ${relativePath}`);
            err.code = "EACCES";
            throw err;
          }
        };

        const assertWriteAllowed = (relativePath) => {
          const perm = getPermissionForRelativePath(relativePath, userPathPermissions);
          if (!perm.write) {
            const err = new Error(`Write permission denied: ${relativePath}`);
            err.code = "EACCES";
            throw err;
          }
        };

          for (const dir of directions) {
            if (dir.addFolder) {
              let parentPath;
              let folderPath;

              if (dir.name && dir.name.length) {
                parentPath = resolvePath(dir.path || "");
                folderPath = safeResolve(parentPath, dir.name);
              } else {
                const requestedPath = typeof dir.path === "string" ? dir.path : "";
                folderPath = resolvePath(requestedPath);
                parentPath = path.dirname(folderPath);
              }

              const parentRel = removeUnwantedStuffInPath(path.relative(rootPath, parentPath || rootPath).replace(/\\/g, "/"));
              const folderRel = removeUnwantedStuffInPath(path.relative(rootPath, folderPath || rootPath).replace(/\\/g, "/"));
              assertWriteAllowed(parentRel);
              assertWriteAllowed(folderRel);
              await ensureDir(parentPath || rootPath);

              // If an entry exists at the target path, ensure it's a directory.
              if (await exists(folderPath)) {
                const existingStat = await fsp.stat(folderPath);

                if (!existingStat.isDirectory()) {
                  success = false;
                  error = `Cannot create folder at ${folderRel}: a file exists at that path`;
                  continue;
                }
              } else {
                await createDirectoryWithQuota(username, userRoot, folderPath);
              }

              continue;
            }
            if (dir.checkFolder) {
              const folderPath = resolvePath(dir.path);
              const folderRel = directionPathToRelative(dir.path || "");
              assertReadAllowed(folderRel);
              const stat = await fsp.stat(folderPath).catch(() => null);
              if (!stat || !stat.isDirectory()) result.checkFolder = { exists: false, path: `${folderRel}` };
              else result.checkFolder = { exists: true, path: `${folderRel}` };
              continue;
            }

            if (dir.checkFile) {
              const filePath = resolvePath(dir.path);
              const fileRel = directionPathToRelative(dir.path || "");
              assertReadAllowed(fileRel);
              console.log(filePath, fileRel);
              const stat = await fsp.stat(filePath).catch(() => null);
              if (!stat || !stat.isFile()) result.checkFile = { exists: false, path: `${fileRel}` };
              else result.checkFile = { exists: true, path: `${fileRel}` };
              continue;
            }
            if (dir.addFile) {
              const fileRel = directionPathToRelative(dir.path || "");
              const parentRel = path.posix.dirname(fileRel);
              assertWriteAllowed(parentRel);
              assertWriteAllowed(fileRel);           
              const filePath = resolvePath(dir.path);
              await writeFileWithQuota(username, userRoot, filePath, "", true);
              continue;
            }

            if (dir.renameFolder) {
              dir.rename = true;
            }

            if (dir.rename) {
              if (isRootContainerPath(dir.path)) {
                success = false;
                error = "Cannot rename the root directory";
                continue;
              }

              const oldPath = resolvePath(dir.path);
              const oldRel = directionPathToRelative(dir.path || "");
              assertWriteAllowed(oldRel);

              const newName = path.basename(String(dir.newName || ""));

              if (!newName || newName === "." || newName === "..") {
                success = false;
                error = "Invalid new name for rename";
                continue;
              }

              // Prevent hidden traversal attempts like ../file or folder/file
              if (newName !== dir.newName) {
                success = false;
                error = "Invalid new name for rename";
                continue;
              }

              const parentDir = path.dirname(oldPath);
              const newPath = safeResolve(parentDir, newName);
              if (await exists(newPath)) {
                success = false;
                error = "Target name already exists";
                continue;
              }
              const newRel = path.join(path.dirname(oldRel), newName).replace(/\\/g, "/");
              assertWriteAllowed(removeUnwantedStuffInPath(newRel));

              await fsp.rename(oldPath, newPath);
              continue;
            }

            if (dir.delete) {
              if (isRootContainerPath(dir.path)) {
                success = false;
                error = "Cannot delete the root directory";
                continue;
              }

              const deleteRelPath = directionPathToRelative(dir.path || "");
              assertWriteAllowed(deleteRelPath);
              const targetPath = resolvePath(dir.path);
              const relativeTarget = path.relative(rootPath, targetPath).replace(/\\/g, "/");
              if (relativeTarget === "systemfiles") {
                continue; // prevent deleting root 'systemfiles' folder only
              }
              const targetExists = await exists(targetPath);
              if (!targetExists) {
                success = false;
                error = "Target path does not exist";
                continue;
              }
              // Move to hidden .trash folder instead of permanently deleting
              // This should not count towards the user quota because the dir it's really small and if the user is out of quota they can still delete items.
              // This does not mean the items inside the .trash folder are not counted towards quota, they are counted as normal.
              const trashDir = safeResolve(rootPath, ".trash");
              await fsp.mkdir(trashDir, { recursive: true });
              const itemName = path.basename(targetPath);
              let trashDest = safeResolve(trashDir, itemName);
              // Avoid overwriting existing trash items by appending a timestamp
              if (await exists(trashDest)) {
                trashDest = safeResolve(trashDir, `${Date.now()}_${itemName}`);
              }
              try {
                await fsp.rename(targetPath, trashDest);
              } catch (e) {
                if (e && (e.code === "ENOENT" || e.code === "ENOTDIR")) {
                  success = false;
                  error = "Target path does not exist or is not a directory";
                  continue;
                }
                try {
                  await move(targetPath, trashDest);
                } catch (moveErr) {
                  console.error("soft-delete move failed", {
                    targetPath,
                    trashDest,
                    error: moveErr && (moveErr.stack || moveErr.message || String(moveErr)),
                  });
                  success = false;
                  error = "Failed to move item to trash";
                  continue;
                }
              }
              continue;
            }

            if (dir.permanentDelete) {
              const deleteRelPath = directionPathToRelative(dir.path || "");
              assertWriteAllowed(deleteRelPath);
              const targetPath = resolvePath(dir.path);
              if (isRootContainerPath(dir.path)) {
                success = false;
                error = "Cannot permanently delete the root directory";
                continue;
              }
              if (deleteRelPath.replace(/^\/+/, "") === "systemfiles") {
                success = false;
                error = "Cannot permanently delete the systemfiles folder";
                continue;
              }
              if (!(await exists(targetPath))) {
                success = false;
                error = "Target path does not exist";
                continue;
              }
              await deletePathWithQuota(username, userRoot, targetPath);
              continue;
            }

            if (dir.restore) {
              const targetPath = resolvePath(dir.path);
              // Security: only restore items that are inside .trash
              const trashDir = safeResolve(rootPath, ".trash");
              const normalizedTarget = path.resolve(targetPath);
              const normalizedTrash = path.resolve(trashDir);
              if (!normalizedTarget.startsWith(normalizedTrash + path.sep)) {
                success = false;
                error = "Cannot restore items outside the trash directory";
                continue; // refuse to restore items not in .trash
              }
              const itemName = path.basename(targetPath);
              let dest = safeResolve(rootPath, itemName);
              assertWriteAllowed(`/${itemName}`);
              // Avoid overwriting by appending a numeric suffix
              if (await exists(dest)) {
                let n = 1;
                while (await exists(safeResolve(rootPath, `(${n}) ${itemName}`))) n++;
                dest = safeResolve(rootPath, `(${n}) ${itemName}`);
              }
              await fsp.rename(targetPath, dest);
              continue;
            }

            if (dir.paste) {
              const clipboard = dir.clipboard;
              if (isRootContainerPath(dir.path) || isRootContainerPath(clipboard.path)) {
                success = false;
                error = "Cannot replace \"/\" or use \"/\" as clipboard source";
                continue;
              }

              const destinationRelPath = directionPathToRelative(dir.path || "");
              assertWriteAllowed(destinationRelPath);

              const destinationPath = resolvePath(dir.path || "");

              // Single-object clipboard paste
              const item = clipboard;
              if (!item || typeof item.path !== "string") {
                success = false;
                error = "Invalid clipboard item";
                continue;
              }

              const sourceRelPath = removeUnwantedStuffInPath(item.path || "");
              assertReadAllowed(sourceRelPath);

              const src = safeResolve(userRoot, item.path);
              if (!(await exists(src))) {
                success = false;
                error = "Source path does not exist";
                continue;
              }

              // New behavior: paste/move should place source at the destination path directly
              // and must fail if the destination already exists.
              let dest = destinationPath;
              const normalizedSrc = path.resolve(src);
              const normalizedDest = path.resolve(dest);

              // Ensure parent directory exists
              const parentDir = path.dirname(dest);
              const parentRel = removeUnwantedStuffInPath( path.relative(userRoot, parentDir).replace(/\\/g, "/") ); 
              assertWriteAllowed(parentRel);              
              if (await exists(dest)) {
                success = false;
                error = 'Destination already exists';
                continue;
              }

              const destRelPath = removeUnwantedStuffInPath(path.relative(userRoot, dest).replace(/\\/g, "/"));
              assertWriteAllowed(destRelPath);

              const moveFlag = Boolean(dir.move ?? moveMode);
              if (moveFlag) {
                assertWriteAllowed(sourceRelPath);
                try {
                  const normalizedSrcAfter = path.resolve(src);
                  const normalizedDestAfter = path.resolve(dest);
                  if (normalizedDestAfter.startsWith(normalizedSrcAfter + path.sep) || normalizedDestAfter === normalizedSrcAfter) {
                    success = false;
                    error = "Cannot move an item into itself";
                    continue;
                  }
                  await ensureDir(parentDir);
                  await move(src, dest);
                  continue;
                } catch (e) {
                  success = false;
                  error = "Move failed, usually because moving into existing items.";
                  continue;
                }
              }

              try {
                await copyPathWithQuota(username, userRoot, src, dest);
              } catch (err) {
                throw err; // Let the outer try/catch handle quota and other errors
              }

              continue;
            }
        }     
        result.success = success;
        result.error = error;
        if (error) result.errorCode = getDirectionErrorCode(error);
        return result;
      }

      if (data.saveSnapshot) {
        const result = await withUserLock(username, () => applyDirections(userRoot, data.directions, username, userPathPermissions, { move: Boolean(data.move) }));

        const safePayload = {
          success: result.success,
          error: result.error || (result.success === false ? "Operation Failed" : undefined),
          errorCode: result.errorCode || (result.success === false ? FS_ERROR_CODES.INVALID_OPERATION : undefined),
          result: {
            ...(result.checkFolder ? { checkFolder: result.checkFolder } : {}),
            ...(result.checkFile ? { checkFile: result.checkFile } : {}),
          }
        };

        return res.end(JSON.stringify(safePayload));
      }

      res.writeHead(400);
      res.end(JSON.stringify(jsonError("Unknown action", FS_ERROR_CODES.INVALID_REQUEST)));
      } catch (err) {
        sendSafeError(res, err);
      }
  });
}

module.exports = {
  handleFetchfiles
};