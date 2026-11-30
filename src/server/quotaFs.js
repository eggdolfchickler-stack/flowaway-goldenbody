const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");
const { pipeline } = require("stream/promises");
const crypto = require("crypto");

const { getUserUsage, getUserQuotaBytes, adjustUserUsage, setUserUsage, readUserAuth, populateCache } = require("./storageQuota");

const userLocks = new Map();
const MIN_ENTRY_SIZE_BYTES = 4 * 1024;

function getEntryDiskSizeBytes(size) {
  const numeric = Number(size);
  if (!Number.isFinite(numeric) || numeric < 0) {
    return MIN_ENTRY_SIZE_BYTES;
  }
  return numeric + MIN_ENTRY_SIZE_BYTES;
}


async function calculateSize(inputPath) {
  const stats = await fsp.stat(inputPath);

  // If input is a file, return its size plus minimum entry size.
  if (stats.isFile()) {
    return stats.size + MIN_ENTRY_SIZE_BYTES;
  }

  if (!stats.isDirectory()) {
    return MIN_ENTRY_SIZE_BYTES;
  }

  const entries = await fsp.readdir(inputPath);

  let totalSize = MIN_ENTRY_SIZE_BYTES;

  // Process entries in batches of 32.
  for (let i = 0; i < entries.length; i += 32) {
    const batch = entries.slice(i, i + 32);

    const sizes = await Promise.all(
      batch.map(entry =>
        calculateSize(path.join(inputPath, entry))
      )
    );

    totalSize += sizes.reduce((sum, size) => sum + size, 0);
  }

  return totalSize;
}

function withUserLock(username, fn) {
  const prev = userLocks.get(username) || Promise.resolve();

  const next = prev.then(fn, fn);

  // Store a settled-safe promise so failed operations
  // don't break subsequent operations.
  const queued = next.catch(() => {});

  userLocks.set(username, queued);

  // Only remove the lock if this is still the latest
  // operation queued for this user.
  queued.finally(() => {
    if (userLocks.get(username) === queued) {
      userLocks.delete(username);
    }
  });

  return next;
}

const writeLocks = new Map();
function withWriteLock(filePath, fn) {
  const prev = writeLocks.get(filePath) || Promise.resolve();

  const next = prev.then(fn, fn);

  // Store a settled-safe promise so failed operations
  // don't break subsequent operations.
  const queued = next.catch(() => {});

  writeLocks.set(filePath, queued);

  // Only remove the lock if this is still the latest
  // operation queued for this user.
  queued.finally(() => {
    if (writeLocks.get(filePath) === queued) {
      writeLocks.delete(filePath);
    }
  });

  return next;
}

async function exists(fullPath) {
  try {
    await fsp.access(fullPath);
    return true;
  } catch {
    return false;
  }
}

function createQuotaError(message) {
  const err = new Error(message);
  err.code = "QUOTA_EXCEEDED";
  return err;
}

function assertQuotaError(username, userRoot, addedSize) {
  if ((getUserUsage(username)) + addedSize > (getUserQuotaBytes(username))) throw createQuotaError("Storage Exceeded");
}

function reserveQuota(username, userRoot, bytes) {
  adjustUserUsage(username, userRoot, bytes);

  try {
    assertQuotaError(username, userRoot, 0);
  } catch (err) {
    adjustUserUsage(username, userRoot, -bytes);
    throw err;
  }
}

