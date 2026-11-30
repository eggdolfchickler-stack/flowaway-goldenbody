"use strict";

window.protectedGlobals.activeWebSockets = window.protectedGlobals.activeWebSockets || new Set();
window.protectedGlobals.serverErrorMsg = {
  413: "Storage Exceeded: free up space, if you think this is a mistake, use recalculate storage in file explorer",
  403: "Access denied: if you think this is a mistake, use perm readwrite in terminal to grant access",
  500: "Invalid Operation: usually because illegal processing of a file or folder, or a server-side error",
};
window.protectedGlobals.normalizeFsPath = function (path, {
  allowRoot = false
} = {}) {
  if (path == '/') return path;
  if (typeof path !== "string") {
    throw new TypeError("Path must be a string");
  }

  let p = path.replace(/\\/g, "/");

  // Remove leading slashes.
  p = p.replace(/^\/+/, "");

  // Remove "." / ".." components and repeated slashes.
  const parts = p
    .split("/")
    .filter(part =>
      part !== "" &&
      part !== "." &&
      part !== ".."
    );

  const result = parts.join("/");

  if (!result && !allowRoot) {
    throw new Error("No path");
  }

  return result;
};



console.log("runtimeCore.js loaded");
window.protectedGlobals.runtimeCoreUiStyles = document.createElement("style");
window.protectedGlobals.runtimeCoreUiStyles.textContent = `
  .session-expired-dialog {
    position: fixed;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    width: 420px;
    max-width: 90vw;
    background: var(--session-expired-bg, #fff);
    color: var(--session-expired-fg, #000);
    border-radius: 8px;
    box-shadow: 0 8px 30px rgba(0,0,0,0.3);
    z-index: 100002;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    padding: 12px;
  }
  .session-expired-button {
    border: 1px solid rgba(148, 163, 184, 0.35);
    border-radius: 6px;
    padding: 6px 10px;
    cursor: pointer;
    background: rgba(148, 163, 184, 0.12);
    color: inherit;
  }
  .session-expired-button.primary {
    background: rgba(59, 130, 246, 0.18);
    border-color: rgba(59, 130, 246, 0.4);
  }
  .session-expired-button.secondary {
    background: rgba(148, 163, 184, 0.12);
  }
  .session-expired-button.danger {
    background: rgba(220, 38, 38, 0.12);
    border-color: rgba(220, 38, 38, 0.28);
  }
  .session-expired-input {
    flex: 1;
    padding: 6px;
    border-radius: 6px;
    border: 1px solid rgba(148, 163, 184, 0.6);
    box-sizing: border-box;
    background: rgba(255,255,255,0.02);
    color: inherit;
  }
  .session-expired-close {
    border: none;
    background: transparent;
    cursor: pointer;
    width: 32px;
    height: 28px;
    padding: 0;
    display: grid;
    place-items: center;
    line-height: 0;
    font-size: 14px;
    color: inherit;
  }
`;
document.head.appendChild(window.protectedGlobals.runtimeCoreUiStyles);
delete window.protectedGlobals.runtimeCoreUiStyles;
window.protectedGlobals.WriteFolder = async function (relPath, options = {}) {
  const normalizedPath = window.protectedGlobals.normalizeFsPath(relPath, { allowRoot: true });
  const directions = [{ path: normalizedPath, addFolder: true }, { end: true }];
  const payload = { saveSnapshot: true, directions };
  const res = await window.protectedGlobals.filePost(payload);
  if (res.error) return { code: res.status, error: res.error, errorCode: res.errorCode }
  return res;
};
window.protectedGlobals.FolderExists = async function (relPath) {
  if (!relPath) return false;
  const normalizedPath = window.protectedGlobals.normalizeFsPath(relPath);
  const requestPath = normalizedPath;
  const res = await window.protectedGlobals.filePost({
    saveSnapshot: true,
    directions: [{ checkFolder: true, path: requestPath }],
  });
  if (res.error) return { code: res.status, error: res.error, errorCode: res.errorCode };
  return Boolean(res.result.checkFolder.exists);
};
window.protectedGlobals.FileExists = async function (relPath) {
  if (!relPath) return false;
  const normalizedPath = window.protectedGlobals.normalizeFsPath(relPath);
  const requestPath = normalizedPath;
  const res = await window.protectedGlobals.filePost({
    saveSnapshot: true,
    directions: [{ checkFile: true, path: requestPath }],
  });
  if (res.error) return { code: res.status, error: res.error, errorCode: res.errorCode };
  return Boolean(res.result.checkFile.exists);
};
window.protectedGlobals.ReadFile = async function (
  relPath,
  options = { text: true, buffer: false, direct: false, stream: false }
) {
  const normalizedPath = window.protectedGlobals.normalizeFsPath(relPath);

  const isBuffer = !!options.buffer;
  const isText = !!options.text;
  const isStream = !!options.stream;
  const modes = [isBuffer, isText, isStream].filter(Boolean).length;
  if (modes !== 1) {
    return {
      error: "Exactly one of options.text, options.buffer, or options.stream must be true",
      errorCode: "FS_INVALID_OPERATION",
    };
  }

  const headers = {
    "Content-Type": "application/json",
  };

  if (window.protectedGlobals.data.authToken) {
    headers.Authorization =
      "Bearer " + window.protectedGlobals.data.authToken;
  }

  const MAX_RETRIES = 8;
  let TIMEOUT_MS = 15000;
  let response;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
    TIMEOUT_MS = Math.min(TIMEOUT_MS * 2, 30000); // Exponential backoff for timeout, max 30 seconds
    try {
      response = await fetch(window.protectedGlobals.SERVER, {
        method: "POST",
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          username: window.protectedGlobals.getCurrentUsernameForRequests(),
          requestFile: true,
          requestFileName: normalizedPath,
        }),
      });

      clearTimeout(timeout);
      if (!response) return { error: "No response from server", errorCode: "FS_REQUEST_FAILED" };
      const retryable = response.status === 429 || (response.status >= 500 && response.status <= 599);
      if (!retryable || attempt === MAX_RETRIES) break;

      await new Promise((resolve) => setTimeout(resolve, Math.min(1000 * (2 ** (attempt - 1)), 8000)));
    } catch (err) {
      clearTimeout(timeout);

      if (attempt === MAX_RETRIES) {
        return { error: "Request failed after multiple attempts: " + String(err), errorCode: "FS_REQUEST_FAILED" };
      }

      await new Promise((resolve) => setTimeout(resolve, Math.min(1000 * (2 ** (attempt - 1)), 8000)));
      console.warn(
        `ReadFile attempt ${attempt} failed, retrying...`,
        err
      );
    }
  }

  if (response.status === 401) {
    const refilled = await window.protectedGlobals.showSessionExpiredDialog().catch(() => false);
    if (refilled) return await window.protectedGlobals.ReadFile(normalizedPath, options);
    return { error: "unauthorized", errorCode: "FS_UNAUTHORIZED", status: response.status };
  }

  const contentType = (
    response.headers.get("content-type") || ""
  ).toLowerCase();

  if (contentType.includes("application/json")) {
    const payload = await response.json();

    if (payload.missing) {
      return undefined;
    }

    return {
      error: window.protectedGlobals.serverErrorMsg[response.status] || payload.error || "unknown error",
      errorCode: payload.errorCode || "FS_UNKNOWN_ERROR",
      status: response.status,
    };
  }

  if (!response.ok) {
    return {
      error: window.protectedGlobals.serverErrorMsg[response.status] || response.error || "unknown error",
      errorCode: "FS_UNKNOWN_ERROR",
      status: response.status,
    };
  }

  const fileSize = Number(response.headers.get("content-length") || 0);

  let fileContent = null;
  if (isBuffer) {
    fileContent = await response.arrayBuffer();
  } else if (isText) {
    fileContent = await response.text();
  } else {
    fileContent = response.body;
  }

  if (options.direct) {
    return fileContent;
  }

  return {
    fileSize,
    fileContent,
  };
};
window.protectedGlobals.ReadFolder = async function (relPath, options = { detail: false, directoryDetail: false }) {
  const requestPath = window.protectedGlobals.normalizeFsPath(relPath, { allowRoot: true });
  let res = await window.protectedGlobals.filePost({
    requestFolder: true,
    requestFolderName: requestPath,
    detail: options.detail,
    directoryDetail: options.directoryDetail
  });
  if (res.error) return { code: res.status, error: res.error, errorCode: res.errorCode };
  return res.files;
};
window.protectedGlobals.WatchFile = function (relPath, callback, options = {}) {
  if (typeof callback !== "function") {
    return { error: "Callback must be a function", errorCode: "FS_INVALID_OPERATION", closed: true };
  }

  const normalizedPath = window.protectedGlobals.normalizeFsPath(relPath, { allowRoot: true });
  const reconnect = () => {
    try {
      setTimeout(() => {
        window.protectedGlobals.WatchFile(relPath, callback, options);
      }, 100);
    } catch (e) {}
  };

  const openSocket = () => {
    const serverUrl = new URL(window.protectedGlobals.SERVER);
    serverUrl.protocol = serverUrl.protocol === "https:" ? "wss:" : "ws:";
    serverUrl.pathname = "/ws/fswatch";
    serverUrl.search = new URLSearchParams({
      path: normalizedPath,
      recursive: String(!!(options && options.recursive)),
    }).toString();

    const authToken = window.protectedGlobals.data.authToken;
    const username = window.protectedGlobals.getCurrentUsernameForRequests();
    const ws = new WebSocket(serverUrl.toString(), [
      "auth",
      "user-" + username,
      "bearer-" + authToken,
    ]);
    window.protectedGlobals.activeWebSockets.add(ws);
    let heartbeatTimer = null;

    const startHeartbeat = () => {
      if (heartbeatTimer) return;
      heartbeatTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            type: "watch",
            event: "ping",
            path: normalizedPath,
            timestamp: Date.now(),
          }));
        }
      }, 3000);
    };

    ws.addEventListener("open", startHeartbeat);

    ws.addEventListener("message", (event) => {
      try {
        const payload = JSON.parse(event.data);
        callback(payload);
      } catch (err) {
        callback({ error: String(err), raw: event.data });
      }
    });

    ws.addEventListener("close", async (event) => {
      window.protectedGlobals.activeWebSockets.delete(ws);

      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }

      if (event.code === 1009) {
        try {
          await window.protectedGlobals.showSessionExpiredDialog();
          reconnect();
        } catch (e) {
          callback({
            error: "Session expired",
            code: event.code,
            closed: true,
          });
        }
        return;
      }

      callback({
        error: event.reason || `WebSocket closed (${event.code})`,
        code: event.code,
        reason: event.reason || "",
        closed: true,
      });
    });

    ws.addEventListener("error", () => {
      callback({ error: "WebSocket connection error" });
    });

    return ws;
  };

  return openSocket();
};
window.protectedGlobals.WatchFolder = window.protectedGlobals.WatchFile;
window.protectedGlobals.WriteFile = async function (
  relPath,
  contents,
  options = { replace: true, stream: false }
) {
  const normalizedPath = window.protectedGlobals.normalizeFsPath(relPath);
  const opt = { ...options };
  if (!opt.retrytimeout) {
    opt.retrytimeout = 3 * 60 * 1000; // default 3 minutes
  }

  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    const binaryString = String.fromCharCode(...bytes);
    return btoa(binaryString);
  }

  const replace =
    opt && typeof opt === "object"
      ? opt.replace !== false
      : opt !== false;

  // Convert the entire input to bytes first.
  let raw;

  if (!opt.stream) {
    if (contents instanceof ArrayBuffer) {
      raw = contents;
    } else if (ArrayBuffer.isView(contents)) {
      raw = contents.buffer.slice(
        contents.byteOffset,
        contents.byteOffset + contents.byteLength
      );
    }
    else if (
      typeof Blob !== "undefined" &&
      contents instanceof Blob
    ) {
      raw = await contents.arrayBuffer();
    } else if (contents == null) {
      raw = new ArrayBuffer(0);
    } else if (contents instanceof Uint8Array) {
      raw = contents;
    } else {
      raw = new TextEncoder().encode(String(contents));
    }
  } else {
    const tempres = new Response(contents);
    raw = await tempres.arrayBuffer();
  }

  const CHUNK_SIZE = 10 * 1024 * 1024; // 10 MB

  const baseHeaders = {
    "Content-Type": "application/octet-stream",
    "X-File-Action": "write",
    "X-File-Path": utf8ToBase64(normalizedPath),
    "X-Username": window.protectedGlobals.getCurrentUsernameForRequests(),
  };

  const maxAttempts = 15;
  async function sendChunk(chunk, chunkReplace) {
    const headers = {
      ...baseHeaders,
      "X-File-Replace": chunkReplace ? "true" : "false",
    };
    headers["Authorization"] = "Bearer " + window.protectedGlobals.data.authToken;
    let response;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const controller = new AbortController();

      const timeout = setTimeout(
        () => {
          controller.abort();
          opt.retrytimeout = Math.min(opt.retrytimeout * 2, 600000); // Exponential backoff for timeout, max 10 minutes
        },
        opt.retrytimeout
      );

      try {
        response = await fetch(window.protectedGlobals.SERVER, {
          method: "POST",
          headers,
          body: new Blob([chunk]), // a hack to make the server send all of it
          signal: controller.signal,
        });

        clearTimeout(timeout);

        // 429 is retryable, but 5xx responses are not retried for writes.
        if (response.status !== 429 || attempt === maxAttempts) break;

        await new Promise((resolve) => setTimeout(resolve, Math.min(1000 * (2 ** (attempt - 1)), 8000)));
      } catch (err) {
        clearTimeout(timeout);

        // Only retry timed-out requests.
        const timedOut = err.name === "AbortError";

        if (!timedOut || attempt === maxAttempts) {
          return { error: timedOut ? "Request timed out" : String(err), errorCode: "FS_REQUEST_FAILED" };
        }

        await new Promise((resolve) => setTimeout(resolve, Math.min(1000 * (2 ** (attempt - 1)), 8000)));
      }
    }

    let body = {};

    try {
      body = await response.json();
    } catch {}

    if (!body || typeof body !== "object") {
      body = {};
    }
    if (!response.ok && response.status !== 401) {
      body.status = response.status;
      body.error = window.protectedGlobals.serverErrorMsg[response.status] ||  body.error || 'invalid';
      body.error == window.protectedGlobals.serverErrorMsg[response.status] ? alert(body.error) : null;
    }

    if (
      response.status === 401 &&
      !window.protectedGlobals.firstlogin
    ) {
      const refilled = await window.protectedGlobals.showSessionExpiredDialog().catch(() => false);
      if (refilled) return await sendChunk(chunk, chunkReplace);
      return { error: "unauthorized", errorCode: "FS_UNAUTHORIZED", status: response.status };
    }
    return {
      response,
      body,
    };
  }

  // Always send at least one request, including for an empty file.
  const totalChunks = Math.max(
    1,
    Math.ceil(raw.byteLength / CHUNK_SIZE)
  );

  let lastResult = {};

  for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
    const start = chunkIndex * CHUNK_SIZE;
    const end = Math.min(start + CHUNK_SIZE, raw.byteLength);

    const chunk = raw.slice(start, end);

    // The first chunk honors the caller's replace option.
    // All later chunks must append to the existing file.
    const chunkReplace =
      chunkIndex === 0 ? replace : false;

    lastResult = await sendChunk(chunk, chunkReplace);

    // If the server returned an error status or a success=false payload, stop immediately.
    if (!lastResult.response || !lastResult.response.ok || lastResult.body?.success === false) {
      return lastResult.body || { error: "Request failed" };
    }
  }

  return lastResult.body || { success: true };
};
window.protectedGlobals.DeleteFile = async function (relPath, options = { permanent: false }) {
  const normalizedPath = window.protectedGlobals.normalizeFsPath(relPath);
  let directions;
  if (!!options.permanent) {
    directions = [{ permanentDelete: true, path: normalizedPath }, { end: true }];
  } else {
    directions = [{ delete: true, path: normalizedPath }, { end: true }];
  }
  return await window.protectedGlobals.filePost({ saveSnapshot: true, directions });
};
window.protectedGlobals.DeleteFolder = window.protectedGlobals.DeleteFile;
window.protectedGlobals.RenameFile = async function (relPath, newName) {
  const normalizedPath = window.protectedGlobals.normalizeFsPath(relPath);
  const normalizedNewName = window.protectedGlobals.normalizeFsPath(newName);
  const directions = [
    { rename: true, path: normalizedPath, newName: normalizedNewName },
    { end: true },
  ];
  return await window.protectedGlobals.filePost({ saveSnapshot: true, directions });
};

