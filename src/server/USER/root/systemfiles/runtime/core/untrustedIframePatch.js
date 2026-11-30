"use strict";
(() => {
let __dragstripHeight = 28;
const exitPointerLock = document.exitPointerLock.bind(document);
(() => {
// 1. Keep a state variable and store original network APIs
let networkAllowed = window.networkAllowed || false; 
const _originalFetch = window.fetch;
const _originalXHR = window.XMLHttpRequest;
const _originalWebSocket = window.WebSocket;
// 2. Override Fetch API
let fetch = function(...args) {
if (!networkAllowed) {
    return Promise.reject(new TypeError("Network request blocked."));
}
return _originalFetch.apply(this, args);
};

// 3. Override XMLHttpRequest (XHR)
let XHR = function() {
const xhr = new _originalXHR();
const _originalOpen = xhr.open;

xhr.open = function(...args) {
    if (!networkAllowed) {
    throw new Error("XHR blocked.");
    }
    return _originalOpen.apply(this, args);
};
return xhr;
};

// 4. Override WebSockets
let WS = function(...args) {
if (!networkAllowed) {
    throw new Error("WebSocket connection blocked.");
}
return new _originalWebSocket(...args);
};

// 5. Listen for the toggle message from your main page switch
window.addEventListener('message', (event) => {
if (event.data && typeof event.data.allowNetwork === 'boolean') {
    networkAllowed = event.data.allowNetwork;
}
});
Object.defineProperty(window, 'fetch', { value: fetch, writable: false, configurable: false });
Object.defineProperty(window, 'XMLHttpRequest', { value: XHR, writable: false, configurable: false });
Object.defineProperty(window, 'WebSocket', { value: WS, writable: false, configurable: false });
window.lockAPI = (api, parent) => {
    Object.defineProperty(parent, api, {
        get: function () {
            throw new Error("Access to " + api + " is Banned.");
        },
        set: function () {
            throw new Error("Access to " + api + " is Banned.");
        },
        configurable: false,
    });
};
})();

(function () {
    const buildWorkerBootstrap = function (scriptURL) {
        const sourceUrl = scriptURL == null ? "" : String(scriptURL);
        const sourceLiteral = JSON.stringify(sourceUrl);
        return [
            "(function () {",
            "  self.Worker = undefined;",
            "  self.SharedWorker = undefined;",
            "  const blockFetch = function () { return Promise.reject(new TypeError('Network request blocked.')); };",
            "  const blockXHR = function () { throw new Error('XHR blocked.'); };",
            "  const blockWebSocket = function () { throw new Error('WebSocket connection blocked.'); };",
            "  self.fetch = blockFetch;",
            "  self.XMLHttpRequest = function GuardedXHR() { return blockXHR(); };",
            "  self.WebSocket = function GuardedWebSocket() { return blockWebSocket(); };",
            "  const __sourceUrl = " + sourceLiteral + ";",
            "  if (__sourceUrl) {",
            "    try { importScripts(__sourceUrl); } catch (err) { throw err; }",
            "  }",
            "})();",
        ].join("\n");
    };

    const NativeWorker = window.Worker;
    if (NativeWorker) {
        const WrappedWorker = function WrappedWorker(scriptURL, options) {
            const sourceUrl = scriptURL == null ? "" : String(scriptURL);
            const wrappedUrl = URL.createObjectURL(new Blob([buildWorkerBootstrap(sourceUrl)], { type: 'text/javascript' }));
            const worker = options ? new NativeWorker(wrappedUrl, options) : new NativeWorker(wrappedUrl);
            return worker;
        };
        WrappedWorker.prototype = NativeWorker.prototype;
        Object.defineProperty(window, 'Worker', {
            value: WrappedWorker,
            writable: true,
            configurable: true,
        });
    }
})();

(function () {
    const fileInputBlockedMessage = "File input creation is blocked.";
    const iframeBlockedMessage = "Creation or insertion of iframe elements is blocked.";

    const isFileTypeValue = (value) => typeof value === 'string' && value.toLowerCase() === 'file';
    const isIframeTagName = (tagName) => typeof tagName === 'string' && String(tagName).toLowerCase() === 'iframe';
    const isFileInputHtml = (value) => {
        if (typeof value !== 'string') return false;
        return /<input\b(?:(?:"[^"]*"|'[^']*'|[^>])*?)\btype\s*=\s*(?:["']?\s*file\s*["']?)\b/i.test(value)
            || /<input\b[^>]*\btype\s*=\s*(?:["']?)\s*file\s*(?:["']?)\b/i.test(value);
    };
    const isFileInputElement = (node) => {
        if (!node || typeof node !== 'object') return false;
        const tagName = typeof node.tagName === 'string' ? String(node.tagName).toLowerCase() : '';
        if (tagName !== 'input') return false;
        return isFileTypeValue(node.type) || isFileTypeValue(typeof node.getAttribute === 'function' ? node.getAttribute('type') : null);
    };
    const isIframeElement = (node) => {
        if (!node || typeof node !== 'object') return false;
        return isIframeTagName(node.tagName) || (typeof HTMLIFrameElement !== 'undefined' && node instanceof HTMLIFrameElement);
    };

    try {
        const observer = new MutationObserver((mutations) => {
            for (const mutation of mutations) {
                if (mutation.addedNodes && mutation.addedNodes.length) {
                    for (const node of Array.from(mutation.addedNodes)) {
                        try {
                            if (isFileInputElement(node) || isIframeElement(node)) {
                                node.remove();
                                continue;
                            }
                            if (node && node.querySelectorAll) {
                                const list = node.querySelectorAll('input, iframe');
                                for (const candidate of Array.from(list)) {
                                    if (isFileInputElement(candidate) || isIframeElement(candidate)) {
                                        candidate.remove();
                                    }
                                }
                            }
                        } catch (e) {}
                    }
                }
            }
        });
        observer.observe(document.documentElement || document, { childList: true, subtree: true });
    } catch (e) {}
})();
window.lockAPI("showOpenFilePicker", window);
window.lockAPI("showSaveFilePicker", window);
window.lockAPI("showDirectoryPicker", window);
window.lockAPI("indexedDB", window);
window.lockAPI("localStorage", window);
window.lockAPI("sessionStorage", window);
window.lockAPI("caches", window);
window.lockAPI("cookie", document);
window.lockAPI('write', document);
window.lockAPI('writeln', document);

let createRequestId;
(function () {
    let __goldenbodyRequestCounter = 0;
    createRequestId = () => {
        return ++__goldenbodyRequestCounter;
    };
})();

const __appWatchRegistry = new Map();
const registerWatchHandle = (watch) => {
    if (!watch || !watch.id) return watch;
    __appWatchRegistry.set(watch.id, watch);
    return watch;
};
const unregisterWatchHandle = (watchId) => {
    const watch = __appWatchRegistry.get(watchId);
    if (watch) __appWatchRegistry.delete(watchId);
    return watch || null;
};
const closeWatchById = (watchId) => {
    const watch = unregisterWatchHandle(watchId);
    if (!watch || typeof watch.close !== 'function') return false;
    watch.close();
    return true;
};
const clearAllWatchers = () => {
    for (const watchId of Array.from(__appWatchRegistry.keys())) {
        closeWatchById(watchId);
    }
};

const normalizePathInput = (pathOrHandle) => {
    let path = pathOrHandle;
    let key = undefined;
    if (pathOrHandle && typeof pathOrHandle === "object" && typeof pathOrHandle.path === "string") {
        path = pathOrHandle.path;
        if (typeof pathOrHandle.key === "string") {
            key = pathOrHandle.key;
        }
    } else if (typeof pathOrHandle !== "string") {
        throw new Error("Invalid path or handle. Must be a string or an object with a 'path' property.");
    }
    return { path, key };
};

const createRequestMessageHandler = (requestId, resolve, reject) => {
    return function handleMessage(event) {
        if (!event || !event.data || typeof event.data !== "object") {
            return;
        }
        if (event.data.requestId !== requestId) {
            return;
        }

        window.removeEventListener("message", handleMessage);

        if (event.data.error) {
            reject(new Error(event.data.error));
            return;
        }
        if (event.data.result === "Permission denied") {
            reject(new Error("Permission denied"));
            return;
        }

        const result = event.data.result ?? event.data.openFilePickerResult ?? event.data.showSaveFilePickerResult ?? event.data.showDirectoryPickerResult;

        resolve(result);
    };
};
window.alert = function (message) {
    window.parent.postMessage({alert: true, message}, '*');
};
window.__goldenbodyAPI = {
    readFile: async (pathOrHandle, options) => {
        const { path, key } = normalizePathInput(pathOrHandle);
        let requestId = createRequestId();
        window.parent.postMessage({readFile: true, path, key, options, requestId}, '*');
        return new Promise((resolve, reject) => {
            const handleMessage = createRequestMessageHandler(requestId, resolve, reject);
            window.addEventListener('message', handleMessage);
        });
    },

    writeFile: async (pathOrHandle, content, options) => {
        const { path, key } = normalizePathInput(pathOrHandle);
        let requestId = createRequestId();
        window.parent.postMessage({writeFile: true, path, content, key, options, requestId}, '*');
        return new Promise((resolve, reject) => {
            const handleMessage = createRequestMessageHandler(requestId, resolve, reject);
            window.addEventListener('message', handleMessage);
        });
    },

    writeFolder: async (pathOrHandle, options) => {
        const { path, key } = normalizePathInput(pathOrHandle);
        let requestId = createRequestId();
        window.parent.postMessage({writeFolder: true, path, key, options, requestId}, '*');
        return new Promise((resolve, reject) => {
            const handleMessage = createRequestMessageHandler(requestId, resolve, reject);
            window.addEventListener('message', handleMessage);
        });
    },

    readFolder: async (pathOrHandle, options) => {
        const { path, key } = normalizePathInput(pathOrHandle);
        let requestId = createRequestId();
        window.parent.postMessage({readFolder: true, path, key, options, requestId}, '*');
        return new Promise((resolve, reject) => {
            const handleMessage = createRequestMessageHandler(requestId, resolve, reject);
            window.addEventListener('message', handleMessage);
        });
    },

    watchFile: (pathOrHandle, callback, options = {}) => {
        if (typeof callback !== 'function') {
            throw new Error('Callback must be a function');
        }
        const { path, key } = normalizePathInput(pathOrHandle);
        const requestId = createRequestId();
        const listener = (event) => {
            if (!event || !event.data || typeof event.data !== 'object') return;
            if (event.data.requestId !== requestId) return;
            if (!event.data.watchEvent) return;
            if (event.data.error) {
                callback({ error: event.data.error });
                return;
            }
            callback(event.data.payload);
        };
        window.addEventListener('message', listener);
        window.parent.postMessage({ watchFile: true, path, key, options, requestId }, '*');
        const watchHandle = {
            id: requestId,
            close: () => {
                window.removeEventListener('message', listener);
                unregisterWatchHandle(requestId);
                window.parent.postMessage({ cancelWatch: true, requestId }, '*');
            },
        };
        registerWatchHandle(watchHandle);
        return watchHandle;
    },

    watchFolder: (pathOrHandle, callback, options = {}) => {
        if (typeof callback !== 'function') {
            throw new Error('Callback must be a function');
        }
        const { path, key } = normalizePathInput(pathOrHandle);
        const requestId = createRequestId();
        const listener = (event) => {
            if (!event || !event.data || typeof event.data !== 'object') return;
            if (event.data.requestId !== requestId) return;
            if (!event.data.watchEvent) return;
            if (event.data.error) {
                callback({ error: event.data.error });
                return;
            }
            callback(event.data.payload);
        };
        window.addEventListener('message', listener);
        window.parent.postMessage({ watchFolder: true, path, key, options, requestId }, '*');
        const watchHandle = {
            id: requestId,
            close: () => {
                window.removeEventListener('message', listener);
                unregisterWatchHandle(requestId);
                window.parent.postMessage({ cancelWatch: true, requestId }, '*');
            },
        };
        registerWatchHandle(watchHandle);
        return watchHandle;
    },

    closeWatch: (watchId) => {
        if (!watchId) return false;
        return closeWatchById(watchId);
    },

    clearAllWatchers: () => {
        clearAllWatchers();
        return true;
    },

    folderExists: async (pathOrHandle, options) => {
        const { path, key } = normalizePathInput(pathOrHandle);
        let requestId = createRequestId();
        window.parent.postMessage({folderExists: true, path, key, options, requestId}, '*');
        return new Promise((resolve, reject) => {
            const handleMessage = createRequestMessageHandler(requestId, resolve, reject);
            window.addEventListener('message', handleMessage);
        });
    },

    fileExists: async (pathOrHandle, options) => {
        const { path, key } = normalizePathInput(pathOrHandle);
        let requestId = createRequestId();
        window.parent.postMessage({fileExists: true, path, key, options, requestId}, '*');
        return new Promise((resolve, reject) => {
            const handleMessage = createRequestMessageHandler(requestId, resolve, reject);
            window.addEventListener('message', handleMessage);
        });
    },

    deleteFile: async (pathOrHandle, options) => {
        const { path, key } = normalizePathInput(pathOrHandle);
        let requestId = createRequestId();
        window.parent.postMessage({deleteFile: true, path, key, options, requestId}, '*');
        return new Promise((resolve, reject) => {
            const handleMessage = createRequestMessageHandler(requestId, resolve, reject);
            window.addEventListener('message', handleMessage);
        });
    },

    deleteFolder: async (pathOrHandle, options) => {
        const { path, key } = normalizePathInput(pathOrHandle);
        let requestId = createRequestId();
        window.parent.postMessage({deleteFolder: true, path, key, options, requestId}, '*');
        return new Promise((resolve, reject) => {
            const handleMessage = createRequestMessageHandler(requestId, resolve, reject);
            window.addEventListener('message', handleMessage);
        });
    },

    renameFile: async (pathOrHandle, newName, options) => {
        const { path, key } = normalizePathInput(pathOrHandle);
        if (!newName) throw new Error('No new name');
        let requestId = createRequestId();
        window.parent.postMessage({renameFile: true, path, key, newName, options, requestId}, '*');
        return new Promise((resolve, reject) => {
            const handleMessage = createRequestMessageHandler(requestId, resolve, reject);
            window.addEventListener('message', handleMessage);
        });
    },

    renameFolder: async (pathOrHandle, newName, options) => {
        const { path, key } = normalizePathInput(pathOrHandle);
        if (!newName) throw new Error('No new name');
        let requestId = createRequestId();
        window.parent.postMessage({renameFolder: true, path, key, newName, options, requestId}, '*');
        return new Promise((resolve, reject) => {
            const handleMessage = createRequestMessageHandler(requestId, resolve, reject);
            window.addEventListener('message', handleMessage);
        });
    },

    pasteFile: async (destinationOrHandle, clipboard, options) => {
        const { path, key } = normalizePathInput(destinationOrHandle);
        let requestId = createRequestId();
        window.parent.postMessage({pasteFile: true, path, key, clipboard, options, requestId}, '*');
        return new Promise((resolve, reject) => {
            const handleMessage = createRequestMessageHandler(requestId, resolve, reject);
            window.addEventListener('message', handleMessage);
        });
    },

    pasteFolder: async (destinationOrHandle, clipboard, options) => {
        const { path, key } = normalizePathInput(destinationOrHandle);
        let requestId = createRequestId();
        window.parent.postMessage({pasteFolder: true, path, key, clipboard, options, requestId}, '*');
        return new Promise((resolve, reject) => {
            const handleMessage = createRequestMessageHandler(requestId, resolve, reject);
            window.addEventListener('message', handleMessage);
        });
    },

    getUserStorageUsage: async () => {
        let requestId = createRequestId();
        window.parent.postMessage({getUserStorageUsage: true, requestId}, '*');
        return new Promise((resolve, reject) => {
            const handleMessage = createRequestMessageHandler(requestId, resolve, reject);
            window.addEventListener('message', handleMessage);
        });
    },

    repairQuotaCache: async () => {
        let requestId = createRequestId();
        window.parent.postMessage({repairQuotaCache: true, requestId}, '*');
        return new Promise((resolve, reject) => {
            const handleMessage = createRequestMessageHandler(requestId, resolve, reject);
            window.addEventListener('message', handleMessage);
        });
    },

    showOpenFilePicker: async (options = {}) => {
        let requestId = createRequestId();
        window.parent.postMessage({showOpenFilePicker: true, options, requestId}, '*');
        return new Promise((resolve, reject) => {
            const handleMessage = createRequestMessageHandler(requestId, resolve, reject);
            window.addEventListener('message', handleMessage);
        });
    },

    showSaveFilePicker: async (options = {}) => {
        let requestId = createRequestId();
        window.parent.postMessage({showSaveFilePicker: true, options, requestId}, '*');
        return new Promise((resolve, reject) => {
            const handleMessage = createRequestMessageHandler(requestId, resolve, reject);
            window.addEventListener('message', handleMessage);
        });
    },

    showDirectoryPicker: async (options = {}) => {
        let requestId = createRequestId();
        window.parent.postMessage({showDirectoryPicker: true, options, requestId}, '*');
        return new Promise((resolve, reject) => {
            const handleMessage = createRequestMessageHandler(requestId, resolve, reject);
            window.addEventListener('message', handleMessage);
        });
    },

    closeWindow: async (force = false) => {
        clearAllWatchers();
        let requestId = createRequestId();
        window.parent.postMessage({closeWindow: true, force, requestId}, '*');
        return new Promise((resolve, reject) => {
            const handleMessage = createRequestMessageHandler(requestId, resolve, reject);
            window.addEventListener('message', handleMessage);
        });
    },

    launchApp: async (appId, args = []) => {
        if (!appId || typeof appId !== 'string') {
            throw new Error('Invalid appId');
        }
        let requestId = createRequestId();
        window.parent.postMessage({launchApp: true, appId, args, requestId}, '*');
        return new Promise((resolve, reject) => {
            const handleMessage = createRequestMessageHandler(requestId, resolve, reject);
            window.addEventListener('message', handleMessage);
        });
    },

    setInstanceTitle: (title) => {
        window.parent.postMessage({setInstanceTitle: true, title}, '*');
    },

    message: (message, toInstance) => {
        window.parent.postMessage({type: 'message', message: message, toInstance: toInstance}, '*');
    },

    getCurInstanceNum: () => {
        return window.__curInstanceNum__;
    },

    getLiveInstanceIndex: async () => {
        let requestId = createRequestId();
        window.parent.postMessage({getLiveInstanceIndex: true, requestId}, '*');
        return new Promise((resolve, reject) => {
            const handleMessage = (event) => {
                if (!event || !event.data || typeof event.data !== 'object') return;
                if (event.data.requestId !== requestId) return;
                window.removeEventListener('message', handleMessage);
                if (event.data.liveInstanceIndex !== undefined) {
                    resolve(event.data.liveInstanceIndex);
                } else {
                    reject(new Error("Failed to get live instance index."));
                }
            };
            window.addEventListener('message', handleMessage);
        });
    },

    getTheme: () => {
        let requestId = createRequestId();
        window.parent.postMessage({getTheme: true, requestId}, '*');
        return new Promise((resolve, reject) => {
            const handleMessage = (event) => {
                if (event.data.requestId !== requestId) return;
                window.removeEventListener('message', handleMessage);
                resolve(event.data.theme);
            };
            window.addEventListener('message', handleMessage);
        });
    },

    getBounds: () => {
        let requestId = createRequestId();
        window.parent.postMessage({getBounds: true, requestId}, '*');
        return new Promise((resolve, reject) => {
            const handleMessage = createRequestMessageHandler(requestId, resolve, reject);
            window.addEventListener('message', handleMessage);
        });
    },

    setBounds: (bounds) => {
        window.parent.postMessage({setBounds: true, bounds}, '*');
    },
    
    setAskUserBeforeClose: (value) => {
        window.parent.postMessage({setAskUserBeforeClose: true, value}, '*');
    },

    setDragstripVisibility: (visible) => {
        window.__dragstripHidden__ = !visible;
        window.parent.postMessage({setDragstripVisibility: true, visible}, '*');
    },

    setTitlebarVisibility: (visible) => {
        window.parent.postMessage({setTitlebarVisibility: true, visible}, '*');
    },

    setTheme: (theme) => {
        window.parent.postMessage({setTheme: true, theme}, '*');
    },

    getAvailableAppsToLaunch: async () => {
        let requestId = createRequestId();
        window.parent.postMessage({getAvailableAppsToLaunch: true, requestId}, '*');
        return new Promise((resolve, reject) => {
            const handleMessage = createRequestMessageHandler(requestId, resolve, reject);
            window.addEventListener('message', handleMessage);
        });
    },

    getRuntimeOrigin: async () => {
        let requestId = createRequestId();
        window.parent.postMessage({getRuntimeOrigin: true, requestId}, '*');
        return new Promise((resolve, reject) => {
            const handleMessage = createRequestMessageHandler(requestId, resolve, reject);
            window.addEventListener('message', handleMessage);
        });
    },

    Observer: class {
        constructor(callback, type) {
            this.callback = callback;
            this.type = type;
            this.cbwrapper = this.callbackWrapper.bind(this);
            window.addEventListener('message', this.cbwrapper);
        }
        // appName is a const defined in the iframe patch script, which is the app's id
        callbackWrapper(event) {
            if ((event.data.type !== this.type) || ((event.data.channel !== appName) && (event.data.channel !== '*'))) return;
            this.callback(event.data);
        }
        disconnect() {
            window.removeEventListener('message', this.cbwrapper);
        }
        remove() {
            this.disconnect();
        }
    },

    FShandle: class {
        constructor(handle) {
            this.path = handle.path;
            this.key = handle.key;
            this.name = handle.name;
            this.kind = handle.kind;
        }
    }
};
window.addEventListener("click", (e) => {
    window.parent.postMessage({clickOnApp:true}, '*');
});
window.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "escape") {
        exitPointerLock();
    }
    const parts = [];
    if (e.ctrlKey) parts.push("Ctrl");
    if (e.altKey) parts.push("Alt");
    if (e.metaKey) parts.push("Meta");
    if (e.shiftKey) parts.push("Shift");
    const key = e.key === " " ? "Space" : e.key;
    const comboKey = parts.length ? parts.concat(String(key)).join("+") : String(key);

    window.parent.postMessage({
        keydownOnApp: true,
        key: key,
        comboKey: comboKey,
        code: e.code,
        ctrl: e.ctrlKey,
        alt: e.altKey,
        shift: e.shiftKey,
        meta: e.metaKey,
        repeat: e.repeat,
    }, '*');
});
window.addEventListener("keyup", (e) => {
    const parts = [];
    if (e.ctrlKey) parts.push("Ctrl");
    if (e.altKey) parts.push("Alt");
    if (e.metaKey) parts.push("Meta");
    if (e.shiftKey) parts.push("Shift");
    const key = e.key === " " ? "Space" : e.key;
    const comboKey = parts.length ? parts.concat(String(key)).join("+") : String(key);

    window.parent.postMessage({
        keyupOnApp: true,
        key: key,
        comboKey: comboKey,
        code: e.code,
        ctrl: e.ctrlKey,
        alt: e.altKey,
        shift: e.shiftKey,
        meta: e.metaKey,
        repeat: e.repeat,
    }, '*');
});
let __dragPointerId = null;