async function writeFileWithQuotaUnlocked(username, userRoot, filePath, rawBody, replace) {
  // prevent extra quota usage if a potential bug is exploited
  assertQuotaError(username, userRoot, 0);
  const exist = await exists(filePath);
  const oldSize = exist ? await calculateSize(filePath) : 0;
  await withUserLock(username, async () => await createDirectoryWithQuota(username, userRoot, path.join(userRoot, '.write-temp')));
  const tempPath = path.join(userRoot, '.write-temp', crypto.randomUUID());
  const handle = await fsp.open(tempPath, 'wx');

  try {
    await withUserLock(username, async () => {
      reserveQuota(username, userRoot, MIN_ENTRY_SIZE_BYTES);
    });
  } catch (err) {
    await handle.close();
    await fsp.unlink(tempPath).catch(() => {});
    throw err;
  }  
  let writtenSize = 0;
  let renamed = false;
  try {
    for await (const chunk of rawBody) {
      await withUserLock(username, async () => {
        reserveQuota(username, userRoot, chunk.length);
      });
      await handle.writeFile(chunk);
      writtenSize += chunk.length;
    }
    if (replace) {
      await withUserLock(username, async () => {
        await fsp.rename(tempPath, filePath);
        renamed = true;
        if (exist) {
          adjustUserUsage(username, userRoot, -oldSize);
        }
      });
    }
    else {
      await withUserLock(username, async () => {
        await pipeline(fs.createReadStream(tempPath), fs.createWriteStream(filePath, { flags: 'a' }));
        await fsp.unlink(tempPath);
        adjustUserUsage(username, userRoot, -MIN_ENTRY_SIZE_BYTES);
      });
    }
  } catch (e) {
    // may or may not transfer into recalc
    await withUserLock(username, async () => {
      if (!renamed) {
        await fsp.unlink(tempPath).catch(() => {});
      }
      const actualUsage = (await calculateSize(userRoot)) - MIN_ENTRY_SIZE_BYTES;
      setUserUsage(username, userRoot, actualUsage);
    });
    throw e;
  }
  finally {
    await handle.close();
  }
}

async function writeFileWithQuota(username, userRoot, filePath, rawBody, replace) {
  return await withWriteLock(filePath, async () => writeFileWithQuotaUnlocked(username, userRoot, filePath, rawBody, replace));
}


async function createDirectoryWithQuota(username, userRoot, dirPath) {
  // this function is user-locked by its caller
  if (await exists(dirPath)) {
    return false;
  }
  // Find all missing directories between userRoot and dirPath.
  const missingDirectories = [];
  let current = dirPath;
  while (current !== userRoot && !(await exists(current))) {
    missingDirectories.push(current);
    current = path.dirname(current);
  }
  // Ensure the user root exists.
  if (!(await exists(userRoot))) {
    throw new Error("User root directory does not exist");
  }
  if (missingDirectories.length === 0) {
    return false;
  }
  // Calculate quota required for all missing directories.
  const dirSize = missingDirectories.length * getEntryDiskSizeBytes(0);
  reserveQuota(username, userRoot, dirSize);
  // Create all missing directories in one operation.
  await fsp.mkdir(dirPath, { recursive: true });
  return true;
}

async function copyPathWithQuota(username, userRoot, src, dest) {
  // this function is user-locked by its caller
  const prediction = await calculateSize(src);
  reserveQuota(username, userRoot, prediction);
  await fsp.cp(src, dest, { recursive: true });
  const actual = await calculateSize(dest);
  adjustUserUsage(username, userRoot, actual - prediction);
}

async function deletePathWithQuota(username, userRoot, dest) {
  // this function is user-locked by its caller
  try {
    await fsp.rm(dest, { recursive: true, force: true });
  } finally {
    setUserUsage(username, userRoot, (await calculateSize(userRoot)) - MIN_ENTRY_SIZE_BYTES);
  }
}

/*
-------------------------------------------------------
quota repair, get current usage, auth user
-------------------------------------------------------
*/

async function authenticateUser(username, token) {
  if (typeof username !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(username)) {
    return false;
  }
  if (typeof token !== "string" || !token) return false;

  try {
    const userRoot = getUserRootPath(username);
    const { authObj } = await readUserAuth(userRoot);
    const expires = Number(authObj.authTokenExpires);

    return typeof authObj.authToken === "string" &&
      authObj.authToken === token &&
      Number.isFinite(expires) && expires > Date.now();
  } catch {
    return false;
  }
}