window.protectedGlobals.RenameFolder = async function (relPath, newName) {
  const normalizedPath = window.protectedGlobals.normalizeFsPath(relPath, { allowRoot: true });
  const normalizedNewName = window.protectedGlobals.normalizeFsPath(newName);
  const directions = [
    { renameFolder: true, path: normalizedPath, newName: normalizedNewName },
    { end: true },
  ];
  return await window.protectedGlobals.filePost({ saveSnapshot: true, directions });
};

window.protectedGlobals.PasteFile = async function (destinationRelPath, clipboard, options = { move: false }) {
  const normalizedPath = window.protectedGlobals.normalizeFsPath(destinationRelPath, { allowRoot: true });
  const entry = clipboard;

  let lastResult = null;
  entry.path = window.protectedGlobals.normalizeFsPath(entry.path, { allowRoot: true });
  const directions = [
    { paste: true, path: normalizedPath, clipboard: entry },
    { end: true },
  ];
  lastResult = await window.protectedGlobals.filePost({ saveSnapshot: true, directions, move: !!options.move });
  // If any operation returns an error, stop and return that result.
  if (!lastResult || lastResult.error) return lastResult;
  return lastResult;
};

window.protectedGlobals.PasteFolder = window.protectedGlobals.PasteFile;

// Helper function to extract auth token from response
window.protectedGlobals.extractAuthTokenFromResponse = function (body) {
  if (body && (body.authToken || body.token)) {
    window.protectedGlobals.data.authToken = body.authToken || body.token;
  }
}

