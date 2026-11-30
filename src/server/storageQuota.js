const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');

const DEFAULT_QUOTA_BYTES = Number(process.env.STORAGE_QUOTA_BYTES) || 1 * 1024 * 1024 * 1024;
const MIN_ENTRY_SIZE_BYTES = 4 * 1024;

function getEntryDiskSizeBytes(size) {
  const numeric = Number(size);
  if (!Number.isFinite(numeric) || numeric < 0) {
    return MIN_ENTRY_SIZE_BYTES;
  }
  return numeric + MIN_ENTRY_SIZE_BYTES;
}

function getUsernameFromUserRoot(userRoot) {
  if (!userRoot) return '';
  const userDir = path.dirname(userRoot);
  return path.basename(userDir);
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

async function getUserQuotaBytes(userRoot) {
  try {
    const username = getUsernameFromUserRoot(userRoot);
    const authPath = path.join(path.dirname(userRoot), `${username}.txt`);
    const authTxt = await fsp.readFile(authPath, 'utf8');
    const authObj = JSON.parse(authTxt);
    const maxSpaceGb = Number(authObj && authObj.maxSpace);
    if (Number.isFinite(maxSpaceGb) && maxSpaceGb > 0) {
      return maxSpaceGb * 1024 * 1024 * 1024;
    }
  } catch (e) {
    // fall back to default quota
  }
  return DEFAULT_QUOTA_BYTES;
}

async function getUserUsage(username, userRoot) {
  return getDirectorySizeBytes(userRoot);
}

module.exports = {
  DEFAULT_QUOTA_BYTES,
  getUserQuotaBytes,
  getUserUsage,
  getUsernameFromUserRoot,
};