const USER_DATA_ROOT = path.resolve(__dirname, "zmcdfiles");

function getUserRootPath(username) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(username)) {
    const err = new Error("Invalid username");
    err.code = "INVALID_USERNAME";
    throw err;
  }

  const shard = crypto.createHash("sha256").update(username).digest("hex").slice(0, 3);
  return path.join(USER_DATA_ROOT, shard, username, "root");
}

function setQuotaCorsHeaders(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Username");
}

function sendQuotaJson(res, status, payload) {
  if (res.headersSent) return;
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(payload));
}

function getRequestCredentials(req) {
  const username = String(req.headers?.["x-username"] || "");
  const authorization = req.headers?.authorization || req.headers?.Authorization || "";
  const token = typeof authorization === "string" && authorization.startsWith("Bearer ")
    ? authorization.slice(7)
    : "";

  return { username, token };
}

async function authorizeQuotaRequest(req, res) {
  const { username, token } = getRequestCredentials(req);
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(username)) {
    sendQuotaJson(res, 400, {
      error: "Missing or invalid username",
      errorCode: "FS_INVALID_REQUEST",
    });
    return null;
  }

  if (!(await authenticateUser(username, token))) {
    sendQuotaJson(res, 401, {
      error: "unauthorized",
      errorCode: "FS_UNAUTHORIZED",
    });
    return null;
  }

  return username;
}

function handleQuotaPreflightOrMethod(req, res) {
  setQuotaCorsHeaders(res);
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return true;
  }
  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST, OPTIONS");
    sendQuotaJson(res, 405, {
      error: "Method not allowed",
      errorCode: "FS_INVALID_REQUEST",
    });
    return true;
  }
  return false;
}

async function handleGetCurrentUsedStorage(req, res) {
  if (handleQuotaPreflightOrMethod(req, res)) return;

  try {
    const username = await authorizeQuotaRequest(req, res);
    if (!username) return;

    const userRoot = getUserRootPath(username);
    const usage = await withUserLock(username, async () => {
      await populateCache(username, userRoot);
      return {
        usedSpace: getUserUsage(username),
        quotaBytes: getUserQuotaBytes(username),
      };
    });

    return sendQuotaJson(res, 200, {
      success: true,
      ...usage,
      maxSpaceGB: usage.quotaBytes / (1024 ** 3),
    });
  } catch (err) {
    console.error("Failed to get storage usage:", err);
    return sendQuotaJson(res, 500, {
      error: "Failed to get storage usage",
      errorCode: "FS_UNKNOWN_ERROR",
    });
  }
}

async function handleRepairQuota(req, res) {
  if (handleQuotaPreflightOrMethod(req, res)) return;

  try {
    const username = await authorizeQuotaRequest(req, res);
    if (!username) return;

    const userRoot = getUserRootPath(username);
    const usedSpace = await withUserLock(username, async () => {
      await populateCache(username, userRoot);
      const actualUsage = await calculateSize(userRoot) - MIN_ENTRY_SIZE_BYTES;
      const safeUsage = Math.max(0, actualUsage);
      setUserUsage(username, userRoot, safeUsage);
      return safeUsage;
    });

    const usage = getUserQuotaBytes(username);
    return sendQuotaJson(res, 200, {
      success: true,
      usedSpace,
      quotaBytes: usage,
      maxSpaceGB: usage / (1024 ** 3),
    });
  } catch (err) {
    console.error("Failed to repair storage quota:", err);
    return sendQuotaJson(res, 500, {
      error: "Failed to repair storage quota",
      errorCode: "FS_UNKNOWN_ERROR",
    });
  }
}

module.exports = {
  withUserLock,
  writeFileWithQuota,
  createDirectoryWithQuota,
  deletePathWithQuota,
  copyPathWithQuota,
  handleRepairQuota,
  handleGetCurrentUsedStorage
};