// auth related stuff
window.protectedGlobals.zmcdpost = async function (data) {
  const headers = { 'Content-Type': 'application/json' };
  if (window.protectedGlobals.data.authToken) headers['Authorization'] = 'Bearer ' + window.protectedGlobals.data.authToken;
  var res = await fetch(window.protectedGlobals.zmcdserver, {
      method: 'POST',
      headers,
      body: JSON.stringify({
          username: window.protectedGlobals.getCurrentUsernameForRequests(),
          ...data
      })
  });
  let body = await res.json();
  window.protectedGlobals.extractAuthTokenFromResponse(body);
  var zmcdErrorMessage = body && body.error ? String(body.error) : "";
  if (res.status === 403 || /denied/i.test(zmcdErrorMessage)) {
    alert(zmcdErrorMessage || "Access denied.");
  }
  if (res.status === 404 && /unauthorized/i.test(zmcdErrorMessage)) {
    window.protectedGlobals.showSessionExpiredDialog();
  }
  return body;
}
window.protectedGlobals._sessionExpiredPromiseQueue = window.protectedGlobals._sessionExpiredPromiseQueue || [];
window.protectedGlobals._sessionExpiredDialogOpen = window.protectedGlobals._sessionExpiredDialogOpen || false;
window.protectedGlobals.showSessionExpiredDialog = function () {
  // Return a promise that resolves true when a session refill occurs,
  // or rejects when the user cancels / chooses Sign In Again.
  if (window.protectedGlobals._sessionExpiredDialogOpen) {
    return new Promise((resolve, reject) => {
      window.protectedGlobals._sessionExpiredPromiseQueue.push({ resolve, reject });
    });
  }

  window.protectedGlobals._sessionExpiredDialogOpen = true;

  const dlg = document.createElement("div");
  dlg.id = "session-expired-dialog";
  dlg.className = "session-expired-dialog";
  dlg.style.setProperty("--session-expired-bg", window.protectedGlobals.data.dark ? "#222" : "#fff");
  dlg.style.setProperty("--session-expired-fg", window.protectedGlobals.data.dark ? "#fff" : "#000");
  Object.assign(dlg.style, {
    background: window.protectedGlobals.data.dark ? "#222" : "#fff",
    color: window.protectedGlobals.data.dark ? "#fff" : "#000",
  });

  const header = document.createElement("div");
  header.style.display = "flex";
  header.style.alignItems = "center";
  header.style.justifyContent = "space-between";

  const htitle = document.createElement("div");
  htitle.textContent = "Session Expired";
  htitle.style.fontWeight = "600";

  const closeX = document.createElement("button");
  closeX.className = "session-expired-close";
  closeX.setAttribute("aria-label", "Close dialog");
  closeX.innerHTML = window.protectedGlobals.windowControlSvgs.close;
  Object.assign(closeX.style, {
    border: "none",
    background: "transparent",
    cursor: "pointer",
    width: "32px",
    height: "28px",
    padding: "0",
    display: "grid",
    placeItems: "center",
    lineHeight: "0",
    fontSize: "14px",
  });

  header.append(htitle);
  header.append(closeX);
  dlg.appendChild(header);

  const content = document.createElement("div");
  content.style.padding = "8px 0";
  content.style.fontSize = "13px";
  content.style.flex = "1";
  content.textContent =
    "Your session has expired. Refill using your current session token, or sign in again if needed.";
  dlg.appendChild(content);

  const status = document.createElement("div");
  status.style.fontSize = "12px";
  status.style.minHeight = "16px";
  status.style.marginBottom = "8px";
  dlg.appendChild(status);

  // Password input for password-based refill
  const pwdRow = document.createElement("div");
  pwdRow.style.display = "flex";
  pwdRow.style.gap = "8px";
  pwdRow.style.alignItems = "center";
  pwdRow.style.marginBottom = "8px";

  const pwdInput = document.createElement("input");
  pwdInput.className = "session-expired-input";
  pwdInput.type = "password";
  pwdInput.placeholder = "Account password";
  Object.assign(pwdInput.style, {
    flex: "1",
    padding: "6px",
    borderRadius: "6px",
    border: "1px solid #ccc",
    boxSizing: "border-box",
  });

  pwdRow.appendChild(pwdInput);
  dlg.appendChild(pwdRow);

  const btnRow = document.createElement("div");
  btnRow.style.display = "flex";
  btnRow.style.justifyContent = "flex-end";
  btnRow.style.gap = "8px";

  const reloadBtn = document.createElement("button");
  reloadBtn.className = "session-expired-button primary";
  reloadBtn.textContent = "Sign In Again";
  reloadBtn.style.padding = "6px 10px";

  const refillBtn = document.createElement("button");
  refillBtn.className = "session-expired-button secondary";
  refillBtn.textContent = "Refill Session";
  refillBtn.style.padding = "6px 10px";

  const closeBtn = document.createElement("button");
  closeBtn.className = "session-expired-button danger";
  closeBtn.textContent = "Close";
  closeBtn.style.padding = "6px 10px";

  btnRow.append(closeBtn, refillBtn, reloadBtn);
  dlg.appendChild(btnRow);

  function rejectAll(reason) {
    try {
      (window.protectedGlobals._sessionExpiredPromiseQueue || []).forEach((p) => {
        try { p.reject(reason); } catch (e) {}
      });
    } finally {
      window.protectedGlobals._sessionExpiredPromiseQueue = [];
    }
  }

  function resolveAll(value) {
    try {
      (window.protectedGlobals._sessionExpiredPromiseQueue || []).forEach((p) => {
        try { p.resolve(value); } catch (e) {}
      });
    } finally {
      window.protectedGlobals._sessionExpiredPromiseQueue = [];
    }
  }

  const cleanupAndReject = (reason) => {
    if (dlg && dlg.remove) dlg.remove();
    window.protectedGlobals._sessionExpiredDialogOpen = false;
    rejectAll(reason || new Error('Session refill canceled'));
  };

  const cleanupAndResolve = (value) => {
    if (dlg && dlg.remove) dlg.remove();
    window.protectedGlobals._sessionExpiredDialogOpen = false;
    resolveAll(value === undefined ? true : value);
  };

  closeX.addEventListener("click", () => cleanupAndReject(new Error('User closed dialog')));
  closeBtn.addEventListener("click", () => cleanupAndReject(new Error('User closed dialog')));
  refillBtn.addEventListener("click", async () => {
    // When user clicks refill, don't attempt token-based refill automatically.
    // Instead prompt for password and only send a password-based refill when provided.
    const uname = (function () {
      return window.protectedGlobals.getCurrentUsernameForRequests();
    })();

    if (!uname) {
      status.textContent = "No username available. Sign in again.";
      status.style.color = "red";
      return;
    }

    const password = (pwdInput && typeof pwdInput.value === 'string') ? pwdInput.value : '';

    // If no password provided yet, focus the input and ask the user to enter it.
    if (!password) {
      status.textContent =         "Enter your account password above and click Refill to submit.";
      status.style.color = "#c66";
      pwdInput.focus();
      return;
    }

    // Now send password-based refill request (do not rely on existing session token)
    refillBtn.disabled = true;
    refillBtn.textContent = "Refilling...";
    status.textContent = "";

    try {
      const res = await fetch(window.protectedGlobals.zmcdserver, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({           refillSession: true,           username: uname,           password         }),
      });

      let body = await res.json();

      if (!res.ok) {
        const serverMsg =           (body && body.error) || body || res.statusText || 'unknown error';
        status.textContent = `Session refill failed: ${serverMsg} (HTTP ${res.status})`;
        status.style.color = 'red';
        console.error('Refill failed:', res.status, body);
        refillBtn.disabled = false;
        refillBtn.textContent = 'Refill Session';
        return;
      }

      if (!body || !body.success || !body.authToken) {
        const serverMsg = (body && body.error) || 'Invalid server response';
        status.textContent = `Session refill failed: ${serverMsg}`;
        status.style.color = 'red';
        console.error('Refill unexpected response:', body);
        refillBtn.disabled = false;
        refillBtn.textContent = 'Refill Session';
        return;
      }

      window.protectedGlobals.data.authToken = body.authToken;
      status.textContent = 'Session refilled. You can continue.';
      status.style.color = 'green';
      // resolve queued promises and then remove dialog
      cleanupAndResolve(true);
      return;
    } finally {
      refillBtn.disabled = false;
      refillBtn.textContent = 'Refill Session';
    }
  });
  reloadBtn.addEventListener("click", () => {
    // User chose to sign in again: reject pending promises and trigger rebuild
    window.protectedGlobals.rebuildhandler();
    cleanupAndReject(new Error('User chose to sign in again'));
  });

  document.body.appendChild(dlg);

  // Return a promise for this caller and add to queue so multiple callers
  // all get notified when a refill or cancel happens.
  const p = new Promise((resolve, reject) => {
    window.protectedGlobals._sessionExpiredPromiseQueue.push({ resolve, reject });
  });

  // Also listen for dialog removal via external means (safety): if removed,
  // reject remaining promises.
  const observer = new MutationObserver(() => {
    if (!document.body.contains(dlg)) {
      observer.disconnect();
      if (window.protectedGlobals._sessionExpiredDialogOpen) {
        window.protectedGlobals._sessionExpiredDialogOpen = false;
        rejectAll(new Error('Session dialog removed'));
      }
    }
  });
  observer.observe(document.body, { childList: true });

  return p;
};

window.protectedGlobals.getCurrentUsernameForRequests = function getCurrentUsernameForRequests() {
  return window.protectedGlobals.data.username;
};

window.protectedGlobals.filePost = async function (data) {
  const headers = { "Content-Type": "application/json" };
  if (window.protectedGlobals.data.authToken)
    headers["Authorization"] = "Bearer " + window.protectedGlobals.data.authToken;

  const MAX_RETRIES = 8;
  let TIMEOUT_MS = 5000;
  let res = null;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
    TIMEOUT_MS = Math.min(TIMEOUT_MS * 2, 30000); // Exponential backoff for timeout, max 30 seconds
    try {
      res = await fetch(window.protectedGlobals.SERVER, {
        method: "POST",
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          username: window.protectedGlobals.getCurrentUsernameForRequests(),
          ...data,
        }),
      });
      clearTimeout(timeout);

      const retryable = res.status === 429 || (res.status >= 500 && res.status <= 599);
      if (!retryable || attempt === MAX_RETRIES) break;

      await new Promise((resolve) => setTimeout(resolve, Math.min(1000 * (2 ** (attempt - 1)), 8000)));
    } catch (err) {
      clearTimeout(timeout);

      if (attempt === MAX_RETRIES) {
        return { error: "Request failed after multiple attempts: " + String(err), errorCode: "FS_REQUEST_FAILED" };
      }

      await new Promise((resolve) => setTimeout(resolve, Math.min(1000 * (2 ** (attempt - 1)), 8000)));
      console.warn(`filePost attempt ${attempt} failed, retrying...`, err);
    }
  }

  if (!res) {
    return { error: "Request failed after multiple attempts", errorCode: "FS_REQUEST_FAILED" };
  }

  let body = {};
  try {
    body = await res.json();
  } catch (err) {
    body = {};
  }
  body.status = res.status;
  window.protectedGlobals.extractAuthTokenFromResponse(body);
  if (!res.ok && !(res.status === 401)) {
    body.error = body.error || window.protectedGlobals.serverErrorMsg[res.status] || "invalid";
    window.protectedGlobals.serverErrorMsg[res.status] ? alert(window.protectedGlobals.serverErrorMsg[res.status]) : null;
  }
  if (res.status === 401 && !window.protectedGlobals.firstlogin) {
    const refilled = await window.protectedGlobals.showSessionExpiredDialog().catch(() => false);
    if (refilled) return await window.protectedGlobals.filePost(data);
    return { status: res.status, error: "unauthorized", errorCode: "FS_UNAUTHORIZED" };
  }
  window.protectedGlobals.firstlogin = false;
  return body;
};

