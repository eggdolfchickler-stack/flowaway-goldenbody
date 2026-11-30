const fsp = require('fs/promises');
const path = require('path');
const crypto = require("crypto");

function createQuotaError(message) {
  const err = new Error(message);
  err.code = "QUOTA_EXCEEDED";
  return err;
}

function getUsernameFromUserRoot(userRoot) {
  if (!userRoot) return "";
  const userDir = path.dirname(userRoot);
  return path.basename(userDir);
}

async function readUserAuth(userRoot) {
  const username = getUsernameFromUserRoot(userRoot);

  const authPath = path.join(
    path.dirname(userRoot),
    `${username}.txt`
  );

  const authObj = JSON.parse(
    await fsp.readFile(authPath, "utf8")
  );

  return { authPath, authObj };
}

async function writeUserAuth(authPath, authObj) {
  // currently unused, but may be used later
  const temp = `${authPath}.${crypto.randomUUID()}.tmp`;

  try {
    await fsp.writeFile(
      temp,
      JSON.stringify(authObj, null, 2),
      "utf8"
    );

    await fsp.rename(temp, authPath);
  } catch (err) {
    await fsp.rm(temp, { force: true }).catch(() => {});
    throw err;
  }
}

const DEFAULT_QUOTA_BYTES = Number(process.env.STORAGE_QUOTA_BYTES) || 1 * 1024 * 1024 * 1024;
const MIN_ENTRY_SIZE_BYTES = 4 * 1024;

function getEntryDiskSizeBytes(size) {
  const numeric = Number(size);
  if (!Number.isFinite(numeric) || numeric < 0) {
    return MIN_ENTRY_SIZE_BYTES;
  }
  return numeric + MIN_ENTRY_SIZE_BYTES;
}

async function getDirectorySizeBytes(root) {
  if (!root) return 0;

  const MAX_CONCURRENT_DIRS = 4;
  const MAX_ENTRIES_PER_BATCH = 32;

  let total = 0;

  const queue = [root];
  let index = 0;

  async function processDirectory(dir) {
    total += MIN_ENTRY_SIZE_BYTES;

    const entries = await fsp.readdir(dir, {
      withFileTypes: true,
    });

    const directories = [];

    for (let i = 0; i < entries.length; i += MAX_ENTRIES_PER_BATCH) {
      const batch = entries.slice(i, i + MAX_ENTRIES_PER_BATCH);

      const results = await Promise.all(
        batch.map(async (entry) => {
          const fullPath = path.join(dir, entry.name);

          if (entry.isDirectory()) {
            return fullPath;
          }

          if (!entry.isFile()) {
            return null;
          }

          const stat = await fsp.stat(fullPath);

          total += getEntryDiskSizeBytes(stat.size);

          return null;
        })
      );

      for (const result of results) {
        if (result !== null) {
          directories.push(result);
        }
      }
    }

    return directories;
  }

  while (index < queue.length) {
    const batch = queue.slice(index, index + MAX_CONCURRENT_DIRS);
    index += batch.length;

    const discovered = await Promise.all(
      batch.map(processDirectory)
    );

    for (const directories of discovered) {
      queue.push(...directories);
    }
  }

  return total;
}

function getUserQuotaBytes(username) {
  return globalThis.userData[username].maxSpace * (1024 ** 3);
}

async function populateCache(username, userRoot) {
  if (!globalThis.userData[username]) {
    const { authObj } = await readUserAuth(userRoot);
    globalThis.userData[username] = { usedSpace: await getDirectorySizeBytes(userRoot) - MIN_ENTRY_SIZE_BYTES, maxSpace: authObj.maxSpace };
  }
}

function adjustUserUsage(username, userRoot, difference) {
  // allow both + and - values
  globalThis.userData[username].usedSpace += difference;
}

function setUserUsage(username, userRoot, val) {
  globalThis.userData[username].usedSpace = val;
}

function getUserUsage(username) {
  return globalThis.userData[username].usedSpace;
}

module.exports = {
  DEFAULT_QUOTA_BYTES,
  getUserUsage,
  getUserQuotaBytes,
  adjustUserUsage,
  populateCache,
  setUserUsage,
  getUsernameFromUserRoot,
  getDirectorySizeBytes,
  readUserAuth,
  writeUserAuth
};