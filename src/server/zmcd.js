const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { defaultSystemPathPermissions, setupUserFilesystem } = require('./userFilesystemSetup');

let directoryPath = path.resolve(__dirname, './zmcdfiles');
directoryPath += '/';
function getUserShard(username) {
  return crypto
    .createHash('sha256')
    .update(String(username))
    .digest('hex')
    .slice(0, 3);
}
async function pathExists(filePath) {
  try {
    await fs.promises.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function readJsonSafe(filePath, fallback) {
  try {
    return JSON.parse(await fs.promises.readFile(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

async function writeJsonPretty(filePath, value) {
  await fs.promises.mkdir(path.dirname(filePath), {
    recursive: true
  });

  const tempPath = `${filePath}.${crypto.randomUUID()}.tmp`;
  const json = JSON.stringify(value, null, 2);

  try {
    const handle = await fsp.open(tempPath, 'wx');

    try {
      await handle.writeFile(json, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }

    await fsp.rename(tempPath, filePath);
  } catch (err) {
    await fsp.rm(tempPath, { force: true }).catch(() => {});
    throw err;
  }
}

function getUserPaths(username) {
  const safeUsername = String(username || '');
  const userDir = path.join(directoryPath, getUserShard(safeUsername), safeUsername);
  const userRoot = path.join(userDir, 'root');
  const authFile = path.join(userDir, `${safeUsername}.txt`);
  const systemfilesDir = path.join(userRoot, 'systemfiles');
  const userProfileDir = path.join(systemfilesDir, 'userprofile');
  return {
    username: safeUsername,
    userDir,
    userRoot,
    authFile,
    systemfilesDir,
    userProfileDir,
    startMenuPath: path.join(userProfileDir, 'startMenu-config.json'),
  };
}

function mergePathPermissionsWithDefaults(existingEntries) {
  const defaults = defaultSystemPathPermissions();
  const merged = defaults.map((row) => ({
    path: row.path,
    perm: {
      read: row.perm && row.perm.read !== false,
      write: row.perm && row.perm.write !== false,
    },
  }));
  const byPath = new Map(merged.map((row) => [row.path, row]));

  for (const row of Array.isArray(existingEntries) ? existingEntries : []) {
    if (!row || typeof row !== 'object' || typeof row.path !== 'string') continue;
    const existing = byPath.get(row.path);
    if (!existing) {
      const nextRow = {
        path: row.path,
        perm: {
          read: row.perm && row.perm.read !== false,
          write: row.perm && row.perm.write !== false,
        },
      };
      byPath.set(row.path, nextRow);
      merged.push(nextRow);
      continue;
    }

    if (typeof row.perm?.read === 'boolean') existing.perm.read = row.perm.read;
    if (typeof row.perm?.write === 'boolean') existing.perm.write = row.perm.write;
  }

  return merged;
}

function sanitizeAuthRecord(raw, username, passwordHint = '') {
  const base = raw && typeof raw === 'object' ? raw : {};
  const authToken = typeof base.authToken === 'string' ? base.authToken : '';
  let authTokenExpires = Number.isFinite(Number(base.authTokenExpires))
    ? Number(base.authTokenExpires)
    : 0;

  if (!authToken) authTokenExpires = 0;

  const password = typeof base.password === 'string' ? base.password : String(passwordHint || '');
  return {
    username: String(base.username || username || ''),
    password,
    authToken,
    authTokenExpires,
    maxSpace: base.maxSpace || 1,
    pathPermissions: mergePathPermissionsWithDefaults(Array.isArray(base.pathPermissions) ? base.pathPermissions : []),
  };
}

async function readAuthRecord(userPaths) {
  const raw = await readJsonSafe(userPaths.authFile, null);
  if (!raw || typeof raw !== 'object') return null;
  return {
    raw,
    auth: sanitizeAuthRecord(raw, userPaths.username),
  };
}

async function writeAuthRecord(userPaths, authRecord) {
  const sanitized = sanitizeAuthRecord(authRecord, userPaths.username);
  await writeJsonPretty(userPaths.authFile, sanitized);
  return sanitized;
}

function pruneExpiredToken(authRecord) {
  if (!authRecord.authToken || !authRecord.authTokenExpires || Number(authRecord.authTokenExpires) <= Date.now()) {
    authRecord.authToken = '';
    authRecord.authTokenExpires = 0;
  }
}

function isAuthorized(authRecord, data) {
  pruneExpiredToken(authRecord);
  return typeof data.password === 'string' &&
    data.password === authRecord.password;
}

function getAuthTokenFromHeader(authHeader) {
  const raw = typeof authHeader === 'string' ? authHeader : '';
  if (!raw) return '';
  const match = raw.match(/^Bearer\s+(.+)$/i);
  return match ? match[1] : raw;
}

function isTokenAuthorized(authRecord, authHeader) {
  pruneExpiredToken(authRecord);
  const token = getAuthTokenFromHeader(authHeader);
  return Boolean(token && authRecord.authToken && authRecord.authToken === token);
}

async function resolveUserByToken(authHeader, usernameHint) {
    const token = getAuthTokenFromHeader(authHeader);
    const username = typeof usernameHint === 'string'
        ? usernameHint
        : '';

    if (!token || !/^[a-zA-Z0-9_-]{3,20}$/.test(username)) {
        return null;
    }

    const userPaths = getUserPaths(username);
    const authResult = await readAuthRecord(userPaths);

    if (!authResult) return null;

    if (!isTokenAuthorized(authResult.auth, authHeader)) {
        return null;
    }

    return authResult;
}

function normalizePermissionPath(rawPath) {
  const value = String(rawPath ?? '').replace(/\\/g, '/');
  if (!value) return '/';
  const parts = [];
  for (const part of value.split('/')) {
    if (!part || part === '.') continue;
    parts.push(part);
  }
  return '/' + parts.join('/');
}

function getPermissionForPath(relPath, permissionEntries) {
  const normalizedTarget = normalizePermissionPath(relPath);
  const segments = normalizedTarget.split("/").filter(Boolean);

  let permissions = { read: true, write: true };

  // Root permissions
  const rootEntry = (permissionEntries || []).find(
    row => normalizePermissionPath(row?.path) === "/"
  );

  if (rootEntry?.perm) {
    permissions = {
      read: rootEntry.perm.read !== false,
      write: rootEntry.perm.write !== false,
    };
  }

  // Walk each ancestor, applying explicitly configured permissions.
  let currentPath = "";

  for (const segment of segments) {
    currentPath += "/" + segment;

    const entry = (permissionEntries || []).find(
      row => normalizePermissionPath(row?.path) === currentPath
    );

    if (entry?.perm) {
      if (typeof entry.perm.read === "boolean") {
        permissions.read = entry.perm.read;
      }

      if (typeof entry.perm.write === "boolean") {
        permissions.write = entry.perm.write;
      }
    }
  }

  return permissions;
}
function issueToken(authRecord) {
  pruneExpiredToken(authRecord);
  const token = crypto.randomBytes(24).toString('hex');
  authRecord.authToken = token;
  authRecord.authTokenExpires = Date.now() + 1000 * 60 * 60;
  return token;
}

function buildLoginResponse(authRecord, token) {
  return {
    username: authRecord.username,
    authToken: token,
    pathPermissions: Array.isArray(authRecord.pathPermissions) ? authRecord.pathPermissions : [],
    maxSpace: authRecord.maxSpace,
  };
}

function sendJson(res, statusCode, body) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

function handleZMCd(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Send a POST request with JSON' });
  }

  let body = '';
  req.on('data', (chunk) => {
    body += chunk;
    if (body.length > 1e6) {
      req.destroy();
    }
  });

  req.on('end', async () => {
    let responseContent = null;
    try {
      const data = JSON.parse(body);
      const authHeader = (req.headers && (req.headers.authorization || req.headers.Authorization)) || '';
      const password = typeof data.password === 'string' ? data.password : '';

      if (data.getPerm) {
        const targetPathRaw = data.getPerm && typeof data.getPerm === 'object' ? data.getPerm.path : data.getPerm;
        if (typeof targetPathRaw !== 'string' || !targetPathRaw) {
          return sendJson(res, 400, { error: 'missing path' });
        }

        const authResult = await resolveUserByToken(authHeader, data.username);
        if (!authResult) {
          return sendJson(res, 404, { error: 'unauthorized-token' });
        }

        const authRecord = authResult.auth;
        const permissions = getPermissionForPath(targetPathRaw, authRecord.pathPermissions);
        const read = permissions.read !== false;
        const write = permissions.write !== false;
        return res.end(JSON.stringify({
          success: true,
          path: normalizePermissionPath(targetPathRaw),
          permissions: { read, write },
        }));
      }

      if (!/^[a-zA-Z0-9_-]+$/.test(data.username)) {
        return sendJson(res, 400, { error: 'Invalid username format' });
      }
      if (!(await pathExists(directoryPath))) await fs.promises.mkdir(directoryPath, { recursive: true });

      const userPaths = getUserPaths(data.username);
      if (data.needNewAcc) {
        if (!/^[a-zA-Z0-9_-]+$/.test(data.username) || data.username.length < 3 || password.length < 3 || password.length > 20 || data.username.length > 20) {
          return sendJson(res, 403, { error: "Username or password don't meet server requirements" });
        }

        try {
          await fs.promises.mkdir(path.dirname(userPaths.userDir), { recursive: true });
          await fs.promises.mkdir(userPaths.userDir, { recursive: false });
        } catch (err) {
          if (err && err.code === 'EEXIST') {
            return sendJson(res, 409, { error: 'user already exists' });
          }
          throw err;
        }

        const authRecord = sanitizeAuthRecord(null, userPaths.username, password);
        const token = issueToken(authRecord);
        await writeAuthRecord(userPaths, authRecord);
        await setupUserFilesystem(userPaths);
        responseContent = buildLoginResponse(authRecord, token);
      }
      else if (data.needNewAcc === false) {
        const authResult = await readAuthRecord(userPaths);
        if (!authResult) {
          responseContent = { error: 'incorrect username or password' };
        } else {
          const authRecord = authResult.auth;
          if (authRecord.username !== data.username || !isAuthorized(authRecord, data, authHeader)) {
            responseContent = { error: 'incorrect username or password' };
          } else {
            const token = issueToken(authRecord);
            await writeAuthRecord(userPaths, authRecord);
            responseContent = buildLoginResponse(authRecord, token);
          }
        }
      }
      else if (data.refillSession) {
        const authResult = await readAuthRecord(userPaths);
        if (!authResult) {
          return sendJson(res, 404, { error: 'User file not found' });
        }

        const authRecord = authResult.auth;
        if (!isAuthorized(authRecord, data, authHeader)) {
          return sendJson(res, 401, { error: 'unauthorized' });
        }

        const newToken = issueToken(authRecord);
        await writeAuthRecord(userPaths, authRecord);
        return res.end(JSON.stringify({ success: true, authToken: newToken }));
      }

      else if (data.updatePathPermission || data.setPathPermissions) {
        const authResult = await readAuthRecord(userPaths);
        if (!authResult) {
          return sendJson(res, 404, { error: 'User file not found' });
        }

        const authRecord = authResult.auth;
        if (!isAuthorized(authRecord, data, authHeader)) {
          return sendJson(res, 401, { error: 'authorization required to change path permissions' });
        }

        let nextPermissions = Array.isArray(authRecord.pathPermissions)
          ? authRecord.pathPermissions.slice()
          : [];

        if (Array.isArray(data.setPathPermissions)) {
          nextPermissions = mergePathPermissionsWithDefaults(data.setPathPermissions);
        }

        if (data.updatePathPermission) {
          const targetPath = normalizePermissionPath(data.updatePathPermission.path);
          if (data.updatePathPermission.default === true) {
            nextPermissions = nextPermissions.filter((row) =>
              normalizePermissionPath(row && row.path) !== targetPath
            );
          } else {
            const normalizedRow = {
              path: targetPath,
              perm: {
                read: data.updatePathPermission.perm && data.updatePathPermission.perm.read !== false,
                write: data.updatePathPermission.perm && data.updatePathPermission.perm.write !== false,
              },
            };

            let replaced = false;
            nextPermissions = nextPermissions.map((row) => {
              if (normalizePermissionPath(row.path) !== targetPath) return row;
              replaced = true;
              return normalizedRow;
            });
            if (!replaced) nextPermissions.push(normalizedRow);
          }
        }

        authRecord.pathPermissions = mergePathPermissionsWithDefaults(nextPermissions);
        await writeAuthRecord(userPaths, authRecord);
        return res.end(JSON.stringify({
          success: true,
          pathPermissions: authRecord.pathPermissions,
        }));
      }

      else if (data.updatePassword) {
        const authResult = await readAuthRecord(userPaths);
        if (!authResult) {
          return sendJson(res, 404, { error: 'User file not found' });
        }

        const authRecord = authResult.auth;
        if (typeof data.password !== 'string' || data.password !== authRecord.password) {
          return sendJson(res, 400, { error: 'incorrect password' });
        }
        if (data.newPassword.length < 3 || data.newPassword.length > 20) {
          return sendJson(res, 400, { error: 'new password must be between 3 and 20 characters' });
        }
        authRecord.password = String(data.newPassword || '');
        authRecord.authToken = '';
        authRecord.authTokenExpires = 0;
        const newToken = issueToken(authRecord);
        await writeAuthRecord(userPaths, authRecord);
        return res.end(JSON.stringify({ success: true, authToken: newToken }));
      }
      else if (data.checkPassword) {
        const authResult = await readAuthRecord(userPaths);
        if (!authResult) {
          return sendJson(res, 404, { error: 'User file not found' });
        }

        const authRecord = authResult.auth;
        if (typeof data.password !== 'string' || data.password !== authRecord.password) {
          return sendJson(res, 400, { error: 'incorrect password' });
        }

        return res.end(JSON.stringify({ success: true }));
      }
      else if (data.deleteAcc) {
        const authResult = await readAuthRecord(userPaths);
        if (!authResult) {
          return sendJson(res, 404, { error: 'User file not found' });
        }

        const authRecord = authResult.auth;
        if (typeof data.password !== 'string' || data.password !== authRecord.password) {
          return sendJson(res, 400, { error: 'incorrect password' });
        }

        const targetDir = userPaths.userDir;
        try {
          if (await pathExists(targetDir)) {
            await fs.promises.rm(targetDir, { recursive: true, force: true });
          }
          delete globalThis.userData[data.username];
          return res.end(JSON.stringify({ success: true }));
        } catch (e) {
          return sendJson(res, 500, { error: 'failed to remove account directory', details: String(e) });
        }
      }
    } catch (err) {
      console.error(err);
      responseContent = { error: 'Invalid JSON or server error' };
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(responseContent));
  });
}

module.exports = { handleZMCd };