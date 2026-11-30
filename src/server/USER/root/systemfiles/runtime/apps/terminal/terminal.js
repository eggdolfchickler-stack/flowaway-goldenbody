"use strict";
window.terminal = function (path, posX = 50, posY = 50) {
  try {
    const appId = "Terminal";
    if (posX == 50 && posY == 50) {
      const pos = window.protectedGlobals.getNextWindowXY();
      posX = pos.x;
      posY = pos.y;
    }

    const instance = window.protectedGlobals.apptools.api.createAppInstance({ appId, posX: posX, posY: posY });
    window.protectedGlobals.apptools.api.trackInstance(instance, appId);
    const root = instance.rootElement;
    root.dataset.themeManual = "true";
    instance.applyTitlebarTheme(true, true);
    root.style.background = "#0b0b0b";
    root.style.color = "#e6e6e6";
    root.style.fontFamily = "ui-monospace, SFMono-Regular, Menlo, Monaco, monospace";
    root.style.display = "flex";
    root.style.flexDirection = "column";

    const container = document.createElement("div");
    container.style.display = "flex";
    container.style.flexDirection = "column";
    container.style.height = "calc(100% - 32px)";
    container.style.boxSizing = "border-box";

    const output = document.createElement("div");
    output.style.flex = "1";
    output.style.overflow = "auto";
    output.style.whiteSpace = "pre-wrap";
    output.style.padding = "10px";
    output.style.background = "#0b0b0b";
    output.style.color = "#e6e6e6";

    const inputRow = document.createElement("div");
    inputRow.style.display = "flex";
    inputRow.style.alignItems = "center";
    inputRow.style.gap = "8px";
    inputRow.style.padding = "0 8px 0 8px";
    inputRow.style.minHeight = "28px";
    inputRow.style.boxSizing = "border-box";
    // Prefer scrollMarginBottom so scrollIntoView can leave space
    inputRow.style.scrollMarginBottom = "8px";
    inputRow.style.borderTop = "1px solid #222";

    const prompt = document.createElement("div");
    prompt.textContent = "$";
    prompt.style.color = "#3ddc97";
    prompt.style.minWidth = "12px";
    prompt.style.fontFamily = "ui-monospace, SFMono-Regular, Menlo, Monaco, monospace";
    prompt.style.fontSize = "14px";
    prompt.style.lineHeight = "1.5";
    prompt.style.userSelect = "none";
    prompt.style.paddingTop = "0";

    // Use a contenteditable div so there is no visible input box — looks more like a real terminal
    const input = document.createElement("div");
    input.contentEditable = true;
    input.setAttribute('role', 'textbox');
    input.spellcheck = false;
    input.scrollIntoView = function () {
      if (output && typeof output.scrollTo === 'function') {
        output.scrollTo({ top: output.scrollHeight + 30, behavior: 'auto' });
      } else if (output) {
        output.scrollTop = output.scrollHeight;
      }
      return false;
    };
    input.style.flex = "1";
    input.style.minWidth = "20px";
    input.style.background = "transparent";
    input.style.color = "#e6e6e6";
    input.style.border = "none";
    input.style.padding = "0";
    input.style.outline = "none";
    input.style.whiteSpace = "pre";
    input.style.caretColor = "#e6e6e6";
    input.style.fontFamily = "ui-monospace, SFMono-Regular, Menlo, Monaco, monospace";
    input.style.fontSize = "14px";
    input.style.lineHeight = "1.5";

    inputRow.appendChild(prompt);
    inputRow.appendChild(input);
    container.appendChild(output);
    // Put inputRow inside the output area so the prompt sits on the last output line
    output.appendChild(inputRow);
    root.appendChild(container);

    // per-instance state (do not use globals)
    let extern = {};
    let terminalBusy = false;
    let terminalWorker = null;
    let terminalWorkerGracefulKill = false;
    let terminalWorkerKillTimer = null;
    let terminalWorkerGracefulKillDeadline = 0;
    let terminalWorkerGracefulKillAttempts = 0;
    let awaitingPasswordPrompt = null;
    let workerPrompt = null;
    let askUserBeforeClose = false;
    instance.askUserBeforeClose = false;
    // current working directory for this terminal instance
    let cwd = (() => {
      const raw = path === undefined || path === null ? '' : String(path);
      if (!raw) return '/';
      return normalizeCloudPath(raw.startsWith('/') ? raw : '/' + raw);
    })();

    function updatePromptVisibility() {
      const shouldShowPrompt = !terminalBusy && !awaitingPasswordPrompt && !workerPrompt;
      prompt.style.display = shouldShowPrompt ? "inline-block" : "none";
      prompt.style.color = "#3ddc97";
      prompt.style.fontFamily = input.style.fontFamily;
      prompt.style.fontSize = input.style.fontSize;
      prompt.style.lineHeight = input.style.lineHeight;
      prompt.style.paddingTop = input.style.paddingTop;
    }

    function renderCommandEcho(commandText) {
      const raw = String(commandText ?? "");
      if (!raw) return;
      const line = document.createElement("div");
      line.style.display = "flex";
      line.style.alignItems = "center";
      line.style.gap = "8px";
      line.style.padding = "0 8px 0 8px";
      line.style.minHeight = "28px";
      line.style.boxSizing = "border-box";
      line.style.fontFamily = input.style.fontFamily;
      line.style.fontSize = input.style.fontSize;
      line.style.lineHeight = input.style.lineHeight;
      line.style.whiteSpace = "pre-wrap";
      line.style.color = input.style.color;

      const prefix = document.createElement("div");
      prefix.textContent = "$";
      prefix.style.color = "#3ddc97";
      prefix.style.userSelect = "none";
      prefix.style.fontFamily = input.style.fontFamily;
      prefix.style.fontSize = input.style.fontSize;
      prefix.style.lineHeight = input.style.lineHeight;
      prefix.style.paddingTop = "0";

      const value = document.createElement("div");
      value.textContent = raw;
      value.style.flex = "1";
      value.style.minWidth = "0";
      value.style.color = input.style.color;
      value.style.fontFamily = input.style.fontFamily;
      value.style.fontSize = input.style.fontSize;
      value.style.lineHeight = input.style.lineHeight;
      value.style.paddingTop = "0";

      line.appendChild(prefix);
      line.appendChild(value);
      if (output.contains(inputRow)) {
        output.insertBefore(line, inputRow);
      } else {
        output.appendChild(line);
      }
      output.scrollTop = output.scrollHeight;
    }

    function getTrackedWorkerPid(worker) {
      try {
        const runtime = window.protectedGlobals.__processRuntime;
        const bindings = runtime && runtime.workerProcessBindings ? runtime.workerProcessBindings : {};
        const keys = Object.keys(bindings);
        for (const key of keys) {
          const binding = bindings[key];
          if (binding && binding.instance === worker && binding.pid !== undefined && binding.pid !== null) {
            return Number(binding.pid);
          }
        }
      } catch (e) {}
      return Number(worker && worker.__terminalWorkerPid ? worker.__terminalWorkerPid : NaN) || null;
    }

    function clearTerminalWorkerWatchers(worker) {
      if (!(worker === terminalWorker)) return;
      if (extern.terminalWorkerWatches) {
        for (const watch of Array.from(extern.terminalWorkerWatches.values())) {
          try {
            if (watch && typeof watch.close === 'function') watch.close();
          } catch (e) {}
        }
        extern.terminalWorkerWatches.clear();
      }
      if (terminalWorker && typeof terminalWorker.postMessage === 'function') {
        try {
          terminalWorker.postMessage({ type: 'api', id: 'clear-watchers-' + Date.now() + '-' + Math.random(), op: 'clearAllWatchers' });
        } catch (e) {}
      }
    }

    function finalizeTerminalWorker(worker, reason) {
      if (!worker) return;
      if (worker.__terminalFinalized) return;
      worker.__terminalFinalized = true;
      clearTerminalWorkerWatchers(worker);
      const pid = getTrackedWorkerPid(worker);
      window.protectedGlobals.killProcess(pid, reason || 'terminal-worker-exit');
      if (terminalWorker === worker) {
        URL.revokeObjectURL(worker.__objUrl);
        terminalBusy = false;
        terminalWorker = null;
        terminalWorkerGracefulKill = false;
        terminalWorkerGracefulKillAttempts = 0;
        terminalWorkerGracefulKillDeadline = 0;
        workerPrompt = null;
        awaitingPasswordPrompt = null;
        if (terminalWorkerKillTimer) {
          clearTimeout(terminalWorkerKillTimer);
          terminalWorkerKillTimer = null;
        }
        updatePromptVisibility();
      }
    }

    function bindTerminalWorkerLifecycle(worker, label) {
      if (!worker || worker.__terminalLifecycleBound) return worker;
      const trackedReason = (reason) => {
        try {
          finalizeTerminalWorker(worker, reason || 'worker-exit');
        } catch (e) {}
      };

      worker.__terminalLifecycleBound = true;
      worker.__terminalWorkerLabel = label || 'worker';
      try {
        worker.__source = (instance && instance.options && instance.options.source) || (instance && instance.options && instance.options.iframeSrc) || (window.protectedGlobals.atTop) || '';
        worker.__sourceInferred = !!(instance && instance.options && instance.options._sourceInferred);
      } catch (e) {}

      const rawMessageListener = function (event) {
        const data = event && event.data;
        if (!data || typeof data !== 'object') return;
        if (data.type === 'done' || data.type === 'exit') {
          trackedReason('done');
        }
      };
      const rawErrorListener = function () {
        trackedReason('error');
      };

      try {
        worker.addEventListener('message', rawMessageListener);
      } catch (e) {}
      try {
        worker.addEventListener('error', rawErrorListener);
      } catch (e) {}

      const nativeTerminate = typeof worker.terminate === 'function' ? worker.terminate.bind(worker) : null;
      if (nativeTerminate) {
        worker.terminate = function () {
          const result = nativeTerminate.apply(this, arguments);
          trackedReason('terminate');
          return result;
        };
      }

      const nativeClose = typeof worker.close === 'function' ? worker.close.bind(worker) : null;
      if (nativeClose) {
        worker.close = function () {
          const result = nativeClose.apply(this, arguments);
          trackedReason('close');
          return result;
        };
      }

      return worker;
    }

    async function killActiveProcess({ graceful = false } = {}) {
      if (!terminalWorker) {
        terminalBusy = false;
        terminalWorkerGracefulKill = false;
        terminalWorkerGracefulKillAttempts = 0;
        terminalWorkerGracefulKillDeadline = 0;
        workerPrompt = null;
        awaitingPasswordPrompt = null;
        if (terminalWorkerKillTimer) {
          clearTimeout(terminalWorkerKillTimer);
          terminalWorkerKillTimer = null;
        }
        updatePromptVisibility();
        return false;
      }

      if (askUserBeforeClose) {
        const confirmed = await window.protectedGlobals.showConfirmDialog(
          'Terminate Process',
          'Are you sure you want to stop the active process?',
          'Stop',
          'Cancel',
        );
        if (!confirmed) return false;
        else {
          askUserBeforeClose = false;
          instance.askUserBeforeClose = false;
        }
      }

      const shouldGraceful = Boolean(graceful && terminalWorkerGracefulKill);
      if (shouldGraceful) {
        if (terminalWorkerKillTimer) {
          terminalWorkerGracefulKillAttempts += 1;
          if (terminalWorkerGracefulKillAttempts >= 3) {
            if (terminalWorkerKillTimer) {
              clearTimeout(terminalWorkerKillTimer);
              terminalWorkerKillTimer = null;
            }
            try {
              if (terminalWorker && typeof terminalWorker.terminate === 'function') terminalWorker.terminate();
            } catch (e) {}
            finalizeTerminalWorker(terminalWorker, 'manual-terminate');
            return true;
          }
          const remainingMs = Math.max(0, terminalWorkerGracefulKillDeadline - Date.now());
          const remainingSeconds = Math.min(3, Math.max(1, Math.ceil(remainingMs / 1000)));
          printLine(`terminating in ${remainingSeconds} second${remainingSeconds === 1 ? '' : 's'}.`);
          return false;
        }

        terminalWorkerGracefulKillAttempts = 1;
        terminalWorkerGracefulKillDeadline = Date.now() + 3000;
        terminalWorker.postMessage({ type: 'onkill', graceMs: 3000 });
        const workerToKill = terminalWorker;

        terminalWorkerKillTimer = setTimeout(() => {
          try {
            if (workerToKill && typeof workerToKill.terminate === 'function') {
              workerToKill.terminate();
            }
          } catch (e) {}

          finalizeTerminalWorker(workerToKill, 'graceful-timeout');
        }, 3000);
        return true;
      }

      if (terminalWorkerKillTimer) {
        clearTimeout(terminalWorkerKillTimer);
        terminalWorkerKillTimer = null;
      }
      terminalWorkerGracefulKillAttempts = 0;
      terminalWorkerGracefulKillDeadline = 0;
      terminalWorkerGracefulKill = false;
      try {
        if (terminalWorker && typeof terminalWorker.terminate === 'function') terminalWorker.terminate();
      } catch (e) {}
      finalizeTerminalWorker(terminalWorker, 'manual-terminate');
      return true;
    }

    function createLineHandle(lineElement, initialText, initialStyle) {
      const state = {
        text: initialText === null || typeof initialText === 'undefined' ? '' : String(initialText),
        font: initialStyle && initialStyle.font ? String(initialStyle.font) : input.style.fontFamily,
        color: initialStyle && initialStyle.color ? String(initialStyle.color) : input.style.color,
        size: Number.isFinite(Number(initialStyle && initialStyle.size)) ? Number(initialStyle.size) : null,
      };

      const updateStyle = (nextText, nextFont, nextColor, nextSize) => {
        state.text = nextText;
        state.font = nextFont;
        state.color = nextColor;
        state.size = Number.isFinite(Number(nextSize)) ? Number(nextSize) : 14;

        lineElement.textContent = state.text;
        lineElement.style.color = state.color;
        lineElement.style.fontFamily = state.font;
        lineElement.style.fontSize = state.size ? `${Math.min(Math.max(Number(state.size), 8), 64)}px` : input.style.fontSize;
        lineElement.style.lineHeight = input.style.lineHeight;
        return handle;
      };

      const handle = {
        element: lineElement,
        text: state.text,
        font: state.font,
        color: state.color,
        size: state.size,
        update: updateStyle,
        rewriteLine: updateStyle,
      };
      input.scrollIntoView();
      updateStyle(state.text, state.font, state.color, state.size);
      return handle;
    }

    function printLine(text, klass, styleOptions = {}) {
      const resolved = {
        text: String(text || ''),
        font: styleOptions && styleOptions.font ? String(styleOptions.font) : input.style.fontFamily,
        color: styleOptions && styleOptions.color ? String(styleOptions.color) : input.style.color,
        size: Number.isFinite(Number(styleOptions && styleOptions.size)) ? Number(styleOptions.size) : 14
      };
      const line = document.createElement("div");
      line.textContent = resolved.text;
      if (klass) line.className = klass;
      line.style.display = "block";
      line.style.padding = "0 8px 0 8px";
      line.style.minHeight = "28px";
      line.style.boxSizing = "border-box";
      line.style.fontFamily = resolved.font;
      line.style.fontSize = resolved.size ? `${Math.min(Math.max(Number(resolved.size), 8), 64)}px` : input.style.fontSize;
      line.style.lineHeight = input.style.lineHeight;
      line.style.whiteSpace = "pre-wrap";
      line.style.color = resolved.color;

      // Insert before the inputRow so the input remains the last element
      if (output.contains(inputRow)) {
        output.insertBefore(line, inputRow);
      } else {
        output.appendChild(line);
      }
      output.scrollTop = output.scrollHeight;
      input.scrollIntoView();
      return createLineHandle(line, resolved.text, { font: resolved.font, color: resolved.color, size: resolved.size });
    }

    function printError(err) {
      printLine(String(err), "err");
    }

    function listActiveThreadRows() {
      const snapshot = window.protectedGlobals.getTaskManagerSnapshot();
      const rows = snapshot && Array.isArray(snapshot.flat) ? snapshot.flat : [];
      return rows.filter((row) => row && row.pid !== null && row.pid !== undefined && row.pid !== '' && String(row.status || '').toLowerCase() !== 'terminated');
    }

    function killThreadByPid(targetPid) {
      if (!targetPid && targetPid !== 0) return false;
      const pid = Number(targetPid);
      if (!Number.isFinite(pid)) return false;
      return !!window.protectedGlobals.killProcess(pid, 'terminal-thread-kill');
    }

    async function runPermissionUpdate(pathValue, permArg, passwordValue) {
      if (passwordValue === null || String(passwordValue) === '') {
        printError('Password required to change permissions.');
        return;
      }
      const normalizedPerm = String(permArg || '').toLowerCase();
      const isDefault = normalizedPerm === 'default';
      const read = normalizedPerm.includes('r');
      const write = normalizedPerm.includes('w');
      const targetPath = resolveTerminalPath(pathValue, cwd);
      try {
        const res = await window.protectedGlobals.zmcdpost({
          password: String(passwordValue),
          updatePathPermission: {
            path: targetPath,
            default: isDefault,
            perm: isDefault ? undefined : { read, write },
          }
        });
        if (res && res.success) printLine(isDefault ? 'Permission reset to default' : 'Permission updated');
        else printError(res && res.error ? String(res.error) : 'Failed to update permission');
      } catch (e) { printError(e.message || String(e)); }
    }

    function parseQuotedPath(cmdline) {
      if (!cmdline || !String(cmdline)) return null;
      const tokens = tokenize(String(cmdline));
      if (tokens.length < 2) return null;
      return tokens[1];
    }

    function tokenize(cmdline) {
      // shell-like tokenizer: splits on spaces except inside quote pairs, and supports
      // escaped quotes as part of the argument value.
      const res = [];
      let cur = "";
      let quoteChar = null;
      let esc = false;
      for (let i = 0; i < cmdline.length; i++) {
        const ch = cmdline[i];
        if (esc) {
          cur += ch;
          esc = false;
          continue;
        }
        if (ch === "\\") {
          esc = true;
          continue;
        }
        if ((ch === '"' || ch === "'") && quoteChar !== ch) {
          if (!quoteChar) {
            quoteChar = ch;
            continue;
          }
        }
        if ((ch === '"' || ch === "'") && quoteChar === ch) {
          quoteChar = null;
          continue;
        }
        if (!quoteChar && /\s/.test(ch)) {
          if (cur !== "") {
            res.push(cur);
            cur = "";
          }
          continue;
        }
        cur += ch;
      }
      if (cur !== "") res.push(cur);
      return res;
    }

    function parseJsonOrKvArgs(rawArgs) {
      const items = Array.isArray(rawArgs) ? rawArgs : (rawArgs === undefined || rawArgs === null ? [] : [rawArgs]);
      if (items.length === 0) return {};

      const out = {};
      const assign = (key, value) => {
        if (!key || typeof key !== 'string') return;
        out[key] = value;
      };

      const maybeParseSingle = (text) => {
        if (!text || typeof text !== 'string') return null;
        const trimmed = text;
        if (!trimmed) return null;
        try {
          const parsed = JSON.parse(trimmed);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
        } catch (e) {}

        const compact = trimmed.replace(/^\[|\]$/g, '').replace(/^\{|\}$/g, '');
        if (compact && /["'].*["']\s*:\s*["'].*["']/.test(compact)) {
          const pairs = {};
          const re = /["']([^"']+)["']\s*:\s*(["'])(.*?)\2|["']([^"']+)["']\s*:\s*([^,\]}]+)/g;
          let m;
          while ((m = re.exec(compact)) !== null) {
            const key = m[1] || m[4];
            const value = m[3] ?? m[5];
            if (key) pairs[key] = String(value);
          }
          if (Object.keys(pairs).length) return pairs;
        }
        return null;
      };

      for (const item of items) {
        if (item === undefined || item === null) continue;
        const text = String(item);
        if (!text) continue;

        const parsed = maybeParseSingle(text);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          Object.assign(out, parsed);
          continue;
        }

        const eq = text.indexOf('=');
        if (eq > 0) {
          const key = text.slice(0, eq);
          const value = text.slice(eq + 1);
          assign(key, value);
          continue;
        }

        // Bare arguments are exposed as boolean true in self.args, even when the
        // original token contains escaped whitespace or quote characters.
        assign(text, true);
      }
      return out;
    }

    // worker-related helpers
    function normalizeCloudPath(pathValue) {
      if (pathValue === undefined || pathValue === null) return '/';
      const value = String(pathValue).replace(/\\/g, '/');
      if (!value) return '/';
      const parts = [];
      for (const part of value.split('/')) {
        if (!part || part === '.') continue;
        if (part === '..') {
          if (parts.length) parts.pop();
          continue;
        }
        parts.push(part);
      }
      return '/' + parts.join('/');
    }

    function normalizeVfsPath(path) {
      if (!path && path !== "") return "";
      return normalizeCloudPath(path);
    }

    function resolveTerminalPath(pathValue, baseDir = cwd) {
      const raw = (pathValue === undefined || pathValue === null) ? '' : String(pathValue);
      if (!raw) return normalizeCloudPath(String(baseDir || '/'));
      const base = normalizeCloudPath(String(baseDir || '/'));
      const candidate = raw.startsWith('/') ? raw : (base === '/' ? '/' + raw : base + '/' + raw);
      return normalizeCloudPath(candidate);
    }

    function toDisplayPath(absPath, baseDir = cwd) {
      const abs = normalizeCloudPath(absPath);
      const base = normalizeCloudPath(String(baseDir || '/'));
      if (abs === base) return '.';
      if (abs.startsWith(base + '/')) return abs.slice(base.length + 1) || '.';
      return abs;
    }

    function getAppRootFromPath(pathValue) {
      const raw = typeof pathValue === 'string' ? pathValue : '';
      if (!raw || raw === '/' || raw === '.') return '/';
      const normalized = normalizeCloudPath(raw);
      return normalized;
    }

    function isSystemFilesAccessiblePath(pathValue) {
      const normalized = normalizeCloudPath(pathValue);
      return normalized === '/systemfiles' || normalized.startsWith('/systemfiles/');
    }

    function canAccessWorkerPath(target, appRoot, op = 'readFolder') {
      const normalizedTarget = normalizeCloudPath(target);
      const normalizedAppRoot = normalizeCloudPath(appRoot && String(appRoot) ? getAppRootFromPath(appRoot) : '/');

      // App-command workers may access their own package folder, including writes.
      if (normalizedAppRoot !== '/' && isPathUnderRoot(normalizedTarget, normalizedAppRoot)) return true;
      const allowedOps = new Set(['readFolder', 'folderExists', 'fileExists']);
      if (isSystemFilesAccessiblePath(normalizedTarget) && !allowedOps.has(op)) return false;
      return true;
    }

    function isPathUnderRoot(path, root) {
      if (typeof path !== 'string' || typeof root !== 'string') return false;
      const npath = normalizeVfsPath(path);
      const nroot = normalizeVfsPath(root);
      if (!nroot) return true;
      return npath === nroot || npath.startsWith(nroot + '/');
    }

    function resolveWorkerPath(p, appRoot) {
      if (!appRoot || String(appRoot) === '' || String(appRoot) === '/') {
        if (p === undefined || p === null || p === '') return '/';
        const s = String(p);
        return normalizeVfsPath(s.startsWith('/') ? s : '/' + s);
      }
      const base = getAppRootFromPath(appRoot);
      if (p === undefined || p === null || p === '') return normalizeVfsPath(base === '/' ? '/' : base);
      const s = String(p);
      if (s === '/') return '/';
      if (s.startsWith('/')) return normalizeVfsPath(s);
      return normalizeVfsPath(base + '/' + s);
    }

    function resolveCommandScriptPath(srcValue, appInfo) {
      if (srcValue === undefined || srcValue === null || String(srcValue) === '') return null;
      const appRoot = appInfo && appInfo.path ? String(appInfo.path) : (appInfo && appInfo.id ? `/systemfiles/runtime/apps/${String(appInfo.id)}` : '/');
      const normalizedRoot = normalizeCloudPath(appRoot || '/');
      const raw = String(srcValue);
      const relative = raw.startsWith('/') ? raw.replace(/^\/+/, '') : raw;
      if (!relative) return normalizedRoot;
      return normalizeCloudPath(normalizedRoot === '/' ? '/' + relative : normalizedRoot + '/' + relative);
    }

    function findMatchingCommand(apps, commandName, preferredAppId) {
      const matches = [];
      for (const app of apps) {
        if (!app || !Array.isArray(app.commands)) continue;
        if (preferredAppId && String(app.id || '') !== String(preferredAppId)) continue;
        for (const command of app.commands) {
          if (!command || !command.name) continue;
          if (command.name === commandName) matches.push({ app, command });
        }
      }
      return matches;
    }

    async function spawnWorkerFromScript(scriptText, appRoot, initialArgs) {
      if (!scriptText) throw new Error('No script');
      const seededArgs = (initialArgs && typeof initialArgs === 'object') ? initialArgs : [];
      // Build worker bootstrap that provides a simple `api` proxy to the app
      const bootstrap = `
        (() => {
          const __initialArgs = ${JSON.stringify(seededArgs)};
          let _reqId = 0;
          const _pending = new Map();
          const _promptPending = new Map();
          const _lineHandles = new Map();
          function nextId(){ return String(++_reqId); }
          function makeLineHandle(id, initialText, initialArgs) {
            const handle = {
              id,
              text: String(initialText ?? ''),
              font: initialArgs && initialArgs.font ? String(initialArgs.font) : '',
              color: initialArgs && initialArgs.color ? String(initialArgs.color) : '',
              size: Number.isFinite(Number(initialArgs && initialArgs.size)) ? Number(initialArgs.size) : null,
              rewriteLine: function (...args) {
                const spec = {
                  text: args[0] !== undefined && args[0] !== null ? String(args[0]) : this.text,
                  font: args[1] !== undefined && args[1] !== null ? String(args[1]) : this.font,
                  color: args[2] !== undefined && args[2] !== null ? String(args[2]) : this.color,
                  size: Number.isFinite(Number(args[3])) ? Number(args[3]) : this.size,
                }
                postMessage({ type: 'lineUpdate', id, text: spec.text, font: spec.font, color: spec.color, size: spec.size });
                this.text = spec.text;
                this.font = spec.font;
                this.color = spec.color;
                this.size = spec.size;
                return this;
              },
              update: function (...args) {
                return this.rewriteLine(...args);
              },
            };
            _lineHandles.set(id, handle);
            return handle;
          }
          const __resolveStartArgs = (value) => {
            if (Array.isArray(value)) return value.slice();
            if (value && typeof value === 'object') return value;
            return [];
          };
          self._startArgs = __resolveStartArgs(__initialArgs);
          self.currentWorkingDir = "${cwd}";
          // convenience alias for worker scripts
          self.args = self._startArgs;
          const _nativeClose = (typeof self.close === 'function') ? self.close.bind(self) : null;
          function log(msg){ postMessage({type:'log', msg: String(msg)}); }
          function exit(code){ postMessage({type:'done', code: code || 0}); if(_nativeClose) _nativeClose(); }
          // override close inside worker so calls to self.close() notify the main thread first
          try { if (_nativeClose) { self.close = function(){ postMessage({type:'done'}); _nativeClose(); }; } } catch(e) {}
          let networkAllowed = ${window.protectedGlobals.statusData.wifiEnabled};
          let workerNetworkAllowed = () => { return networkAllowed; };
          const nativeFetch = (typeof self.fetch === 'function') ? self.fetch.bind(self) : null;
          const nativeXHR = (typeof self.XMLHttpRequest === 'function') ? self.XMLHttpRequest : null;
          const nativeWebSocket = (typeof self.WebSocket === 'function') ? self.WebSocket.bind(self) : null;

          if (nativeFetch) {
            Object.defineProperty(self, 'fetch', {
              value: function (...args) {
                if (!workerNetworkAllowed()) {
                  return Promise.reject(new TypeError('Network request blocked.'));
                }
                return nativeFetch(...args);
              },
              writable: false,
              configurable: false,
            });
          }

          if (nativeXHR) {
            function GuardedXHR(...args) {
              const xhr = new nativeXHR(...args);
              const nativeOpen = xhr.open.bind(xhr);
              xhr.open = function (...openArgs) {
                if (!workerNetworkAllowed()) {
                  throw new Error('XHR blocked.');
                }
                return nativeOpen(...openArgs);
              };
              return xhr;
            }
            Object.defineProperty(self, 'XMLHttpRequest', {
              value: GuardedXHR,
              writable: false,
              configurable: false,
            });
          }

          if (nativeWebSocket) {
            Object.defineProperty(self, 'WebSocket', {
              value: function (...args) {
                if (!workerNetworkAllowed()) {
                  throw new Error('WebSocket connection blocked.');
                }
                return new nativeWebSocket(...args);
              },
              writable: false,
              configurable: false,
            });
          }

          const _watchHandles = new Map();
          const resolveWatchTarget = (value) => {
            if (typeof value === 'string') return value;
            if (value && typeof value === 'object') {
              if (typeof value.path === 'string') return value.path;
              if (typeof value.value === 'string') return value.value;
            }
            return '';
          };
          self.api = {
            readFile: (path, opts) => { const id = nextId(); postMessage({type:'api', id, op:'readFile', path, opts}); return new Promise((res, rej)=>_pending.set(id,{res,rej})); },
            writeFile: (path, content, opts) => { const id = nextId(); postMessage({type:'api', id, op:'writeFile', path, content, opts}); return new Promise((res, rej)=>_pending.set(id,{res,rej})); },
            readFolder: (path, opts)=>{ const id = nextId(); postMessage({type:'api', id, op:'readFolder', path, opts}); return new Promise((res, rej)=>_pending.set(id,{res,rej})); },
            fileExists: (path)=>{ const id = nextId(); postMessage({type:'api', id, op:'fileExists', path}); return new Promise((res, rej)=>_pending.set(id,{res,rej})); },
            folderExists: (path)=>{ const id = nextId(); postMessage({type:'api', id, op:'folderExists', path}); return new Promise((res, rej)=>_pending.set(id,{res,rej})); },
            deleteFile: (path, opts)=>{ const id = nextId(); postMessage({type:'api', id, op:'deleteFile', path, opts}); return new Promise((res, rej)=>_pending.set(id,{res,rej})); },
            deleteFolder: (path, opts)=>{ const id = nextId(); postMessage({type:'api', id, op:'deleteFolder', path, opts}); return new Promise((res, rej)=>_pending.set(id,{res,rej})); },
            writeFolder: (path)=>{ const id = nextId(); postMessage({type:'api', id, op:'writeFolder', path}); return new Promise((res, rej)=>_pending.set(id,{res,rej})); },
            renameFile: (path, newName)=>{ const id = nextId(); postMessage({type:'api', id, op:'renameFile', path, newName}); return new Promise((res, rej)=>_pending.set(id,{res,rej})); },
            renameFolder: (path, newName)=>{ const id = nextId(); postMessage({type:'api', id, op:'renameFolder', path, newName}); return new Promise((res, rej)=>_pending.set(id,{res,rej})); },
            pasteFile: (destination, clipboard, opts)=>{ const id = nextId(); postMessage({type:'api', id, op:'pasteFile', path: destination, clipboard, opts}); return new Promise((res, rej)=>_pending.set(id,{res,rej})); },
            pasteFolder: (destination, clipboard, opts)=>{ const id = nextId(); postMessage({type:'api', id, op:'pasteFolder', path: destination, clipboard, opts}); return new Promise((res, rej)=>_pending.set(id,{res,rej})); },
            launchApp: (appId, args = []) => { const id = nextId(); postMessage({type:'api', id, op:'launchApp', appId, args}); return new Promise((res, rej)=>_pending.set(id,{res,rej})); },
            watchFile: (pathOrHandle, callback, options = {}) => {
              const watchId = nextId();
              const target = resolveWatchTarget(pathOrHandle);
              const watch = {
                id: watchId,
                close: () => {
                  _watchHandles.delete(watchId);
                  postMessage({ type: 'api', id: nextId(), op: 'cancelWatch', watchId });
                },
              };
              _watchHandles.set(watchId, { callback, watch });
              postMessage({ type: 'api', id: watchId, op: 'watchFile', path: target, key: (pathOrHandle && typeof pathOrHandle === 'object' && typeof pathOrHandle.key === 'string') ? pathOrHandle.key : undefined, options });
              return watch;
            },
            watchFolder: (pathOrHandle, callback, options = {}) => {
              const watchId = nextId();
              const target = resolveWatchTarget(pathOrHandle);
              const watch = {
                id: watchId,
                close: () => {
                  _watchHandles.delete(watchId);
                  postMessage({ type: 'api', id: nextId(), op: 'cancelWatch', watchId });
                },
              };
              _watchHandles.set(watchId, { callback, watch });
              postMessage({ type: 'api', id: watchId, op: 'watchFolder', path: target, key: (pathOrHandle && typeof pathOrHandle === 'object' && typeof pathOrHandle.key === 'string') ? pathOrHandle.key : undefined, options });
              return watch;
            },
            closeWatch: (watchId) => {
              const handle = _watchHandles.get(watchId);
              if (!handle) return false;
              handle.watch.close();
              return true;
            },
            clearAllWatchers: () => {
              for (const [watchId] of Array.from(_watchHandles.keys())) {
                const handle = _watchHandles.get(watchId);
                if (handle && handle.watch && typeof handle.watch.close === 'function') handle.watch.close();
              }
              _watchHandles.clear();
              postMessage({ type: 'api', id: nextId(), op: 'clearAllWatchers' });
              return true;
            },
            getUserStorageUsage: () => {
              const id = nextId();
              postMessage({ type: 'api', id, op: 'getUserStorageUsage' });
              return new Promise((res, rej) => _pending.set(id, { res, rej }));
            },
            repairQuotaCache: () => {
              const id = nextId();
              postMessage({ type: 'api', id, op: 'repairQuotaCache' });
              return new Promise((res, rej) => _pending.set(id, { res, rej }));
            },
            setAskUserBeforeClose: (value) => {
              const enabled = !!value;
              postMessage({ type: 'api', id: nextId(), op: 'setAskUserBeforeClose', value: enabled });
              return enabled;
            },
            writeline: function (...args) {
              const id = nextId();
              const spec = {
                text: args[0] !== undefined && args[0] !== null ? String(args[0]) : '',
                font: args[1] !== undefined && args[1] !== null ? String(args[1]) : '',
                color: args[2] !== undefined && args[2] !== null ? String(args[2]) : '',
                size: Number.isFinite(Number(args[3])) ? Number(args[3]) : null,
              }
              postMessage({ type: 'lineCreate', id, text: spec.text, font: spec.font, color: spec.color, size: spec.size });
              return makeLineHandle(id, spec.text, spec);
            },
            prompt: (message, options = {}) => {
              const id = nextId();
              postMessage({ type: 'prompt', id, message: String(message ?? ''), options: options || {} });
              return new Promise((res, rej) => _promptPending.set(id, { res, rej }));
            },
            getStartArgs: ()=>{ return self._startArgs || {}; },
            // provide cwd info for worker scripts (relative and full)
            cwd: ()=>(self.currentWorkingDir || ''),
            getAvailableAppsToLaunch: () => {
              const id = nextId();
              postMessage({ type: 'api', id, op: 'getAvailableAppsToLaunch' });
              return new Promise((res, rej) => _pending.set(id, { res, rej }));
            },
            getSystemVersion: () => {
              const id = nextId();
              postMessage({ type: 'api', id, op: 'getSystemVersion' });
              return new Promise((res, rej) => _pending.set(id, { res, rej }));
            },
            getRuntimeOrigin: () => {
              const id = nextId();
              postMessage({ type: 'api', id, op: 'getRuntimeOrigin' });
              return new Promise((res, rej) => _pending.set(id, { res, rej }));
            }
          };
          self.addEventListener('message', (ev)=>{
            const d = ev.data;
            if (!d) return;
            if (d.type === 'start') {
              const nextArgs = d.args !== undefined ? d.args : __initialArgs;
              self._startArgs = __resolveStartArgs(nextArgs);
              self.args = self._startArgs;
              self.currentWorkingDir = d.cwd || '';
              return;
            }
            if (typeof d.allowNetwork === 'boolean') {
                networkAllowed = d.allowNetwork;
            }
            if (d.type === 'onkill') {
              const graceMs = Number(d.graceMs) || 3000;
              if (typeof self.onkill === 'function') {
                try {
                  self.onkill({ type: 'onkill', graceMs });
                } catch (err) {
                  postMessage({type:'log', msg: 'onkill callback failed: ' + String(err)});
                  postMessage({type:'done'});
                  if (_nativeClose) _nativeClose();
                }
                return;
              }
              postMessage({type:'done'});
              if (_nativeClose) _nativeClose();
              return;
            }
            if (d.type === 'promptResponse') {
              const pending = _promptPending.get(d.id);
              if (!pending) return;
              pending.res(d.value ?? '');
              _promptPending.delete(d.id);
              return;
            }
            if (d.type === 'watchEvent') {
              const watchEntry = _watchHandles.get(d.watchId);
              if (!watchEntry || typeof watchEntry.callback !== 'function') return;
              try {
                watchEntry.callback(d.payload);
              } catch (err) {
                postMessage({ type: 'log', msg: 'watch callback failed: ' + String(err) });
              }
              return;
            }
            if (d.type === 'apiResult') {
              const p = _pending.get(d.id);
              if (!p) return;
              const result = d.result;
              p.res(result);
              _pending.delete(d.id);
            }
          });
        })();
      `;

      const full = bootstrap + '\n' + scriptText;
      const blob = new Blob([full], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      const worker = new Worker(url, { source: 'Terminal' });
      worker.__objUrl = url;
      const lineHandles = new Map();

      const startArgs = (initialArgs && typeof initialArgs === 'object' && !Array.isArray(initialArgs)) ? initialArgs : (Array.isArray(initialArgs) ? initialArgs : []);
      worker.postMessage({ type: 'start', args: startArgs, cwd: (cwd || '/'), content: (Array.isArray(startArgs) && startArgs.length>0) ? startArgs[0] : undefined });

      const applyLineMessage = (payload) => {
        const id = payload && payload.id;
        const text = payload && payload.text !== undefined ? String(payload.text) : '';
        const font = payload && payload.font ? String(payload.font) : input.style.fontFamily;
        const color = payload && payload.color ? String(payload.color) : input.style.color;
        const size = payload && Number.isFinite(Number(payload.size)) ? Number(payload.size) : null;
        let handle = id ? lineHandles.get(id) : null;
        if (!handle) {
          const line = document.createElement('div');
          line.style.display = 'block';
          line.style.paddingLeft = '8px';
          handle = createLineHandle(line, text, { font, color, size });
          if (id) lineHandles.set(id, handle);
          if (output.contains(inputRow)) output.insertBefore(line, inputRow); else output.appendChild(line);
        }
        handle.update(text, font, color, size);
        output.scrollTop = output.scrollHeight;
        return handle;
      };

      // main-thread proxy for worker API
      const postWorkerApiResult = (id, result) => {
        let stream = null;
        if (result instanceof ReadableStream) {
          stream = result;
        } else if (result.fileContent instanceof ReadableStream) {
          stream = result.fileContent;
        }

        const payload = { type: 'apiResult', id, result };
        if (stream) {
          worker.postMessage(payload, [stream]);
        } else {
          worker.postMessage(payload);
        }
      };

      worker.onmessage = async (ev) => {
        const d = ev.data;
        if (!d || typeof d !== 'object') return;
        if (d.type === 'log') {
          printLine(String(d.msg || ''));
          return;
        }
        if (d.type === 'lineCreate' || d.type === 'lineUpdate') {
          applyLineMessage(d);
          return;
        }
        if (d.type === 'styledLog') {
          printLine(String(d.text || ''), '', { color: d.color || '', size: d.size || null, font: d.font || '' });
          return;
        }
        if (d.type === 'prompt') {
          const promptMessage = String(d.message || 'Input');
          workerPrompt = { id: d.id, message: promptMessage, worker };
          output.insertBefore(document.createTextNode(''), inputRow);
          printLine(promptMessage);
          // If the worker provided a prefill, put it into the input for inline editing
          try {
            if (d.options && typeof d.options.prefill !== 'undefined') {
              input.textContent = String(d.options.prefill || '');
              // move caret to end
              try {
                const sel = window.getSelection();
                const range = document.createRange();
                range.selectNodeContents(input);
                range.collapse(false);
                sel.removeAllRanges();
                sel.addRange(range);
              } catch (e) {}
            }
          } catch (e) {}
          updatePromptVisibility();
          try {
            input.focus({ preventScroll: true });
          } catch (e) {
            try { input.focus(); } catch (e2) {}
          }
          return;
        }
        if (d.type === 'api') {
          const id = d.id;
          const op = d.op;
          try {
            let result;
            if (op === 'getUserStorageUsage') {
              result = await window.protectedGlobals.getUserStorageUsage();
              postWorkerApiResult(id, result);
              return;
            }
            if (op === 'repairQuotaCache') {
              result = await window.protectedGlobals.repairQuotaCache();
              postWorkerApiResult(id, result);
              return;
            }
            if (op === 'setAskUserBeforeClose') {
              askUserBeforeClose = !!d.value;
              instance.askUserBeforeClose = askUserBeforeClose;
              result = { ok: true, value: askUserBeforeClose };
              postWorkerApiResult(id, result);
              return;
            }
            if (op === 'getAvailableAppsToLaunch') {
              result = JSON.parse(JSON.stringify(window.protectedGlobals.apps));
              postWorkerApiResult(id, result);
              return;
            }
            if (op === 'getSystemVersion') {
              result = window.protectedGlobals.statusData.systemVersion;
              postWorkerApiResult(id, result);
              return;
            }
            if (op === 'getRuntimeOrigin') {
              result = window.protectedGlobals.goldenbodywebsite;
              postWorkerApiResult(id, result);
              return;
            }
            if (op === 'watchFile' || op === 'watchFolder') {
              const rawPath = d.path || '';
              const target = typeof rawPath === 'string' ? rawPath : (rawPath && typeof rawPath === 'object' && typeof rawPath.path === 'string' ? rawPath.path : '');
              const resolvedTarget = target ? resolveWorkerPath(target, appRoot) : resolveWorkerPath('', appRoot);
              const watchWrapper = op === 'watchFile'
                ? window.protectedGlobals.WatchFile(resolvedTarget, (payload) => {
                    worker.postMessage({ type: 'watchEvent', watchId: id, payload });
                  }, d.options || {})
                : window.protectedGlobals.WatchFolder(resolvedTarget, (payload) => {
                    worker.postMessage({ type: 'watchEvent', watchId: id, payload });
                  }, d.options || {});

              if (!extern.terminalWorkerWatches) {
                extern.terminalWorkerWatches = new Map();
              }
              extern.terminalWorkerWatches.set(id, watchWrapper);
              result = { watchId: id };
            } else if (op === 'cancelWatch') {
              const watch = extern.terminalWorkerWatches && extern.terminalWorkerWatches.get(d.watchId);
              if (watch && typeof watch.close === 'function') watch.close();
              if (extern.terminalWorkerWatches) {
                extern.terminalWorkerWatches.delete(d.watchId);
              }
              result = { closed: true, watchId: d.watchId };
            } else if (op === 'clearAllWatchers') {
              if (extern.terminalWorkerWatches) {
                for (const watch of Array.from(extern.terminalWorkerWatches.values())) {
                  try { if (watch && typeof watch.close === 'function') watch.close(); } catch (e) {}
                }
                extern.terminalWorkerWatches.clear();
              }
              result = { cleared: true };
            } else {
              const target = d.path || (d.payload && d.payload.path) || '';
              const clipboardtarget = d?.clipboard?.path;
              let resolved;
              let resolvedClipboard;
              try {
                const profileMainKey = window.protectedGlobals.userProfile.mainKey;
                let isAdminApp = false;
                try {
                  const appsList = window.protectedGlobals.apps;
                  const normalizedAppRoot = normalizeCloudPath(String(appRoot || '/'));
                  for (const a of appsList) {
                    if (!a || !a.path) continue;
                    try {
                      const apath = normalizeCloudPath(String(a.path || '/'));
                      if (apath === normalizedAppRoot && a.requestAdminPerm && a.verified) {
                        isAdminApp = true;
                        break;
                      }
                    } catch (e) {}
                  }
                } catch (e) {}

                if (isAdminApp) {
                  if (target === undefined || target === null || String(target) === '') resolved = '/';
                  else {
                    const s = String(target);
                    resolved = normalizeVfsPath(s.startsWith('/') ? s : '/' + s);
                    resolvedClipboard = clipboardtarget ? normalizeVfsPath(String(clipboardtarget).startsWith('/') ? String(clipboardtarget) : '/' + String(clipboardtarget)) : null;
                  }
                } else {
                  if (profileMainKey && String(appRoot || '').includes('/' + profileMainKey) && target && !String(target).startsWith('/')) {
                    resolved = normalizeVfsPath('/' + String(target));
                    resolvedClipboard = clipboardtarget ? normalizeVfsPath('/' + String(clipboardtarget)) : null;
                  } else {
                    resolved = resolveWorkerPath(target, appRoot);
                    resolvedClipboard = clipboardtarget ? resolveWorkerPath(clipboardtarget, appRoot) : null;
                  }
                }
              } catch (e) {
                resolved = resolveWorkerPath(target, appRoot);
                resolvedClipboard = clipboardtarget ? resolveWorkerPath(clipboardtarget, appRoot) : null;
              }
              if (['readFile','writeFile','readFolder','fileExists','folderExists','deleteFile','deleteFolder','writeFolder','renameFile','renameFolder','pasteFile','pasteFolder'].includes(op)) {
                let skipAccessCheck = false;
                try {
                  const appsList = window.protectedGlobals.apps;
                  const normalizedAppRoot = normalizeCloudPath(String(appRoot || '/'));
                  for (const a of appsList) {
                    if (!a || !a.path) continue;
                    try {
                      const apath = normalizeCloudPath(String(a.path || '/'));
                      if (apath === normalizedAppRoot && a.requestAdminPerm && a.verified) {
                        skipAccessCheck = true;
                        break;
                      }
                    } catch (e) {}
                  }
                } catch (e) {}

                if (!skipAccessCheck) {
                  const normalizedResolved = normalizeCloudPath(resolved || '');
                  if (!canAccessWorkerPath(normalizedResolved, appRoot, op)) {
                    throw new Error('Path not allowed: ' + String(target));
                  }

                  if (op === 'pasteFile' || op === 'pasteFolder') {
                    if (!resolvedClipboard) {
                      throw new Error('Invalid clipboard data');
                    }
                    const normalizedClipboard = normalizeCloudPath(String(resolvedClipboard || ''));
                    if (!canAccessWorkerPath(normalizedClipboard, appRoot, op)) {
                      throw new Error('Path not allowed: ' + String(clipboardtarget));
                    }
                  }
                }
              }
              switch (op) {
                case 'readFile': result = await window.protectedGlobals.ReadFile(resolved, d.opts || { text: true, direct: true }); break;
                case 'writeFile': result = await window.protectedGlobals.WriteFile(resolved, d.content, d.opts || { text: true, replace: true }); break;
                case 'readFolder': result = await window.protectedGlobals.ReadFolder(resolved, d.opts || {}); break;
                case 'fileExists': result = await window.protectedGlobals.FileExists(resolved); break;
                case 'folderExists': result = await window.protectedGlobals.FolderExists(resolved); break;
                case 'deleteFile': result = await window.protectedGlobals.DeleteFile(resolved, d.opts); break;
                case 'deleteFolder': result = await window.protectedGlobals.DeleteFolder(resolved, d.opts); break;
                case 'writeFolder': result = await window.protectedGlobals.WriteFolder(resolved); break;
                case 'renameFile': result = await window.protectedGlobals.RenameFile(resolved, d.newName); break;
                case 'renameFolder': result = await window.protectedGlobals.RenameFolder(resolved, d.newName); break;
                case 'pasteFile': result = await window.protectedGlobals.PasteFile(resolved, { path: resolvedClipboard }, d.opts); break;
                case 'pasteFolder': result = await window.protectedGlobals.PasteFolder(resolved, { path: resolvedClipboard }, d.opts); break;
                case 'launchApp': {
                  const appId = d.appId ? String(d.appId) : '';
                  if (!appId) throw new Error('Missing appId');
                  const args = Array.isArray(d.args) ? d.args : (d.args === undefined ? [] : [d.args]);
                  result = await window.protectedGlobals.launchApp(appId, args);
                  break;
                }
                default: throw new Error('Unknown op ' + op);
              }
            }
            postWorkerApiResult(id, result);
          } catch (e) {
            postWorkerApiResult(id, { error: String(e && e.message ? e.message : e) });
          }
        }
      };

      return worker;
    }

    async function handleCommand(cmdline) {
      if (!cmdline || !cmdline) return;
      const commandText = String(cmdline);
      const parts = tokenize(commandText);
      if (parts.length === 0) return;
      // Keep command case as-typed to make commands case-sensitive
      const cmd = parts[0];

      // If a worker is active, only allow control commands
      if (terminalBusy) {
        if (cmd === 'kill' || cmd === 'stop') {
          killActiveProcess({ graceful: terminalWorkerGracefulKill });
          return;
        }
        printError('A Process is Live Right Now, Please Wait or Kill it by Ctrl+C.');
        return;
      }

      renderCommandEcho(commandText);

      // builtins
      if (cmd === "help") {
        printLine("Built-in commands: help, echo, clear, cat, ls, read, write, rm [-p|--permanent], mkdir, mv, perm, getperm, apps, installedapps, open, worker, procs, killproc, killall, kill");
        // list custom app commands
        const appCmds = [];
        (window.protectedGlobals.apps || []).forEach(a => {
          (a.commands || []).forEach(c => appCmds.push({ app: a.id, name: c.name }));
        });
        if (appCmds.length) {
          printLine("\nApp commands:");
          appCmds.forEach(ac => printLine(` - ${ac.app} ${ac.name}`));
          printLine("Use <appId> <command> to run an app command, if appId, argument name, or any arguments you want to pass to the command contains spaces, wrap it in double quotes. if it contains double quotes, escape them with a backslash (\\\").");
        }
        printLine("Use open <appId> to launch an app. Type <appId> by itself to list its commands.");
        return;
      }

      if (cmd === 'open') {
        const appId = parseQuotedPath(cmdline) || parts[1] || '';
        if (!appId) {
          printError('Usage: open <appId>');
          return;
        }
        const appToOpen = (window.protectedGlobals.apps || []).find(a => (a.id || '') === String(appId));
        if (!appToOpen) {
          printError(`Unknown app: ${appId}`);
          return;
        }
        try {
          await window.protectedGlobals.launchApp(appToOpen.id);
          printLine(`Launched ${appToOpen.id}`);
        } catch (launchErr) {
          printError('Failed to launch app: ' + String(launchErr));
        }
        return;
      }

      if (cmd === 'kill' || cmd === 'stop') {
        const targetArg = parts[1];
        if (targetArg && Number.isFinite(Number(targetArg))) {
          const ok = killThreadByPid(Number(targetArg));
          printLine(ok ? `Process ${targetArg} terminated` : `No active process with id ${targetArg}`);
          return;
        }
        if (terminalWorker) {
          await killActiveProcess({ graceful: terminalWorkerGracefulKill });
          return;
        }
        printError('Usage: kill <pid> or kill while a worker is active');
        return;
      }

      if (cmd === "clear") {
        // Remove all printed lines but preserve the inputRow
        const savedInput = inputRow;
        output.innerHTML = "";
        output.appendChild(savedInput);
        return;
      }

      if (cmd === "echo") {
        printLine(parts.slice(1).join(" "));
        return;
      }

      if (cmd === "apps" || cmd === "installedapps") {
        const apps = window.protectedGlobals.apps || [];
        const idWidth = Math.max(2, ...apps.map(a => String(a.id || '').length));
        printLine(`ID${' '.repeat(idWidth - 2 + 2)}LABEL`);
        printLine(`${'-'.repeat(idWidth)}  ${'-'.repeat(5)}`);
        apps.forEach(a => {
          const id = String(a.id || '');
          printLine(`${id}${' '.repeat(idWidth - id.length + 2)}${a.label || ''}`);
        });
        return;
      }

      if (cmd === 'procs' || cmd === 'threads' || cmd === 'ps') {
        const rows = listActiveThreadRows();
        if (!rows.length) {
          printLine('No active processes');
          return;
        }
        rows.forEach((row) => {
          const pid = row.pid ?? row.processId ?? row.id ?? 'unknown';
          const title = row.title || row.label || row.name || row.type || 'process';
          const status = row.status || 'running';
          const type = row.type || row.processKind || row.sourceType || 'process';
          printLine(`${pid} | ${type} | ${status} | ${title}`);
        });
        return;
      }

      if (cmd === 'killproc' || cmd === 'killthread') {
        const targetPid = Number(parts[1]);
        if (!Number.isFinite(targetPid)) {
          printError('Usage: killproc <pid>');
          return;
        }
        const ok = killThreadByPid(targetPid);
        printLine(ok ? `Process ${targetPid} terminated` : `No active process with id ${targetPid}`);
        return;
      }

      if (cmd === 'killall' || cmd === 'killallthreads') {
        const rows = listActiveThreadRows();
        if (!rows.length) {
          printLine('No active processes to kill');
          return;
        }
        // Only attempt to kill positive numeric PIDs (ignore sentinel or invalid pids)
        const pids = rows.map(r => Number(r.pid ?? r.processId ?? r.id)).filter(p => Number.isFinite(p) && p > 0);
        if (!pids.length) {
          printLine('No active processes to kill');
          return;
        }
        let count = 0;
        for (const pid of pids) {
          try {
            const killed = killThreadByPid(pid);
            if (killed) count += 1;
          } catch (e) {}
        }
        if (!count) {
          printLine('No active processes were terminated');
        } else {
          printLine(`Terminated ${count} active process${count === 1 ? '' : 'es'}`);
        }
        return;
      }

      if (cmd === 'pwd') {
        printLine(String(cwd || '/'));
        return;
      }

      if (cmd === 'cd') {
        const pathArg = parseQuotedPath(cmdline) || parts[1] || '';
        if (!pathArg) { cwd = '/'; printLine(cwd); return; }
        try {
          const target = resolveTerminalPath(pathArg, cwd);
          const exists = await waitForFsResponse(window.protectedGlobals.FolderExists(target));
          if (!exists) { printError('No such directory: ' + target); return; }
          cwd = target;
          printLine(cwd);
        } catch (e) { printError(e.message || String(e)); }
        return;
      }

      if (cmd === "cat") {
        // require path in quotes
        const path = parseQuotedPath(cmdline) || parts[1];
        if (!path) {
          printError('Usage: cat "<path>"  (path must be in double quotes)');
          return;
        }
        try {
          const targetPath = resolveTerminalPath(path, cwd);
          const txt = await waitForFsResponse(window.protectedGlobals.ReadFile(targetPath, { text: true, direct: true }));
          printLine(String(txt || ""));
        } catch (e) {
          printError(e.message || String(e));
        }
        return;
      }

      async function waitForFsResponse(task, message = 'Waiting for FS to respond...') {
        const pending = Promise.resolve(task);
        let settled = false;
        const timer = setTimeout(() => {
          if (!settled) printLine(message);
        }, 2000);
        try {
          return await pending;
        } finally {
          settled = true;
          clearTimeout(timer);
        }
      }

      function formatDate(ts) {
        if (!ts) return "";
        try {
          const d = new Date(Number(ts));
          return d.toLocaleString();
        } catch (e) {
          return String(ts);
        }
      }
      if (cmd === "ls") {
        const path = parseQuotedPath(cmdline) || parts[1] || cwd || "/";
        try {
          const targetPath = resolveTerminalPath(path, cwd);
          const listing = await waitForFsResponse(window.protectedGlobals.ReadFolder(targetPath, { detail: true }));
          if (Array.isArray(listing)) {
            const rows = listing.map(i => ({
              name: toDisplayPath(i.path, targetPath),
              type: i.type === "folder" ? "DIR" : "FILE",
              size: Number.isFinite(i.size) ? String(i.size) : "--",
              modified: formatDate(i.mtime)
            }));
            const nameWidth = Math.max(4, ...rows.map(row => row.name.length));
            const typeWidth = Math.max(4, ...rows.map(row => row.type.length));
            const sizeWidth = Math.max(4, ...rows.map(row => row.size.length));
            printLine(`NAME${' '.repeat(nameWidth - 4 + 2)}TYPE${' '.repeat(typeWidth - 4 + 2)}SIZE${' '.repeat(sizeWidth - 4 + 2)}MODIFIED`);
            printLine(`${'-'.repeat(nameWidth)}  ${'-'.repeat(typeWidth)}  ${'-'.repeat(sizeWidth)}  ${'-'.repeat(8)}`);
            rows.forEach(row => {
              printLine(`${row.name}${' '.repeat(nameWidth - row.name.length + 2)}${row.type}${' '.repeat(typeWidth - row.type.length + 2)}${row.size}${' '.repeat(sizeWidth - row.size.length + 2)}${row.modified}`);
            });
          }
        } catch (e) {
          printError(e.message || String(e));
        }
        return;
      }
      
      if (cmd === 'read') {
        const pathArg = parseQuotedPath(cmdline) || parts[1];
        if (!pathArg) { printError('Usage: read "<path>"'); return; }
        try {
          const targetPath = resolveTerminalPath(pathArg, cwd);
          const txt = await waitForFsResponse(window.protectedGlobals.ReadFile(targetPath, { text: true, direct: true }));
          printLine(String(txt || ''));
        } catch (e) { printError(e.message || String(e)); }
        return;
      }

      if (cmd === 'write') {
        // write "<path>" "content"
        const tokens = tokenize(cmdline);
        if (tokens.length < 3) { printError('Usage: write "<path>" "content"'); return; }
        const pathArg = tokens[1];
        const content = tokens.slice(2).join(' ');
        try {
          const targetPath = resolveTerminalPath(pathArg, cwd);
          await waitForFsResponse(window.protectedGlobals.WriteFile(targetPath, content, { replace: true }));
          printLine('Wrote ' + targetPath);
        } catch (e) { printError(e.message || String(e)); }
        return;
      }

      if (cmd === 'rm') {
        const tokens = tokenize(cmdline);
        const permanent = tokens.slice(1).some(arg => arg === '--permanent' || arg === '-p');
        const pathArg = tokens.slice(1).find(arg => arg !== '--permanent' && arg !== '-p');
        if (!pathArg) { printError('Usage: rm [-p|--permanent] "<path>"'); return; }
        try {
          const targetPath = resolveTerminalPath(pathArg, cwd);
          const result = await waitForFsResponse(window.protectedGlobals.DeleteFile(targetPath, { permanent }));
          if (result.success) {
            printLine((permanent ? 'Permanently deleted ' : 'Deleted ') + targetPath);
          } else {
            printError(result.error || 'Failed to delete: ' + targetPath);
          }
        } catch (e) { printError(e.message || String(e)); }
        return;
      }

      if (cmd === 'mkdir') {
        const pathArg = parseQuotedPath(cmdline) || parts[1];
        if (!pathArg) { printError('Usage: mkdir "<path>"'); return; }
        try {
          const targetPath = resolveTerminalPath(pathArg, cwd);
          await waitForFsResponse(window.protectedGlobals.WriteFolder(targetPath));
          printLine('Created folder ' + targetPath);
        } catch (e) { printError(e.message || String(e)); }
        return;
      }

      if (cmd === 'mv') {
        // mv "<source>" "dest"  -- move a file (or rename within same folder)
        const tokens = tokenize(cmdline);
        if (tokens.length < 3) { printError('Usage: mv "<source>" "dest"'); return; }
        const srcArg = tokens[1];
        const destArg = tokens.slice(2).join(' ');
        const srcPath = resolveTerminalPath(srcArg, cwd);
        const destPath = resolveTerminalPath(destArg, cwd);
        try {
          const srcIsFile = await waitForFsResponse(window.protectedGlobals.FileExists(srcPath));
          const srcIsFolder = await waitForFsResponse(window.protectedGlobals.FolderExists(srcPath));
          if (!srcIsFile && !srcIsFolder) { printError('Source does not exist: ' + srcPath); return; }
          let result;
          if (srcIsFile) result = await waitForFsResponse(window.protectedGlobals.PasteFile(destPath, { path: srcPath }, { move: true }));
          if (srcIsFolder) result = await waitForFsResponse(window.protectedGlobals.PasteFolder(destPath, { path: srcPath }, { move: true }));
          if (!result.success) { printError(result.error || 'Failed to move file: ' + srcPath); return; }
          printLine('Moved ' + toDisplayPath(srcPath, cwd) + ' -> ' + toDisplayPath(destPath, cwd));
        } catch (e) { printError(e.message || String(e)); }
        return;
      }

      if (cmd === 'getperm') {
        const path = parseQuotedPath(cmdline) || parts[1];
        if (!path) { printError('Usage: getperm "<path>"'); return; }
        try {
          const targetPath = resolveTerminalPath(path, cwd);
          const res = await window.protectedGlobals.zmcdpost({ getPerm: { path: targetPath } });
          if (res && res.success) {
            const perms = res.permissions || { read: true, write: true };
            const mode = `${perms.read ? 'r' : ''}${perms.write ? 'w' : ''}` || 'none';
            printLine(`${targetPath}: ${mode}`);
          } else {
            printError(res && res.error ? String(res.error) : 'Failed to get permission');
          }
        } catch (e) { printError(e.message || String(e)); }
        return;
      }

      if (cmd === 'perm' || cmd === 'chmod') {
        // perm "<path>" rw|r|w|
        const path = parseQuotedPath(cmdline) || parts[1];
        if (parts.length < 3) { printError('Usage: perm "<path>" <r|w|rw|none|default>'); return; }
        if (!path) { printError('Usage: perm "<path>" <r|w|rw|none|default>'); return; }
        const m = cmdline.match(/\s(\w+)\s*$/);
        const permArg = m ? m[1] : '';
        if (permArg !== 'r' && permArg !== 'w' && permArg !== 'rw' && permArg !== 'none' && permArg !== 'default') { printError('Usage: perm "<path>" <r|w|rw|none|default>'); return; }
        awaitingPasswordPrompt = { path, permArg };
        printLine('Password:');
        return;
      }
      if (cmd === 'cp' || cmd === 'copy') {
        // cp "<source>" "dest"
        const tokens = tokenize(cmdline);
        if (tokens.length < 3) { printError('Usage: cp "<source>" "dest"'); return; }
        const srcArg = tokens[1];
        const destArg = tokens.slice(2).join(' ');
        try {
          const srcPath = resolveTerminalPath(srcArg, cwd);
          const destPath = resolveTerminalPath(destArg, cwd);
          const srcIsFile = await waitForFsResponse(window.protectedGlobals.FileExists(srcPath));
          const srcIsFolder = await waitForFsResponse(window.protectedGlobals.FolderExists(srcPath));
          let result;
          if (srcIsFile) result = await waitForFsResponse(window.protectedGlobals.PasteFile(destPath, { path: srcPath }));
          if (srcIsFolder) result = await waitForFsResponse(window.protectedGlobals.PasteFolder(destPath, { path: srcPath }));
          if (!result.success) { printError(result.error || 'Failed to copy file: ' + srcPath); return; }
          printLine('Copied ' + toDisplayPath(srcPath, cwd) + ' -> ' + toDisplayPath(destPath, cwd));
          return;
        } catch (e) { printError(e.message || String(e)); }
        return;
      }
      if (cmd === 'worker') {
        // worker "<scriptPath>"
        // Built-in terminal workers are intentionally unrestricted so they can act as a
        // full cloud-drive helper; app-command workers remain scoped to their app folder.
        const workerArgs = tokenize(cmdline).slice(1).filter(v => v !== undefined && v !== null && String(v) !== '');
        const workerPath = workerArgs[0] ? String(workerArgs[0]) : '';
        const scriptPath = workerPath || null;
        if (!workerPath) { printError('Usage: worker "<scriptPath>"'); return; }
        try {
          askUserBeforeClose = false;
          instance.askUserBeforeClose = false;
          terminalBusy = true;
          updatePromptVisibility();
          let worker;
          const resolvedScriptPath = scriptPath ? resolveTerminalPath(scriptPath, cwd) : null;
          const txt = await window.protectedGlobals.ReadFile(resolvedScriptPath, { text: true, direct: true });
          if (!root.isConnected) {
            return;
          }
          const workerStartArgs = parseJsonOrKvArgs(workerArgs.slice(1));
          // record explicit source for process listing
          try { instance.options = instance.options || {}; instance.options.source = workerPath || resolvedScriptPath; instance.options._sourceInferred = false; } catch (e) {}
          try { worker = await spawnWorkerFromScript(String(txt || ''), null, workerStartArgs); } catch (e) { printError('Failed to spawn worker: ' + String(e)); terminalBusy = false; updatePromptVisibility(); return; }
          bindTerminalWorkerLifecycle(worker, scriptPath);
          const trackedPid = getTrackedWorkerPid(worker);
          if (trackedPid) worker.__terminalWorkerPid = trackedPid;
          terminalWorker = worker;
          return;
        } catch (e) { printError(e.message || String(e)); terminalBusy = false; terminalWorker = null; updatePromptVisibility(); }
      }
      // App commands are app-scoped and must be invoked as: <appId> <cmd> [args...]
      const apps = window.protectedGlobals.apps || [];
      // Support invoking as: <appId> <cmd> [args...]
      if (parts.length >= 2) {
        const appIdCandidate = parts[0];
        const appMatch = apps.find(a => (a.id || '') === String(appIdCandidate || ''));
        if (appMatch) {
          if (!appMatch.commands || !Array.isArray(appMatch.commands) || appMatch.commands.length === 0) {
            printError(`This app has no command available: ${appMatch.id}`);
            return;
          }
          const cmdCandidate = parts[1];
          const exactMatches = findMatchingCommand([appMatch], cmdCandidate, appMatch.id);
          if (exactMatches.length === 0) {
            const names = (appMatch.commands || []).map(c => (c.name || ''));
            const levenshtein = (a, b) => {
              const m = a.length, n = b.length;
              const dp = Array.from({length: m+1}, () => new Array(n+1).fill(0));
              for (let i=0;i<=m;i++) dp[i][0]=i;
              for (let j=0;j<=n;j++) dp[0][j]=j;
              for (let i=1;i<=m;i++) for (let j=1;j<=n;j++) {
                const cost = a[i-1]===b[j-1]?0:1;
                dp[i][j] = Math.min(dp[i-1][j]+1, dp[i][j-1]+1, dp[i-1][j-1]+cost);
              }
              return dp[m][n];
            };
            let best = {name: '', d: Infinity};
            for (const n of names) {
              const d = levenshtein(cmdCandidate, n.toLowerCase());
              if (d < best.d) best = { name: n, d };
            }
            if (best.d < Infinity) {
              printError(`Command ${parts[1]} doesn't exist for ${appMatch.id}; closest command is: ${best.name}`);
            } else {
              printError(`Command ${parts[1]} doesn't exist for ${appMatch.id}`);
            }
            return;
          }

          const target = exactMatches[0];
          const cmdArgs = parts.slice(2);
          const kvArgs = parseJsonOrKvArgs(cmdArgs);
          try {
            const scriptPath = resolveCommandScriptPath(target.command.src, target.app);
            if (scriptPath) {
              const content = await window.protectedGlobals.ReadFile(scriptPath, { text: true, direct: true });
              const isJs = String(scriptPath || '').toLowerCase().endsWith('.js') || String(content || '').startsWith('(function') || String(content || '').includes('self.api') || String(content || '').includes('globalThis');
              askUserBeforeClose = false;
              instance.askUserBeforeClose = false;
              terminalBusy = true;
              updatePromptVisibility();
              if (!root.isConnected) {
                return;
              }
              terminalWorkerGracefulKill = Boolean(target.command.receive_onkill_handler);
              let worker;
              const appRoot = target.app && target.app.path ? target.app.path : getAppRootFromPath(scriptPath);
              if (isJs) worker = await spawnWorkerFromScript(String(content || ''), appRoot, kvArgs);
              else worker = await spawnWorkerFromScript(`self.addEventListener('message',(e)=>{ if (e.data && e.data.type==='start') { postMessage({type:'log', msg: e.data.content || ''}); postMessage({type:'done'}); } });`, appRoot, [String(content || '')]);
              try { instance.options = instance.options || {}; instance.options.source = `${target.app.id}:${target.command.name}`; instance.options._sourceInferred = false; } catch (e) {}
              bindTerminalWorkerLifecycle(worker, `${target.app.id}:${target.command.name}`);
              const trackedPid = getTrackedWorkerPid(worker);
              if (trackedPid) worker.__terminalWorkerPid = trackedPid;
              terminalWorker = worker;
              return;
            }
            if (target.command.src) {
              await window.protectedGlobals.launchApp(target.app.id, target.command.src);
              printLine(`Launched ${target.app.id} ${target.command.src}`);
              return;
            }
            await window.protectedGlobals.launchApp(target.app.id);
            printLine(`Launched ${target.app.id}`);
            return;
          } catch (e) {
            terminalBusy = false;
            terminalWorker = null;
            terminalWorkerGracefulKill = false;
            updatePromptVisibility();
            printError(e.message || String(e));
            return;
          }
        }
      }

      // A bare app ID lists that app's commands. Apps must be launched explicitly with open <appId>.
      const appById = apps.find(a => (a.id || '') === String(cmd || ''));
      if (appById && parts.length === 1) {
        const commands = Array.isArray(appById.commands) ? appById.commands : [];
        if (!commands.length) {
          printLine(`${appById.id} has no commands`);
          return;
        }
        printLine(`Commands for ${appById.id}:`);
        commands.forEach(command => {
          if (command && command.name) printLine(` - ${command.name}`);
        });
        return;
      }

      printError('Unknown command: ' + cmd + ' (type help)');
    }

      // keyboard handling: Enter runs command, Up/Down for history, Tab for path autocomplete
    const history = [];
    let historyIndex = 0;

    function getInputCaretIndex() {
      try {
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return String(input.textContent || '').length;
        const range = sel.getRangeAt(0);
        const preRange = document.createRange();
        preRange.selectNodeContents(input);
        preRange.setEnd(range.startContainer, range.startOffset);
        return preRange.toString().length;
      } catch (e) {
        return String(input.textContent || '').length;
      }
    }

    function moveInputCaretToIndex(index) {
      try {
        const sel = window.getSelection();
        const range = document.createRange();
        const textNode = input.firstChild || document.createTextNode('');
        if (!input.firstChild) input.appendChild(textNode);
        const maxPos = textNode.textContent ? textNode.textContent.length : 0;
        const pos = Math.max(0, Math.min(Number(index) || 0, maxPos));
        range.setStart(textNode, pos);
        range.setEnd(textNode, pos);
        sel.removeAllRanges();
        sel.addRange(range);
        input.focus({ preventScroll: true });
      } catch (e) {}
    }

    function setInputText(txt, caretPos = null) {
      const text = txt === undefined || txt === null ? '' : String(txt);
      input.textContent = text;
      const target = caretPos === null ? text.length : caretPos;
      requestAnimationFrame(() => {
        moveInputCaretToIndex(target);
      });
    }

    function escapeAutocompleteToken(value, quoteChar = null) {
      let out = String(value ?? '');
      if (quoteChar === "'") {
        return out.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      }
      if (quoteChar === '"') {
        return out.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      }
      return out
        .replace(/\\/g, '\\\\')
        .replace(/ /g, '\\ ')
        .replace(/'/g, "\\'")
        .replace(/"/g, '\\"');
    }

    async function autocompletePath() {
      const full = String(input.textContent || "");
      if (!full) return;

      const caretIndex = getInputCaretIndex();
      const beforeCaret = full.slice(0, caretIndex);
      const afterCaret = full.slice(caretIndex);
      const lastWhitespace = Math.max(beforeCaret.lastIndexOf(' '), beforeCaret.lastIndexOf('\n'), beforeCaret.lastIndexOf('\t'));
      const activeToken = beforeCaret.slice(lastWhitespace + 1);
      if (!activeToken) return;

      const tokenStart = lastWhitespace + 1;
      let valueText = activeToken;
      let prefixText = '';
      let quoteChar = null;
      const eqIndex = valueText.lastIndexOf('=');
      if (eqIndex >= 0) {
        prefixText = valueText.slice(0, eqIndex + 1);
        valueText = valueText.slice(eqIndex + 1);
      }

      if ((valueText.startsWith('"') || valueText.startsWith("'")) && valueText.length > 1) {
        quoteChar = valueText[0];
        valueText = valueText.slice(1);
      }

      if (!valueText) return;
      if (quoteChar && valueText.includes(quoteChar)) return;

      let parentText = '';
      if (valueText.endsWith('/')) {
        parentText = valueText;
        valueText = '';
      } else {
        const lastSlash = valueText.lastIndexOf('/');
        if (lastSlash >= 0) {
          parentText = valueText.slice(0, lastSlash + 1);
          valueText = valueText.slice(lastSlash + 1);
        }
      }

      const parentPath = resolveTerminalPath(parentText || '.', cwd);
      const prefix = valueText;

      try {
        const listing = await window.protectedGlobals.ReadFolder(parentPath);
        if (!Array.isArray(listing)) return;
        const matches = listing
          .map((x) => typeof x === 'string' ? x : (x && (x.name || x.path || x.filename || '')))
          .filter((name) => String(name).startsWith(prefix));

        if (matches.length === 1) {
          const matchName = String(matches[0]);
          const escapedMatchName = escapeAutocompleteToken(matchName, quoteChar);
          const completed = (parentText || '') + escapedMatchName;
          const replacement = prefixText + (quoteChar || '') + completed;
          const rebuilt = beforeCaret.slice(0, tokenStart) + replacement + afterCaret;
          const caretPos = beforeCaret.slice(0, tokenStart).length + replacement.length;
          setInputText(rebuilt, caretPos);
        } else if (matches.length > 1) {
          printLine('Suggestions: ' + matches.join(' '));
        }
      } catch (e) { /* ignore */ }
    }

    // Prevent default Enter behavior (inserting a newline) and run command instead
    input.addEventListener('keydown', async (ev) => {
      if ((ev.key === 'c' || ev.key === 'C') && (ev.ctrlKey) && terminalBusy) {
        ev.preventDefault();
        await killActiveProcess({ graceful: terminalWorkerGracefulKill });
        input.innerText = '';
        return;
      }
      if (ev.key === 'Enter') {
        // Shift+Enter should insert a newline in the contentEditable instead of executing
        if (ev.shiftKey) {
          ev.preventDefault();
          document.execCommand('insertLineBreak');
          return;
        }
        ev.preventDefault();
        const value = String(input.textContent || "");
        if (awaitingPasswordPrompt) {
          const pending = awaitingPasswordPrompt;
          awaitingPasswordPrompt = null;
          input.innerText = '';
          updatePromptVisibility();
          await runPermissionUpdate(pending.path, pending.permArg, value);
          return;
        }
        if (workerPrompt) {
          const pendingPrompt = workerPrompt;
          workerPrompt = null;
          input.innerText = '';
          updatePromptVisibility();
          try {
            pendingPrompt.worker.postMessage({ type: 'promptResponse', id: pendingPrompt.id, value: value || '' });
          } catch (e) {}
          return;
        }
        if (value) {
          history.push(value);
          historyIndex = history.length;
        }
        input.innerText = '';
        updatePromptVisibility();
        await handleCommand(value);
      } else if (ev.key === 'Tab') {
        ev.preventDefault();
        await autocompletePath();
      } else if (ev.key === 'ArrowUp') {
        if (workerPrompt || awaitingPasswordPrompt) return;
        ev.preventDefault();
        if (history.length === 0) return;
        if (historyIndex > 0) historyIndex -= 1;
        setInputText(history[historyIndex] || '');
      } else if (ev.key === 'ArrowDown') {
        if (workerPrompt || awaitingPasswordPrompt) return;
        ev.preventDefault();
        if (history.length === 0) return;
        if (historyIndex < history.length - 1) historyIndex += 1;
        else { historyIndex = history.length; setInputText(''); return; }
        setInputText(history[historyIndex] || '');
      }
    });

    const cleanupInstance = async () => {
      if (terminalWorker) {
        await killActiveProcess({ graceful: terminalWorkerGracefulKill });
      }
      clearInterval(workerWatchInterval);
    };

    const workerWatchInterval = setInterval(() => {
      if (!terminalWorker) return;
      const pid = getTrackedWorkerPid(terminalWorker);
      const processStillExists = pid && window.protectedGlobals.__processRuntime && (window.protectedGlobals.__processRuntime.processObjectsByPid || {})[String(pid)];
      if (!processStillExists) {
        finalizeTerminalWorker(terminalWorker, 'external-stop');
      }
    }, 250);

    updatePromptVisibility();

    const originalCloseWindow = typeof instance.closeWindow === 'function' ? instance.closeWindow.bind(instance) : null;
    instance.closeWindow = async function (force = false) {
      if (instance.askUserBeforeClose && !force) {
        const confirmed = await window.protectedGlobals.showConfirmDialog(
          'Close Terminal',
          'Are you sure you want to close this terminal window? Any active process will be terminated.',
          'Close',
          'Cancel',
        );
        if (!confirmed) return false;
      }
      if (force) {
        instance.askUserBeforeClose = false;
        askUserBeforeClose = false;
      }
      await cleanupInstance();
      if (originalCloseWindow) return originalCloseWindow(force);
      if (root && root.remove) root.remove();
      return true;
    };
    // clicking in the output usually focuses the prompt, but avoid stealing
    // focus when the user is selecting text. Use preventScroll to avoid
    // jumping the viewport.
    output.addEventListener('click', (ev) => {
      try {
        const sel = typeof window.getSelection === 'function' ? window.getSelection() : null;
        const hasSelection = sel && String(sel.toString() || '').length > 0;
        // If the user clicked while text is selected, do not change focus.
        if (hasSelection) return;
        // Only focus on single clicks to reduce interference with double-click selection.
        if (ev && typeof ev.detail === 'number' && ev.detail !== 1) return;
      } catch (e) {}
    });
    return instance;
  } catch (err) {
    console.error('terminal app failed to start', err);
    alert('Terminal failed to start: ' + String(err));
  }
};