// quota api
(() => {
  async function quotaRequest(endpoint, method) {
    let endpointUrl;
    try {
      endpointUrl = new URL(window.protectedGlobals.SERVER, window.location.href);
      const endpointPath = endpointUrl.pathname.replace(/\/fetchfiles\/?$/, `/${endpoint}`);
      if (endpointPath === endpointUrl.pathname) {
        return { error: "Filesystem server URL is not configured", errorCode: "FS_INVALID_OPERATION" };
      }
      endpointUrl.pathname = endpointPath;
      endpointUrl.search = "";
      endpointUrl.hash = "";
    } catch (err) {
      return { error: "Could not resolve quota endpoint URL", errorCode: "FS_INVALID_OPERATION" };
    }

    const headers = { "X-Username": window.protectedGlobals.getCurrentUsernameForRequests() };
    if (window.protectedGlobals.data.authToken) {
      headers.Authorization = "Bearer " + window.protectedGlobals.data.authToken;
    }

    const MAX_RETRIES = 3;
    let timeoutMs = 5000;
    let response;

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);
      timeoutMs = Math.min(timeoutMs * 2, 30000);

      try {
        response = await fetch(endpointUrl.toString(), {
          method,
          headers,
          signal: controller.signal,
        });
        clearTimeout(timeout);

        const retryable = response.status === 429 || (response.status >= 500 && response.status <= 599);
        if (!retryable || attempt === MAX_RETRIES) break;
        await new Promise((resolve) => setTimeout(resolve, Math.min(1000 * (2 ** (attempt - 1)), 8000)));
      } catch (err) {
        clearTimeout(timeout);
        if (attempt === MAX_RETRIES) {
          return { error: "Quota request failed after multiple attempts: " + String(err), errorCode: "FS_REQUEST_FAILED" };
        }
        await new Promise((resolve) => setTimeout(resolve, Math.min(1000 * (2 ** (attempt - 1)), 8000)));
      }
    }

    if (!response) {
      return { error: "Quota request failed after multiple attempts", errorCode: "FS_REQUEST_FAILED" };
    }

    let body;
    try {
      body = await response.json();
    } catch {
      body = {};
    }
    if (!body || typeof body !== "object") body = {};
    body.status = response.status;

    if (response.status === 401) {
      const refilled = await window.protectedGlobals.showSessionExpiredDialog().catch(() => false);
      if (refilled) return await quotaRequest(endpoint, method);
      return { status: 401, error: "unauthorized", errorCode: "FS_UNAUTHORIZED" };
    }

    if (!response.ok) {
      return {
        ...body,
        status: response.status,
        error: body.error || window.protectedGlobals.serverErrorMsg[response.status] || "Quota request failed",
        errorCode: body.errorCode || "FS_UNKNOWN_ERROR",
      };
    }

    return body;
  }

  window.protectedGlobals.getUserStorageUsage = function () {
    return quotaRequest("getUserStorageUsage", "GET");
  };
  window.protectedGlobals.repairQuotaCache = function () {
    return quotaRequest("repairQuotaCache", "POST");
  };
})();

window.protectedGlobals.posttaskbuttons = async function posttaskbuttons(data) {
  return await window.protectedGlobals.persistUserProfilePatch({ taskbuttons: data });
};
window.protectedGlobals.downloadPost = async function downloadPost(data) {
  if (data.filename.length > 100) {
    data.filename = data.filename.substring(0, 100) + data.filename.split(".").slice(-1);
    if (data.filename.length > 130) {
      data.filename = "downloaded_file.nametoolong";
    }
  }
  var res = await fetch(window.protectedGlobals.downloadserver, {
    method: "POST",
    headers: (function () {
      const h = { "Content-Type": "application/json" };
      if (window.protectedGlobals.data.authToken)
        h["Authorization"] = "Bearer " + window.protectedGlobals.data.authToken;
      return h;
    })(),
    body: JSON.stringify({
      username: window.protectedGlobals.getCurrentUsernameForRequests(),
      data: data,
      edittaskbuttons: true,
    }),
  });
  let body = await res.json();
  window.protectedGlobals.extractAuthTokenFromResponse(body);
  if (res.status === 200) {
    alert("Download successful! Filename: " + data.filename + ". Check your downloads folder.");
  }
  else if (res.status === 401) {
    const refilled = await window.protectedGlobals.showSessionExpiredDialog().catch(() => false);
    if (refilled) return await window.protectedGlobals.downloadPost(data);
    return { error: "unauthorized" };
  }
  else {
    alert("Download failed: " + body?.error || "Unknown error");
  }
  return body;
};








// import scripts
window.protectedGlobals.delay = ms => new Promise(resolve => setTimeout(resolve, ms));

window.tmpGlobals = {};
window.tmpGlobals.coreScriptUrls = [
  "/systemfiles/runtime/core/untrustedAppsIframeBg.js",
  "systemfiles/runtime/helpers/miscFunctionsAndVariables.js",
  "systemfiles/runtime/helpers/appHelperFunctions.js",
  "systemfiles/runtime/core/runtimeWindowSystem.js",
  "systemfiles/runtime/core/processes.js",
  "systemfiles/runtime/core/appLoader.js",
  "systemfiles/runtime/helpers/initapptools.js",
  "systemfiles/runtime/core/startMenu.js",
  "systemfiles/runtime/core/goldenbody.js"
];
window.tmpGlobals.coreESMUrls = [
  "systemfiles/runtime/helpers/screenshot-esm.js",
  "systemfiles/runtime/core/screenshot-esm.js"
];
window.tmpGlobals.scriptContents = [];
window.tmpGlobals.loadCoreScriptsSequentially = async function() {
  const urls = Array.isArray(window.tmpGlobals.coreScriptUrls) ? window.tmpGlobals.coreScriptUrls.slice() : [];
  const reads = urls.map((u) => window.protectedGlobals.ReadFile(u, { text: true, direct: true }).catch(() => null));
  const results = await Promise.all(reads);
  window.tmpGlobals.scriptContents = [];
  for (let i = 0; i < results.length; i++) {
    const f = results[i];
    if (typeof f !== "string") continue;
    const script = document.createElement("script");
    script.type = "text/javascript";
    script.textContent = f;
    window.tmpGlobals.scriptContents.push(script);
  }
};

// Load core scripts sequentially by injecting script elements (avoids eval).
(async function() {
await window.tmpGlobals.loadCoreScriptsSequentially();
for (const script of window.tmpGlobals.scriptContents) {
    document.head.appendChild(script);
}
})();
// import ESM scripts
(async function() {
  const urls = Array.isArray(window.tmpGlobals.coreESMUrls) ? window.tmpGlobals.coreESMUrls.slice() : [];
  if (urls.length === 0) return;

  // Read first ESM file first (it provides the object URL used by others), then read the rest in parallel.
  const firstRaw = await window.protectedGlobals.ReadFile(urls[0], { text: true, direct: true }).catch(() => null);
  let firstObjectUrl = '';
  if (typeof firstRaw === 'string') {
    const firstURL = window.URL.createObjectURL(new Blob([firstRaw], { type: 'text/javascript' }));
    firstObjectUrl = firstURL;
    const firstScript = document.createElement('script');
    firstScript.type = 'module';
    firstScript.src = firstURL;
    document.head.appendChild(firstScript);
  }

  const restUrls = urls.slice(1);
  const restReads = restUrls.map((u) => window.protectedGlobals.ReadFile(u, { text: true, direct: true }).catch(() => null));
  const restResults = await Promise.all(restReads);
  for (let i = 0; i < restResults.length; i++) {
    let f = restResults[i];
    if (typeof f !== 'string') continue;
    if (firstObjectUrl) {
      let replaceStart = f.indexOf('<') - 1;
      let replaceEnd = f.indexOf('>', replaceStart) + 1;
      if (replaceStart !== -2 && replaceEnd !== 0) {
        let importPath = f.substring(replaceStart + 1, replaceEnd);
        if (importPath.startsWith('/')) {
          importPath = importPath.substring(1);
        }
        const newImportPath = firstObjectUrl;
        f = f.substring(0, replaceStart + 1) + newImportPath + f.substring(replaceEnd);
      }
    }
    const script = document.createElement('script');
    script.type = 'module';
    const URL = window.URL.createObjectURL(new Blob([f], { type: 'text/javascript' }));
    script.src = URL;
    document.head.appendChild(script);
  }

})();
// if u wanna keep it just remove the next line
delete window.tmpGlobals.coreScriptUrls;



// this is not required, just a image
document.documentElement.style.height = "100%";