window.addEventListener("pointerdown", (e) => {
    __dragPointerId = e.pointerId;

    window.parent.postMessage({
        pointerdownOnApp: true,
        pointerId: e.pointerId,
        button: e.button,
        clientX: e.clientX,
        clientY: e.clientY,
        screenX: e.screenX,
        screenY: e.screenY,
        ctrl: e.ctrlKey,
        alt: e.altKey,
        shift: e.shiftKey,
        meta: e.metaKey,
    }, '*');
});

window.addEventListener("pointermove", (e) => {
    // if the pointer is within the dragstrip height, change the cursor to move
    if (window.__dragstripHidden__) {
        if (e.clientY <= __dragstripHeight) {
            e.target.style.cursor = "move";
        } else {
            e.target.style.cursor = "default";
        }
    }
    if (__dragPointerId !== e.pointerId) return;
    window.parent.postMessage({
        pointermoveOnApp: true,
        pointerId: e.pointerId,
        clientX: e.clientX,
        clientY: e.clientY,
        screenX: e.screenX,
        screenY: e.screenY,
        ctrl: e.ctrlKey,
        alt: e.altKey,
        shift: e.shiftKey,
        meta: e.metaKey,
    }, '*');
});

window.addEventListener("pointerup", (e) => {
    if (__dragPointerId !== e.pointerId) return;

    window.parent.postMessage({
        pointerupOnApp: true,
        pointerId: e.pointerId,
        button: e.button,
        clientX: e.clientX,
        clientY: e.clientY,
        screenX: e.screenX,
        screenY: e.screenY,
        ctrl: e.ctrlKey,
        alt: e.altKey,
        shift: e.shiftKey,
        meta: e.metaKey,
    }, '*');

    __dragPointerId = null;
});

window.addEventListener("pointercancel", (e) => {
    if (__dragPointerId !== e.pointerId) return;

    window.parent.postMessage({
        pointercancelOnApp: true,
        pointerId: e.pointerId,
        clientX: e.clientX,
        clientY: e.clientY,
        screenX: e.screenX,
        screenY: e.screenY,
    }, '*');

    __dragPointerId = null;
});

__goldenbodyAPI.setDragThreshold = (options = {}) => {
    window.parent.postMessage({
        setDragThreshold: true,
        options: {
            px: options.px
        }
    }, '*');
};

__goldenbodyAPI.setDragstripHeight = (options = {}) => {
    window.parent.postMessage({
        setDragstripHeight: true,
        options: {
            percent: options.percent,
            px: options.px
        }
    }, '*');
    __dragstripHeight = Number.isFinite(options.percent) ? (window.innerHeight * options.percent) / 100 : options.px;
};
window.userPickedFileHandle = new __goldenbodyAPI.FShandle({path: window.__path__, key: window.__filehandle__});
})();