document.body.style.margin = "0";
document.body.style.height = "100vh";
window.protectedGlobals.refreshBackground = async function refreshBackground(backgroundBuffer) {
    if (!backgroundBuffer) {
      backgroundBuffer = await window.protectedGlobals.ReadFile("/systemfiles/background/background.png", { buffer: true, direct: true });
    }
  if (!backgroundBuffer) {
      backgroundBuffer = await window.protectedGlobals.ReadFile("/systemfiles/background/origbackground.png", { buffer: true, direct: true });
  }
  if (window.protectedGlobals._desktopBackgroundObjectUrl) {
    URL.revokeObjectURL(window.protectedGlobals._desktopBackgroundObjectUrl);
    delete window.protectedGlobals._desktopBackgroundObjectUrl;
  }

  if (backgroundBuffer instanceof ArrayBuffer) {
    const blob = new Blob([backgroundBuffer], { type: "image/png" });
    const url = URL.createObjectURL(blob);
    window.protectedGlobals._desktopBackgroundObjectUrl = url;
    document.body.style.backgroundImage = `url(${url})`;
  } else {
    document.body.style.backgroundImage = "";
  }
};
window.protectedGlobals.changeBackground = async function () {
  try {
    const selectedPath = await window.protectedGlobals.pickFile({ accept: "file", startPath: "/" }).catch((e) => {
      console.error("Failed to open background picker", e);
      alert("Failed to open background picker.");
      return null;
    });
    if (!selectedPath) {
      alert("No image selected.");
      return false;
    }
    alert("Changing background...");
    const backgroundBuffer = await window.protectedGlobals.ReadFile(selectedPath, { buffer: true, direct: true });
    if (!backgroundBuffer) {
      alert("Could not read the selected image.");
      return false;
    }

    await window.protectedGlobals.DeleteFile("systemfiles/background/background.png").catch(() => {});
    await window.protectedGlobals.WriteFile("systemfiles/background/background.png", backgroundBuffer, { replace: true });
    await window.protectedGlobals.refreshBackground(backgroundBuffer);
    alert("Background updated.");
    return true;
  } catch (e) {
    console.error("Failed to change background", e);
    alert("Failed to change background.");
    return false;
  }
};
window.protectedGlobals.resetBackground = async function () {
  try {
    await window.protectedGlobals.DeleteFile("systemfiles/background/background.png").catch(() => {});
    await window.protectedGlobals.refreshBackground();
    alert("Background reset.");
    return true;
  } catch (e) {
    console.error("Failed to reset background", e);
    alert("Failed to reset background.");
    return false;
  }
};
window.protectedGlobals.refreshBackground();
document.body.style.backgroundSize = "cover";
document.body.style.backgroundPosition = "center";
document.body.style.backgroundRepeat = "no-repeat";




// Scroll lock - ensure single binding
window.protectedGlobals.systemAPIs = window.protectedGlobals.systemAPIs || {};
if (window.protectedGlobals.systemAPIs.onScroll)
  window.removeEventListener("scroll", window.protectedGlobals.systemAPIs.onScroll);
window.protectedGlobals.systemAPIs.onScroll = () => {
  window.scrollTo(window.protectedGlobals.savedScrollX, window.protectedGlobals.savedScrollY);
};
window.addEventListener("scroll", window.protectedGlobals.systemAPIs.onScroll);

window.protectedGlobals.savedScrollX = window.scrollX;
window.protectedGlobals.savedScrollY = window.scrollY;

// body restrictions
window.protectedGlobals.bodyStyle = document.createElement("style");
window.protectedGlobals.bodyStyle.textContent = 
`
body {
  overflow: hidden;
}
body.wait-cursor,
body.wait-cursor *:not(.app-window-root, .app-window-root *) {
  cursor: progress;
}
`;
document.body.appendChild(window.protectedGlobals.bodyStyle);
// Desktop background context menu
window.protectedGlobals.showBackgroundContextMenu = function (x, y) {
  let menu = document.getElementById("desktop-background-context-menu");
  if (menu) menu.remove();

  menu = document.createElement("div");
  menu.id = "desktop-background-context-menu";
  Object.assign(menu.style, {
    position: "fixed",
    left: x + "px",
    top: y + "px",
    zIndex: 100002,
    minWidth: "180px",
    padding: "6px",
    borderRadius: "8px",
    background: window.protectedGlobals.data.dark ? "#1a1a1a" : "#ffffff",
    color: window.protectedGlobals.data.dark ? "#ffffff" : "#111111",
    border: window.protectedGlobals.data.dark ? "1px solid rgba(255,255,255,0.12)" : "1px solid rgba(0,0,0,0.12)",
    boxShadow: "0 10px 24px rgba(0,0,0,0.25)",
    fontFamily: "system-ui, -apple-system, sans-serif",
    fontSize: "13px",
  });

  const addItem = (label, handler) => {
    const row = document.createElement("div");
    row.textContent = label;
    Object.assign(row.style, {
      padding: "8px 10px",
      borderRadius: "6px",
      cursor: "pointer",
    });
    row.onmouseenter = () => {
      row.style.background = window.protectedGlobals.data.dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.05)";
    };
    row.onmouseleave = () => {
      row.style.background = "transparent";
    };
    row.onclick = async () => {
      menu.remove();
      if (handler) await handler();
    };
    menu.appendChild(row);
  };

  addItem("Change background", async () => {
    await window.protectedGlobals.changeBackground();
  });

  addItem("Reset background", async () => {
    alert("Resetting background...");
    await window.protectedGlobals.resetBackground();
  });

  document.body.appendChild(menu);
};

window.addEventListener("contextmenu", (e) => {
  if (e.target !== document.body) {
    return;
  }
  const interactiveTarget = e.target && e.target.closest && e.target.closest("input, textarea, select, button, a, [contenteditable='true'], .app-window-root, .taskbar");
  if (interactiveTarget) return;
  if (e.target && e.target !== document.body && e.target !== document.documentElement && !document.body.contains(e.target)) {
    return;
  }
  e.preventDefault();
  window.protectedGlobals.showBackgroundContextMenu(e.clientX, e.clientY);
});

document.addEventListener("click", () => {
  const menu = document.getElementById("desktop-background-context-menu");
  if (menu) menu.remove();
}, true);

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    const menu = document.getElementById("desktop-background-context-menu");
    if (menu) menu.remove();
  }
});

// prevent apps from doing window.top.location.reload()
  window.addEventListener(
    "beforeunload",
    (e) => e.preventDefault()
  );


window.protectedGlobals.deleteApp = async function (obj, cleanupOnly = false) {
  if (!obj) return;
  if (!cleanupOnly) {
    const result = await window.protectedGlobals.DeleteFolder(`/systemfiles/runtime/apps/${obj.folderName}`);
    if (!result.success) alert("App folder not found: " + obj.folderName + ". A common reason is you renamed the folder manually. Please delete again after restarting the system.");
    await window.protectedGlobals.removeShortcutsForApp(obj.id).catch(() => {});
    delete window.protectedGlobals.appPerms[obj.id];
    window.protectedGlobals.saveAppPermissions();
  }
  for (const element of window.protectedGlobals.apps) {
    if (element.id == obj.id) {
      try {
        window[element.globalVarObjectString][element.allAppArrayString][0].closeAll();
      } catch {
        // no instance of the app is running, so nothing to close
      }
      if (!cleanupOnly) {
        const pinnedIndex = window.protectedGlobals._startMenuConfig.pinnedApps.indexOf(element.id);
        if (pinnedIndex !== -1) window.protectedGlobals._startMenuConfig.pinnedApps.splice(pinnedIndex, 1);
        const recentIndex = window.protectedGlobals._startMenuConfig.recents.indexOf(element.id);
        if (recentIndex !== -1) window.protectedGlobals._startMenuConfig.recents.splice(recentIndex, 1);
        window.protectedGlobals.saveStartMenuConfig();
      }
      [...window.protectedGlobals.taskbuttonsContainer.querySelectorAll("button")].forEach(b => {
        if (b.dataset.appId === element.id && (b.dataset.pinned !== 'true' || !cleanupOnly)) b.remove();
        else if (b.dataset.appId === element.id && b.dataset.pinned === 'true' && cleanupOnly) {
          b.classList.remove('task-active', 'task-open');
          b.classList.add('task-closed');
        }
      });
      window.protectedGlobals.taskbuttons = [...window.protectedGlobals.taskbuttonsContainer.querySelectorAll("button")];
      window.protectedGlobals.saveTaskButtons();
      const knownAppIdIndex = window.protectedGlobals.knownAppStuff.knownAppId.indexOf(element.id);
      if (knownAppIdIndex !== -1) window.protectedGlobals.knownAppStuff.knownAppId.splice(knownAppIdIndex, 1);
      const knownAppGlobalsIndex = window.protectedGlobals.knownAppStuff.knownAppGlobals.indexOf(element.globalVarObjectString);
      if (knownAppGlobalsIndex !== -1) window.protectedGlobals.knownAppStuff.knownAppGlobals.splice(knownAppGlobalsIndex, 1);
      const knownAppFuncsIndex = window.protectedGlobals.knownAppStuff.knownAppFuncs.indexOf(element.functionName);
      if (knownAppFuncsIndex !== -1) window.protectedGlobals.knownAppStuff.knownAppFuncs.splice(knownAppFuncsIndex, 1);
      window.protectedGlobals.renderAppsGrid();
      window.protectedGlobals.persistUserProfilePatch({ taskbuttons: window.protectedGlobals.data.taskbuttons });
      delete window[element.globalVarObjectString];
      delete window[element.functionName];
      try { window.protectedGlobals.workers[element.id]?.terminate(); }
      catch {
        // this app have no worker, so nothing to terminate
      }
      window.protectedGlobals.apps.splice(window.protectedGlobals.apps.indexOf(element), 1);
    }
  }
};

window.protectedGlobals.forceStopApp = async function (obj) {
  if (!obj) return;
  for (const element of window.protectedGlobals.apps) {
    if (element.id == obj.id) {
        window[element.globalVarObjectString][element.allAppArrayString][0].closeAll();
    }
  }
};

window.protectedGlobals.installApp = async function (folderName, options = {}) {
  const installOptions = { ...options };

  if (installOptions.update) {
    const targetApp = window.protectedGlobals.apps.find((a) => a.folderName === folderName);
    if (targetApp) {
      await window.protectedGlobals.deleteApp(targetApp, true);
    }
  }

  const appFolders = await window.protectedGlobals.ReadFolder("/systemfiles/runtime/apps").catch(() => []);
  for (const f of appFolders) {
    if (f === folderName) {
      const appData = await window.protectedGlobals.extractAppData(f);
      window.protectedGlobals.apps.sort((a, b) => a.label.localeCompare(b.label));
      window.protectedGlobals.initAppRuntimeState(appData);
      window.protectedGlobals.apps.push(appData);
      if (appData.createShortcutUponInstallation && !installOptions.update) {
        await window.protectedGlobals.createDesktopShortcutForApp(appData);
      }
    }
  }
  window.protectedGlobals.renderAppsGrid();
};







window.protectedGlobals.isProtectedAppGlobalName = function isProtectedAppGlobalName(name) {
  if (!name || typeof name !== "string") return false;
  return (
    /Globals$/.test(name) ||
    name === "apps" ||
    name === "systemAPIs" ||
    name === "cmf" ||
    name === "cmfl1"
  );
};

window.protectedGlobals.writeStatus = function writeStatus() {
  window.protectedGlobals.WriteFile('/systemfiles/userprofile/statusData.json', JSON.stringify(window.protectedGlobals.statusData), { text: true });
};


  // Load app permissions
  window.protectedGlobals.appPerms = {};
  (async () => {
    try {
      const appPermsFile = await window.protectedGlobals.ReadFile('/systemfiles/userprofile/appPermissions.json', { text: true, direct: true }).catch(() => null);
      if (appPermsFile) {
        window.protectedGlobals.appPerms = JSON.parse(appPermsFile) || {};
      }
    } catch (e) {
      console.log("Could not load app permissions:", e);
      window.protectedGlobals.appPerms = {};
    }
  })();

  window.protectedGlobals.buildPickerSelectionState = function ({
    selected,
    clickedPath,
    clickedIndex,
    anchorIndex = -1,
    allEntries = [],
    event = {},
    allowMultiple = true,
  }) {
    const nextSelection = new Set(selected || []);
    const hasShift = !!(event && event.shiftKey);
    const hasModifier = !!(event && (event.ctrlKey || event.metaKey));

    if (!allowMultiple) {
      const singleSelection = new Set();
      singleSelection.add(clickedPath);
      return singleSelection;
    }

    if (hasShift) {
      const start = anchorIndex >= 0 ? anchorIndex : clickedIndex;
      const end = clickedIndex;
      const [from, to] = [start, end].sort((a, b) => a - b);
      const rangeSelection = new Set();
      const entries = Array.isArray(allEntries) ? allEntries : [];
      for (let index = from; index <= to; index += 1) {
        const entry = entries[index];
        if (entry && entry.path) rangeSelection.add(entry.path);
      }
      return rangeSelection;
    }

    if (hasModifier) {
      if (nextSelection.has(clickedPath)) {
        nextSelection.delete(clickedPath);
      } else {
        nextSelection.add(clickedPath);
      }
      return nextSelection;
    }

    const singleSelection = new Set();
    singleSelection.add(clickedPath);
    return singleSelection;
  }


  // accept file/folder
  // return path or array of paths
  // a ui that lets the user pick a file/folder from their cloud storage
  window.protectedGlobals.pickFile = async function (options = { multiple: false, accept: "file" }) {
    options = Object.assign({ multiple: false, accept: "file", startPath: "/" }, options);

    return new Promise(async (resolve, reject) => {
      const isDark = window.protectedGlobals.data.dark || false;
      const pickerPreference = window.protectedGlobals.pickerPreference;

      // Create modal container
      const modal = document.createElement("div");
      modal.id = "filePickerModal";
      modal.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        right: 0;
        bottom: 0;
        background: rgba(0, 0, 0, 0.5);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 100000;
        font-family: system-ui, -apple-system, sans-serif;
      `;
      modal.addEventListener("keydown", (e) => e.stopPropagation());
      // Create picker dialog
      const dialog = document.createElement("div");
      dialog.style.cssText = `
        width: 600px;
        max-height: 80vh;
        border-radius: 8px;
        display: flex;
        flex-direction: column;
        box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
        overflow: hidden;
        background: ${isDark ? "#1e1e1e" : "#ffffff"};
        color: ${isDark ? "#ffffff" : "#000000"};
      `;
      dialog.tabIndex = 0; // Make dialog focusable for keyboard navigation
      // Header
      const header = document.createElement("div");
      header.style.cssText = `
        padding: 16px;
        border-bottom: 1px solid ${isDark ? "#333333" : "#e0e0e0"};
        display: flex;
        justify-content: space-between;
        align-items: center;
      `;

      const titleSpan = document.createElement("span");
      titleSpan.textContent = "Select " + (options.accept === "folder" ? "Folder" : options.accept === "file" ? "File" : "File or Folder");
      titleSpan.style.fontSize = "16px";
      titleSpan.style.fontWeight = "600";
      header.appendChild(titleSpan);

      const closeBtn = document.createElement("button");
      closeBtn.innerHTML = window.protectedGlobals.windowControlSvgs.close;
      closeBtn.style.cssText = `
        background: none;
        border: none;
        cursor: pointer;
        padding: 4px;
        color: ${isDark ? "#cccccc" : "#333333"};
        display: flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
      `;
      closeBtn.onclick = () => {
        modal.remove();
        resolve(options.multiple ? [] : null);
      };
      header.appendChild(closeBtn);
      dialog.appendChild(header);

      // Path display
      const pathBar = document.createElement("div");
      pathBar.style.cssText = `
        padding: 12px 16px;
        background: ${isDark ? "#252525" : "#f5f5f5"};
        border-bottom: 1px solid ${isDark ? "#333333" : "#e0e0e0"};
        font-size: 12px;
        color: ${isDark ? "#aaaaaa" : "#666666"};
        word-break: break-all;
      `;
      pathBar.textContent = "Current: " + options.startPath;
      dialog.appendChild(pathBar);

      const pickerSortBar = document.createElement("div");
      pickerSortBar.style.cssText = `
        display: flex;
        gap: 6px;
        align-items: center;
        height: 34px;
        flex-shrink: 0;
      `;
      dialog.appendChild(pickerSortBar);

      const pickerSortSelect = document.createElement("select");
      pickerSortSelect.style.cssText = `
        height: 34px;
        box-sizing: border-box;
        padding: 6px 8px;
        border-radius: 6px;
        border: 1px solid ${isDark ? "#333333" : "#d9d9d9"};
        background: ${isDark ? "#1d1d1d" : "#ffffff"};
        color: ${isDark ? "#ffffff" : "#111111"};
      `;
      for (const [value, label] of [["name", "Sort: Name"], ["size", "Sort: Size"], ["date", "Sort: Date"]]) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = label;
        pickerSortSelect.appendChild(option);
      }
      pickerSortSelect.value = pickerPreference.sortMode;

      const pickerSortOrder = document.createElement("button");
      pickerSortOrder.title = "Toggle sort order";
      pickerSortOrder.style.cssText = `
        width: 34px;
        height: 34px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border-radius: 6px;
        border: 1px solid ${isDark ? "#333333" : "#d9d9d9"};
        background: ${isDark ? "#1d1d1d" : "#ffffff"};
        color: ${isDark ? "#ffffff" : "#111111"};
        cursor: pointer;
      `;

      const updatePickerSortIcon = () => {
        const descending = pickerPreference.sortOrder === "desc";
        pickerSortOrder.innerHTML = descending
          ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="m18 13-6 6-6-6"/></svg>'
          : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="m6 11 6-6 6 6"/></svg>';
      };
      updatePickerSortIcon();
      pickerSortSelect.onchange = () => {
        pickerPreference.sortMode = pickerSortSelect.value;
        window.protectedGlobals.pickerPreference = pickerPreference;
        window.protectedGlobals.WriteFile("/systemfiles/userprofile/pickerpreference.json", JSON.stringify(pickerPreference), { text: true });
        renderFiles(currentFiles, currentPath);
      };
      pickerSortOrder.onclick = () => {
        pickerPreference.sortOrder = pickerPreference.sortOrder === "asc" ? "desc" : "asc";
        updatePickerSortIcon();
        window.protectedGlobals.pickerPreference = pickerPreference;
        window.protectedGlobals.WriteFile("/systemfiles/userprofile/pickerpreference.json", JSON.stringify(pickerPreference), { text: true });
        renderFiles(currentFiles, currentPath);
      };

      pickerSortBar.append(pickerSortSelect, pickerSortOrder);

      const pickerControls = document.createElement("div");
      pickerControls.style.cssText = `
        display: flex;
        align-items: center;
        gap: 8px;
        margin: 12px 16px 0;
      `;

      const searchInput = document.createElement("input");
      searchInput.type = "search";
      searchInput.placeholder = "Search current folder...";
      searchInput.autocomplete = "off";
      searchInput.spellcheck = false;
      searchInput.style.cssText = `
        flex: 1;
        height: 34px;
        box-sizing: border-box;
        padding: 8px 12px;
        border-radius: 8px;
        border: 1px solid ${isDark ? "#333333" : "#d9d9d9"};
        background: ${isDark ? "#1d1d1d" : "#ffffff"};
        color: ${isDark ? "#ffffff" : "#111111"};
        font-size: 13px;
      `;
      let searchTerm = "";
      searchInput.addEventListener("input", () => {
        searchTerm = (searchInput.value || "").toLowerCase();
        renderFiles(currentFiles, currentPath);
      });
      pickerControls.append(searchInput, pickerSortBar);
      dialog.appendChild(pickerControls);

      // File browser area
      const browserContainer = document.createElement("div");
      browserContainer.style.cssText = `
        flex: 1;
        overflow-y: auto;
        padding: 8px 0;
      `;
      dialog.appendChild(browserContainer);

      // Selection state
      const selected = new Set();
      let currentPath = options.startPath || "/";
      let currentFiles = [];
      const folderCache = new Map();
      let selectionAnchorIndex = -1;

      const formatFileSize = (sizeValue) => {
        const numeric = Number(sizeValue);
        if (!Number.isFinite(numeric) || numeric < 0) return "—";
        if (numeric === 0) return "0 B";
        const units = ["B", "KB", "MB", "GB", "TB"];
        let value = numeric;
        let unitIndex = 0;
        while (value >= 1024 && unitIndex < units.length - 1) {
          value /= 1024;
          unitIndex += 1;
        }
        const formatted = value >= 10 || unitIndex === 0 ? value.toFixed(0) : value.toFixed(1);
        return `${formatted} ${units[unitIndex]}`;
      };

      const formatFileDate = (timestamp) => {
        const numeric = Number(timestamp);
        if (!Number.isFinite(numeric) || numeric <= 0) return "—";
        const date = new Date(numeric);
        if (Number.isNaN(date.getTime())) return "—";
        return date.toLocaleDateString(undefined, {
          month: "short",
          day: "numeric",
          year: "numeric",
        });
      };

      const syncSelectionVisualState = () => {
        if (!browserContainer) return;
        const rows = browserContainer.querySelectorAll('[data-picker-row="true"]');
        rows.forEach((row) => {
          const rowPath = row.dataset.path || "";
          const isSelected = selected.has(rowPath);
          row.style.background = isSelected ? (isDark ? "#0e639c" : "#e3f2fd") : (isDark ? "#1e1e1e" : "#ffffff");
          row.style.borderBottom = `1px solid ${isDark ? "#333333" : "#e0e0e0"}`;
        });
      };

      const syncRowVisualState = (row, rowPath, isEnabledItem) => {
        if (!row || !rowPath) return;
        const isSelected = selected.has(rowPath);
        row.style.background = isSelected ? (isDark ? "#0e639c" : "#e3f2fd") : (isDark ? "#1e1e1e" : "#ffffff");
        row.style.opacity = isEnabledItem ? "1" : "0.45";
        row.style.borderBottom = `1px solid ${isDark ? "#333333" : "#e0e0e0"}`;
      };

      // Update path bar
      const updatePathBar = () => {
        pathBar.textContent = "Current: " + currentPath;
      };

      // Load and render folder contents using the modern VFS directory read API.
      const loadFolder = async (path) => {
        browserContainer.innerHTML = '<div style="padding: 16px; text-align: center; color: ' + (isDark ? "#aaa" : "#666") + ';">Loading...</div>';
        try {
          if (!folderCache.has(path)) {
            folderCache.set(path, window.protectedGlobals.ReadFolder(path, { detail: true }).catch(() => []));
          }
          const files = await folderCache.get(path);

          currentFiles = files;
          selected.clear();
          selectionAnchorIndex = -1;
          currentPath = path;
          updatePathBar();
          renderFiles(files, path);
        } catch (e) {
          browserContainer.innerHTML = '<div style="padding: 16px; color: #e74c3c;">Error loading folder: ' + e.message + '</div>';
        }
      };

      // Render file list
      const renderFiles = (files, path) => {
        browserContainer.innerHTML = "";

        if (path !== "/" && path !== "") {
          const parentItem = document.createElement("div");
          parentItem.style.cssText = `
            padding: 12px 16px;
            display: flex;
            align-items: center;
            cursor: pointer;
            background: ${isDark ? "#252525" : "#fafafa"};
            border-bottom: 1px solid ${isDark ? "#333333" : "#e0e0e0"};
          `;
          parentItem.onmouseover = () => parentItem.style.background = isDark ? "#333333" : "#f0f0f0";
          parentItem.onmouseout = () => parentItem.style.background = isDark ? "#252525" : "#fafafa";
          parentItem.ondblclick = () => {
            const parentPath = path && path !== "/" ? path.split("/").filter(Boolean).slice(0, -1).join("/") : "";
            loadFolder(parentPath ? parentPath : "/");
          };

          const parentIcon = document.createElement("span");
          parentIcon.innerHTML = window.protectedGlobals.windowControlSvgs.close.replace("width=\"14\"", "width=\"16\"").replace("height=\"14\"", "height=\"16\"");
          parentIcon.style.cssText = `
            width: 20px;
            height: 20px;
            margin-right: 12px;
            display: flex;
            align-items: center;
            justify-content: center;
            color: ${isDark ? "#aaa" : "#666"};
            transform: rotate(45deg);
          `;
          parentItem.appendChild(parentIcon);

          const parentText = document.createElement("span");
          parentText.textContent = "..";
          parentText.style.cssText = `
            font-size: 13px;
            color: ${isDark ? "#aaa" : "#666"};
          `;
          parentItem.appendChild(parentText);

          parentItem.onclick = (event) => {
            event.stopPropagation();
          };

          browserContainer.appendChild(parentItem);
        }

        if (!files || files.length === 0) {
          const emptyMsg = document.createElement("div");
          emptyMsg.style.cssText = `padding: 16px; text-align: center; color: ${isDark ? "#aaa" : "#999"};`;
          emptyMsg.textContent = searchTerm ? "No items match your search." : "Folder is empty";
          browserContainer.appendChild(emptyMsg);
          return;
        }

        const normalized = (files || []).map((file) => {
          let name = "";
          let isFolder = false;
          let entryPath = "";
          let size = null;
          let mtime = null;

          if (typeof file === "string") {
            name = file;
            entryPath = name;
            isFolder = true;
          } else if (Array.isArray(file)) {
            name = String(file[0] || "");
            entryPath = String(file[0] || "");
            isFolder = Array.isArray(file[1]);
          } else if (file && typeof file === "object") {
            const typeName = String(file.type || file.kind || "").toLowerCase();
            entryPath = String(file.path || file.name || file.filename || file[0] || "");
            name = String((file.name || file.filename || entryPath).split("/").pop() || "");
            isFolder = typeName === "folder" || !!file.folder || !!file.isFolder || Array.isArray(file.children);
            size = Number(file.size);
            mtime = Number(file.mtime ?? file.modified ?? file.lastModified ?? 0);
          }

          entryPath = entryPath || name;
          const normalizedPath = window.protectedGlobals.normalizeFsPath(entryPath || name, { allowRoot: true });

          return {
            raw: file,
            name,
            folder: !!isFolder,
            path: normalizedPath,
            size: Number.isFinite(size) ? size : null,
            mtime: Number.isFinite(mtime) ? mtime : null,
          };
        });

        const filteredEntries = searchTerm
          ? normalized.filter((entry) => (entry.name || "").toLowerCase().includes(searchTerm))
          : normalized;

        if (!filteredEntries.length) {
          const emptyMsg = document.createElement("div");
          emptyMsg.style.cssText = `padding: 16px; text-align: center; color: ${isDark ? "#aaa" : "#999"};`;
          emptyMsg.textContent = "No items match your search.";
          browserContainer.appendChild(emptyMsg);
          return;
        }

        const folders = filteredEntries.filter((f) => f.folder);
        const filelist = filteredEntries.filter((f) => !f.folder);

        const getChildPath = (basePath, childName) => {
          const cleanBase = String(basePath || "/").replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");
          const cleanName = String(childName || "").replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");
          if (!cleanName) return cleanBase || "";
          return cleanBase ? `${cleanBase}/${cleanName}` : cleanName;
        };

        const sortedFiles = [
          ...folders.sort((a, b) => {
            const direction = pickerPreference.sortOrder === "desc" ? -1 : 1;
            const aValue = pickerPreference.sortMode === "size" ? (Number(a.size) || 0) : pickerPreference.sortMode === "date" ? (Number(a.mtime) || 0) : String(a.name || "").toLowerCase();
            const bValue = pickerPreference.sortMode === "size" ? (Number(b.size) || 0) : pickerPreference.sortMode === "date" ? (Number(b.mtime) || 0) : String(b.name || "").toLowerCase();
            if (aValue < bValue) return -1 * direction;
            if (aValue > bValue) return direction;
            return String(a.name || "").localeCompare(String(b.name || ""));
          }),
          ...filelist.sort((a, b) => {
            const direction = pickerPreference.sortOrder === "desc" ? -1 : 1;
            const aValue = pickerPreference.sortMode === "size" ? (Number(a.size) || 0) : pickerPreference.sortMode === "date" ? (Number(a.mtime) || 0) : String(a.name || "").toLowerCase();
            const bValue = pickerPreference.sortMode === "size" ? (Number(b.size) || 0) : pickerPreference.sortMode === "date" ? (Number(b.mtime) || 0) : String(b.name || "").toLowerCase();
            if (aValue < bValue) return -1 * direction;
            if (aValue > bValue) return direction;
            return String(a.name || "").localeCompare(String(b.name || ""));
          }),
        ];
        const selectionEntries = sortedFiles.map((entry) => ({
          ...entry,
          path: getChildPath(path, entry.name),
        }));

        sortedFiles.forEach((file, index) => {
          const item = document.createElement("div");
          const isFolder = !!file.folder;
          const name = file.name || "";
          const filePath = getChildPath(path, name);
          const isSelected = selected.has(filePath);
          const isFolderMode = options.accept === "folder";
          const isEnabledItem = !isFolderMode || isFolder;

          item.dataset.pickerRow = "true";
          item.dataset.path = filePath;
          item.style.cssText = `
            padding: 12px 16px;
            display: flex;
            align-items: center;
            gap: 12px;
            cursor: ${isEnabledItem ? "pointer" : "not-allowed"};
            opacity: ${isEnabledItem ? "1" : "0.45"};
            border-bottom: 1px solid ${isDark ? "#333333" : "#e0e0e0"};
            background: ${isSelected ? (isDark ? "#0e639c" : "#e3f2fd") : (isDark ? "#1e1e1e" : "#ffffff")};
          `;

          item.onmouseover = () => {
            if (!isEnabledItem) return;
            if (selected.has(filePath)) return;
            item.style.background = isDark ? "#252525" : "#f5f5f5";
          };
          item.onmouseout = () => {
            if (!isEnabledItem) return;
            if (selected.has(filePath)) {
              item.style.background = isDark ? "#0e639c" : "#e3f2fd";
              return;
            }
            item.style.background = isDark ? "#1e1e1e" : "#ffffff";
          };

          const icon = document.createElement("span");
          icon.style.cssText = `
            width: 20px;
            height: 20px;
            display: flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
            color: ${isDark ? "#dcdcdc" : "#000000"};
          `;
          const iconMarkup = isFolder
            ? (window.protectedGlobals.fileIconSet?.folder || "")
            : (window.protectedGlobals.fileIconSet?.file || "");
          icon.innerHTML = iconMarkup || (isFolder ? "<svg width='18' height='18' viewBox='0 0 24 24' fill='none' xmlns='http://www.w3.org/2000/svg'><path d='M3 7.5A2.5 2.5 0 0 1 5.5 5h4.2c.6 0 1.2.2 1.6.6l1.2 1.1c.2.5 0 0 1 21 9.5v8A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5v-10Z' fill='#F4C95D' stroke='currentColor' stroke-width='1.2' stroke-linejoin='round'/><path d='M3 11.5H21' stroke='rgba(0,0,0,.25)' stroke-width='1' stroke-linecap='round'/></svg>" : "<svg width='18' height='18' viewBox='0 0 24 24' fill='none' xmlns='http://www.w3.org/2000/svg'><path d='M14 2H7a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7l-5-5Z' fill='rgba(255,255,255,.08)' stroke='currentColor' stroke-width='1.3' stroke-linejoin='round'/><path d='M14 2v5h5' stroke='currentColor' stroke-width='1.3' stroke-linejoin='round'/><path d='M9 12h6M9 16h6' stroke='currentColor' stroke-width='1.3' stroke-linecap='round'/></svg>");
          item.appendChild(icon);

          const labelWrap = document.createElement("div");
          labelWrap.style.cssText = `
            display: flex;
            align-items: center;
            flex: 1;
            min-width: 0;
          `;

          const nameSpan = document.createElement("span");
          nameSpan.textContent = name;
          nameSpan.style.cssText = `
            flex: 1;
            font-size: 13px;
            color: ${isDark ? "#ffffff" : "#000000"};
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
          `;
          labelWrap.appendChild(nameSpan);
          item.appendChild(labelWrap);

          const meta = document.createElement("div");
          meta.style.cssText = `
            display: flex;
            align-items: center;
            gap: 16px;
            font-size: 11px;
            color: ${isDark ? "#aaaaaa" : "#666666"};
            white-space: nowrap;
            flex-shrink: 0;
          `;

          const sizeValue = isFolder ? "—" : formatFileSize(file.size);
          const sizeSpan = document.createElement("span");
          sizeSpan.textContent = sizeValue;
          sizeSpan.title = isFolder ? "Folder" : `Size: ${formatFileSize(file.size)}`;
          meta.appendChild(sizeSpan);

          const dateSpan = document.createElement("span");
          dateSpan.textContent = formatFileDate(file.mtime);
          dateSpan.title = `Modified: ${formatFileDate(file.mtime)}`;
          meta.appendChild(dateSpan);
          item.appendChild(meta);

          item.ondblclick = async (e) => {
            if (!isFolder) return;
            const nextPath = getChildPath(path, name);
            if (typeof file.raw === "string") {
              const probe = await window.protectedGlobals.ReadFolder(nextPath).catch(() => null);
              if (Array.isArray(probe)) {
                loadFolder(nextPath);
              }
              return;
            }
            loadFolder(nextPath);
          };

          item.onclick = async (e) => {
            if (isFolderMode && !isFolder) {
              e.preventDefault();
              e.stopPropagation();
              return;
            }

            if (isFolder && isFolderMode) {
              const nextSelection = window.protectedGlobals.buildPickerSelectionState({
                selected,
                clickedPath: filePath,
                clickedIndex: index,
                anchorIndex: selectionAnchorIndex,
                allEntries: selectionEntries,
                event: e,
                allowMultiple: !!options.multiple,
              });
              selected.clear();
              nextSelection.forEach((entryPath) => selected.add(entryPath));
              selectionAnchorIndex = index;
              syncSelectionVisualState();
              return;
            }

            if (isFolder) {
              e.preventDefault();
              e.stopPropagation();
              return;
            }

            const nextSelection = window.protectedGlobals.buildPickerSelectionState({
              selected,
              clickedPath: filePath,
              clickedIndex: index,
              anchorIndex: selectionAnchorIndex,
              allEntries: selectionEntries,
              event: e,
              allowMultiple: !!options.multiple,
            });
            selected.clear();
            nextSelection.forEach((entryPath) => selected.add(entryPath));
            selectionAnchorIndex = index;
            syncSelectionVisualState();
          };

          browserContainer.appendChild(item);
        });
      };

      // Footer
      const footer = document.createElement("div");
      footer.style.cssText = `
        padding: 16px;
        border-top: 1px solid ${isDark ? "#333333" : "#e0e0e0"};
        display: flex;
        gap: 8px;
        justify-content: flex-end;
      `;

      const cancelBtn = document.createElement("button");
      cancelBtn.textContent = "Cancel";
      cancelBtn.style.cssText = `
        padding: 8px 16px;
        border: 1px solid ${isDark ? "#666666" : "#cccccc"};
        background: ${isDark ? "#2d2d2d" : "#f5f5f5"};
        color: ${isDark ? "#ffffff" : "#000000"};
        border-radius: 4px;
        cursor: pointer;
        font-size: 13px;
      `;
      cancelBtn.onmouseover = () => cancelBtn.style.background = isDark ? "#3d3d3d" : "#eeeeee";
      cancelBtn.onmouseout = () => cancelBtn.style.background = isDark ? "#2d2d2d" : "#f5f5f5";
      cancelBtn.onclick = () => {
        modal.remove();
        resolve(options.multiple ? [] : null);
      };
      footer.appendChild(cancelBtn);

      const selectBtn = document.createElement("button");
      selectBtn.textContent = "Select";
      selectBtn.style.cssText = `
        padding: 8px 16px;
        border: none;
        background: #0e639c;
        color: #ffffff;
        border-radius: 4px;
        cursor: pointer;
        font-size: 13px;
      `;
      selectBtn.onmouseover = () => selectBtn.style.background = "#1177bb";
      selectBtn.onmouseout = () => selectBtn.style.background = "#0e639c";
      selectBtn.onclick = () => {
        modal.remove();
        if (options.multiple) {
          resolve(Array.from(selected));
        } else {
          resolve(selected.size > 0 ? Array.from(selected)[0] : null);
        }
      };
      footer.appendChild(selectBtn);
      dialog.appendChild(footer);

      // Add to page
      modal.appendChild(dialog);
      document.body.appendChild(modal);
      dialog.focus();

      // Update theme on styleapplied event
      const updateTheme = () => {
        const newIsDark = window.protectedGlobals.data.dark || false;
        if (newIsDark !== isDark) {
          // Recreate the dialog with new theme
          modal.remove();
          window.protectedGlobals.pickFile(options).then(resolve).catch(reject);
        }
      };

      window.addEventListener("styleapplied", updateTheme);

      // Cleanup listener when modal closes
      const observer = new MutationObserver(() => {
        if (!document.body.contains(modal)) {
          window.removeEventListener("styleapplied", updateTheme);
          observer.disconnect();
        }
      });
      observer.observe(document.body, { childList: true });

      // Load initial folder
      const loadingMsg = document.createElement("div");
      loadingMsg.style.cssText = `padding: 16px; text-align: center; color: ${isDark ? "#aaa" : "#999"};`;
      loadingMsg.textContent = "Loading...";
      browserContainer.appendChild(loadingMsg);
      loadingMsg.remove();
      loadFolder(options.startPath || "/");
    });
  };
window.protectedGlobals.sendMsgToAllThreads = (msg) => {
  let threads = window.protectedGlobals.__processes || [];
  threads.forEach((thread) => {
    if (thread.processKind === "worker") thread.window.postMessage(msg);
    else thread.window.postMessage(msg, "*");
  });
};
(async () => {
  const [erudaText, fflateText] = await Promise.all([
    window.protectedGlobals.ReadFile('/systemfiles/runtime/helpers/eruda.min.js', { text: true, direct: true }).catch(() => null),
    window.protectedGlobals.ReadFile('/systemfiles/runtime/helpers/unzip.min.js', { text: true, direct: true }).catch(() => null)
  ]);
  window.protectedGlobals.erudaText = erudaText;
  window.protectedGlobals.fflateText = fflateText;
})();
window.addEventListener("contextmenu", (e) => {e.preventDefault();});

// system error logs
(() => {
// Helper to safely extract and stringify any error or rejection reason
function stringifyError(err) {
  // 1. If it's a standard Error object (TypeError, ReferenceError, custom Error, etc.)
  if (err instanceof Error) {
    return JSON.stringify({
      name: err.name,
      message: err.message,
      stack: err.stack,
      // Include any custom properties attached to the error
      ...err 
    });
  }

  // 2. If someone threw or rejected a plain object (e.g., Promise.reject({ code: 404 }))
  if (typeof err === 'object' && err !== null) {
    try {
      return JSON.stringify(err);
    } catch (e) {
      // Fallback if the object has circular references
      return String(err);
    }
  }

  // 3. If someone threw a primitive (e.g., throw "Something went wrong")
  return String(err);
}

// 1. Listen for synchronous runtime errors & resource load errors
window.addEventListener('error', async (event) => {
  let logPayload;

  // Check if it's a failed HTML resource (like <img> or <script>)
  if (event.target && event.target !== window) {
    logPayload = {
      type: 'ResourceError',
      tag: event.target.tagName,
      url: event.target.src || event.target.href || 'unknown',
      timestamp: new Date().toISOString()
    };
  } else {
    // Standard JS runtime error
    logPayload = {
      type: 'RuntimeError',
      message: event.message,
      file: event.filename,
      line: event.lineno,
      column: event.colno,
      errorDetails: stringifyError(event.error),
      timestamp: new Date().toISOString()
    };
  }

  const logString = JSON.stringify(logPayload);
  const writeContent = `-------------------------\n\n${logString}\n\n`;
  await window.protectedGlobals.WriteFile('/systemfiles/userprofile/logs/errorLogs.txt', writeContent, { replace: false, text: true }).catch(() => {});
}, true); // 'true' enables capture phase so resource errors are caught too

// 2. Listen for unhandled Promise rejections
window.addEventListener('unhandledrejection', async (event) => {
  const logPayload = {
    type: 'UnhandledRejection',
    reason: stringifyError(event.reason),
    timestamp: new Date().toISOString()
  };

  const logString = JSON.stringify(logPayload);
  const writeContent = `-------------------------\n\n${logString}\n\n`;
  await window.protectedGlobals.WriteFile('/systemfiles/userprofile/logs/errorLogs.txt', writeContent, { replace: false, text: true }).catch(() => {});  
});
})();