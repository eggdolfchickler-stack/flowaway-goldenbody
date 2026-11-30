## WHAT THIS IS
FlowAway GoldenBody is a browser-based, OS-like operating environment built with vanilla JavaScript and Node.js. It provides a modular runtime, virtual filesystem, application management system, terminal, and developer APIs.

## Features
- Virtual filesystem: Cloud-based file management with support for file operations, streaming, permissions, and file watchers.
- Application runtime: Installable applications with window management, launch arguments, and background workers.
- Application sandboxing: Restricted iframe applications with permission-controlled access to system APIs.
- Developer APIs: Interfaces for filesystem operations, application communication, window management, and more.
- Terminal: Command execution and application-provided commands backed by JavaScript workers.
- System management: Settings, application permissions, recovery tools, and other operating environment features.

## Technology
- Vanilla JavaScript
- Node.js
- HTML and CSS

The project is independently developed and maintained. Its architecture is designed to let applications and system components work together through a shared runtime and documented interfaces.

## BACKEND SERVER SETUP

- Requirements: Node.js (latest recommended, v24+).
- Install libraries the server needs via npm install:
```bash
npm install
```

- The 1st time you start the server you need to run
```bash
npm run build
```

- Run server:

```bash
node rhsrc/server.js
```

- you can also run with: 
```bash
npm start
```

- You need to make an account named ServerAdmin as that is the server admin account. Its password is used to ban IPs in http(s)://your-url.com/moderation (localhost: http://localhost:8080/moderation)

## CONTACT
For project-related questions: a1462978843@outlook.com, alt email: playminecraft183@outlook.com

# Developer Documentation
**The following documentation describes the application package format, runtime APIs, permissions, sandboxing, and worker system. Please note that this is an overview, to access the latest most accurate docs please make an account on the official FlowAway GoldenBody website and find it in the settings app!**

<h2>App Developer Docs</h2>
<h3>App package layout</h3>
<p>
    Apps live under <code>/systemfiles/runtime/apps/&lt;app-folder&gt;</code>. Every app must include an
    <code>entry.json</code> file and an executable JS file named by <code>jsFile</code>.
    It is not your responsibility to create the app folder, the runtime will create it for you when you install the app using the built in app installer, after packaging the app using the built in zip tool.
    To delete an app, you can do so in settings. Where you can also set permissions for the app, and force stop the app.
</p>
<h3><code>entry.json</code> fields</h3>
<ul>
    <li><code>id</code> - required unique app identifier.</li>
    <li><code>jsFile</code> - required entry script file path relative to the app folder.</li>
    <li><code>label</code> - required display name unless <code>headless</code> is <code>true</code>.</li>
    <li><code>iconFile</code> - required icon asset path relative to the app folder unless <code>headless</code> is <code>true</code>.</li>
    <li><code>pngEnabled</code> - boolean flag to render <code>iconFile</code> as a PNG image.</li>
    <li><code>hiddenDragstrip</code> - boolean flag to hide the drag/resize strip on the app window.</li>
    <li>
        If you don't want an element to be able to be dragged in your iframe, do <code>undraggableElement.addEventListener('pointermove', (event) => event.stopPropagation());undraggableElement.addEventListener('pointerdown', (event) => event.stopPropagation());</code>
    </li>
    <li><code>hiddenTitlebar</code> - boolean flag to hide the titlebar on the app window. Only works for iframe apps.</li>
    <li><code>createShortcutUponInstallation</code> - boolean flag to create a desktop shortcut when the app is installed.</li>
    <li>
        <code>startupPos</code> - (Iframe Apps Only) optional object controlling the initial window placement/size. Use
        <code>{ x, y, width, height, maximize, minimize }</code> to position and size the window when the app is first launched (each
        property is optional). For example,
        <code>"startupPos": { "x": 120, "y": 90, "width": 800, "height": 520 }</code> will open the app at those
        coordinates and dimensions. If omitted, the runtime chooses a sensible default or cascades windows.
        <code>maximize</code> and <code>minimize</code> are boolean flags to start the app maximized or minimized.
    </li>
    <li>
        <code>requestAdminPerm</code> - <code>true</code> for full admin mode, <code>false</code> for sandboxed iframe
        mode.
    </li>
    <li>
        <code>openfileCapability</code> - optional list of VFS file/folder patterns or capabilities used by File
        Explorer to determine if a file extension can be opened by this app. (extension is the .something behind a
        file), (VFS aka. cloud storage) '*' means all files.
    </li>
    <li><code>enableDebugging</code> - boolean flag to enable debugging features for the app.</li>
    <li><code>cmd</code> or <code>commands</code> - array of command objects for the app.</li>
    <li><code>headless</code> - boolean flag to indicate if the app runs in headless mode (no entry shown in the UI).</li>
    <p>Non iframe headless apps can choose to not have a window, but if it is an iframe app, it will still have a window, but it will not show on the taskbar and will not have a start menu entry.</p>
    <p>You can make it appear to be headless by setting "startupPos": { "minimize": true } in the entry.json, which will make it start minimized and not show.</p>
    <p>Headless apps can be used for background tasks, services, file operations, or other non-interactive functionality.</p>
    <li><code>functionName</code> - required name of the globally exported launch function when <code>requestAdminPerm</code> is <code>true</code>.</li>
    <li><code>globalVarObjectString</code> - required name of the global object used for app instances when <code>requestAdminPerm</code> is <code>true</code>.</li>
    <li>
        <code>allAppArrayString</code> - required name of the array under the global object used to track app instances when <code>requestAdminPerm</code> is <code>true</code>.
    </li>
    <li><code>cmf</code> and <code>cmfl1</code> - app button context menu hooks. (admin app only)</li>
</ul>
<p>
    These icon fields are used by start menu, taskbar, and runtime window rendering. They determine whether the icon is rendered as
    text or PNG.
</p>
<h3>Entry file example</h3>
<pre><code>{ "id": "myApp", "label": "My App", "jsFile": "script.js", "iconFile": "icon.png", "pngEnabled": true, "requestAdminPerm": false, "openfileCapability": [".txt", ".md"], "enableDebugging": true, "headless": false } </code></pre>
<h3>App types and permissions</h3>
<h4>Sandboxed iframe apps</h4>
<p>
    When <code>requestAdminPerm</code> is <code>false</code>, the app runs inside a sandboxed iframe. That iframe has:
</p>
<ul>
    <li><code>sandbox="allow-scripts allow-pointer-lock"</code></li>
    <li>
        No direct access to DOM APIs like file inputs, localStorage, sessionStorage, IndexedDB, caches, or fullscreen
        exit APIs.
    </li>
    <li>Only the exposed runtime API surface available through <code>window.__goldenbodyAPI</code>.</li>
</ul>
<h4>How <code>requestAdminPerm</code> works</h4>
<p>
    An app with <code>requestAdminPerm: true</code> is treated as an admin-style app only when the runtime can verify a
    matching key.
</p>
<p>The loader reads:</p>
<ul>
    <li><code>&lt;app-folder&gt;/jsKey.txt</code></li>
    <li><code>systemfiles/userprofile/jsApiKey.txt</code></li>
</ul>
<p>
    Only if both exist and match will the runtime load the app script directly with full privileges. If the key is
    missing or invalid, the app is skipped or replaced by a placeholder launcher.
</p>
<p>
    This means admin apps are developer-mode apps: they can behave like system apps, but they still need a user-supplied
    API key to run. (system apps has those keys too, but they are written when ur acc is created)
</p>
<h4>Admin app strategy</h4>
<p>Admin apps should be designed differently from iframe apps (It is not recommended to be used other than the system developer who understands all the apis):</p>
<p>The system apis will not be listed in here because of the amount of them, but you can find them in the source code of the runtime. Admin apps can:</p>
<ul>
    <li>They can access the runtime directly once verified.</li>
    <li>They are not limited by the sandboxed APIs.</li>
    <li>
        They still must be installed under <code>/systemfiles/runtime/apps/&lt;folder&gt;</code> with a matching
        <code>jsKey.txt</code>.
    </li>
</ul>
<p>
    If you want to build a full system-style app, use <code>requestAdminPerm: true</code> and make sure your
    <code>jsKey.txt</code> is valid.
</p>
<h4>Admin app entry example</h4>
<pre><code>{ "id": "myAdminApp", "label": "My Admin App", "jsFile": "app.js", "iconFile": "icon.png", "pngEnabled": true, "requestAdminPerm": true, "functionName": "myAdminAppLauncher", "globalVarObjectString": "myAdminAppGlobals", "allAppArrayString": "instances", "cmf": "", "cmfl1": "", "headless": false } </code></pre>
<h3>Permissions and app settings</h3>
<p>
    The Settings app stores <code>window.protectedGlobals.appPerms</code> in
    <code>/systemfiles/userprofile/appPermissions.json</code>. For sandboxed apps this controls:
</p>
<ul>
    <li><code>storage</code> - allow, deny, or ask for write access.</li>
    <li><code>notification</code> - allow, deny, or ask for notifications.</li>
    <li><code>launchApp</code> - allow, deny, or ask for launching other apps.</li>
</ul>
<p>
    Admin apps with valid keys are trusted differently, because they are expected to run with user-level privilege when
    the key is verified.
</p>
<h3>App launch arguments &amp; iframe behavior</h3>
<p>
    The iframe launcher registers a global function named by <code>entryObj.functionName</code>. If it is an iframe app its function name is a uuid. Its signature is:
</p>
<pre><code>window[functionnamegenerated] = async function(path, verify, argObj, posX = 50, posY = 50) { ... }</code></pre>
<p>
    Pass structured input via <code>argObj</code>. The loader injects <code>window.__args</code> into the iframe, so the app can read it. For example, if you launch an app with:
</p>
<pre><code>// launch an app and pass args await __goldenbodyAPI.launchApp('myApp', [{ view: 'recent', id: 42 }, { obj2: 'favorites' }]);
// it can also be used to launch package installer to update your app
await __goldenbodyAPI.launchApp('App Installer', ["/downloads/yourpackage.zip"]);
you can also compute your own dir path and pass it to the app, like this:
const apps = await __goldenbodyAPI.getAvailableAppsToLaunch();
const myApp = apps.find(app => app.id === 'myApp');
if (myApp) {
  const appPath = \`/systemfiles/runtime/apps/\${myApp.id}\`;
  await __goldenbodyAPI.launchApp("App Installer", [appPath + '/yourpackage.zip']);
}
// inside iframe script
const args = window.__args; // [{ view: 'recent', id: 42 }, { obj2: 'favorites' }]
</code></pre>
<h3>Background worker apps</h3>
<p>
    To make an app run a worker in the background, (this worker is not the same as a terminal worker as it has very limited capabilities). The app must provide <code>headlessJsFile</code>. The loader will start the worker automatically once the app is discovered, and it stores it in
    <code>window.protectedGlobals.workers[entryObj.id]</code>.
</p>
<pre><code>{ "id": "watcherApp", "label": "Watcher App", "headless": true, "headlessJsFile": "headlessWorker.js", "iconFile": "icon.txt", "jsFile": "script.js" }</code></pre>
<p>
    The background worker is created with
    <code>new Worker(url, { name: entryObj.headlessJsFile, source: entryObj.id })</code>, so it can live independently
    from the iframe. This pattern is used for long-running helper workers, polling loops, or OS-like background
    services.
    The worker is able to launch its gui through <code>postMessage({ type: 'launchApp' })</code> to the main runtime.
    HeadlessJsFile can also exist if an app is not headless, it will still be launched as a worker in the background.
    The worker is not allowed to interact with anything in the VFS, it can only complete communication by sharing a server with the main app instance and use the 3rd party server as a bridge.
    It may also choose to use minimized or 0 by 0 windows at startup to stimulate a background service, but the app instance requires a user interation (launch the app in file explorer by opening a file or terminal) to start, just like any other app.
</p>

<h3>Admin app GUI framework</h3>
<p>
    Admin apps can build their window looks through <code>window.protectedGlobals.apptools</code>, which is initialized
    by <code>initapptools.js</code>. The usual flow is:
</p>
<ol>
    <li>Create an app instance with <code>window.protectedGlobals.apptools.api.createAppInstance({...})</code>.</li>
    <li>
        Register the instance with <code>window.protectedGlobals.apptools.api.trackInstance(instance, appId)</code> so
        maximize/minimize/show/hide/close state is tracked by the runtime.
    </li>
</ol>
<pre><code> "use strict";

window.myadminapp = () => {
// necessary for the runtime to track this app instance
const appId = "myAdminApp";
let pos = window.protectedGlobals.getNextWindowXY();
const instance = window.protectedGlobals.apptools.api.createAppInstance({ appId, posX, posY, width: appWidth, height: appHeight, maximize: windowMaximize, minimize: windowMinimize, hiddenDragstrip: false });
window.protectedGlobals.apptools.api.trackInstance(instance, appId);

// vars u prob need
let appwindow = instance.rootElement;
let dragTarget = instance.titlebarElement;
};
</code></pre>
<p>
    For admin apps, <code>appLoader.js</code> validates the app entry object and only injects the script after the
    runtime confirms that the app folder has a matching <code>jsKey.txt</code> and
    <code>systemfiles/userprofile/jsApiKey.txt</code>.
</p>
<h2>CLI / Runtime Worker API</h2>
<p>
    The following section covers the terminal, CLI commands, and worker runtime. This is separate from the normal iframe
    app API.
</p>
<h3>Custom commands in <code>entry.json</code></h3>
<p>
    App commands are declared in the <code>cmd</code> array or the <code>commands</code> array. They are interchangeable, if both are present, the <code>commands</code> array takes precedence. The runtime normalizes
    them to lowercase letters only and strips anything else, so a name like <code>WorkerTest</code> becomes
    <code>workertest</code>. The terminal command runner reads those entries and launches the matching script as a
    worker.
</p>
<pre><code>{ "id": "demoApp", "label": "Demo App", "jsFile": "script.js", "iconFile": "icon.txt", "cmd": [ { "name": "workerTest", "src": "workerTest.js", "receive_onkill_handler": true }, { "name": "doThing", "src": "doThing.js" } ] }</code></pre>
<p>This is the same pattern used by <code>testIframeApp/entry.json</code>. The terminal app supports invoking it as:</p>
<pre><code>demoApp workerTest --example-flag --mode=fast --count=3 # or workerTest </code></pre>
<p>
    When the command is backed by a JS file, the runtime reads the file, creates a worker, passes the argument object as
    <code>self.args</code> / <code>self._startArgs</code>, and then calls the worker with a runtime
    <code>start</code> message. The arguments are parsed from the terminal command line as key=value pairs when
    possible. bare flags are treated as boolean true. such as the --example-flag in the example above.
</p>
<p>
    <code>receive_onkill_handler</code> tells the runtime to treat <code>onkill</code> as graceful shutdown logic and
    wait for the worker to handle it before terminating the process. If you omit it, the runtime terminates more
    aggressively.
</p>
<h3>Runtime worker API (commands)</h3>
<p>Two new runtime APIs are available to worker scripts:</p>
<h4><code>api.cwd()</code></h4>
<p>
    Returns a string representing the current working directory of the worker. This is useful for resolving relative paths in the VFS.
</p>
<pre
    style="
        white-space: pre-wrap;
        padding: 8px;
        border-radius: 6px;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, monospace;
    "
>
const cwd = api.cwd(); // cwd = '/path/to/navigated/cwd' </pre
>
<h4><code>api.prompt(message, options)</code> (prefill + multiline)</h4>
<p>Workers can prompt the user inline via the terminal. The <code>options</code> object supports:</p>
<ul>
    <li><code>prefill</code> - a string that will be placed into the terminal input for inline editing.</li>
    <li>
        <code>multiline</code> - boolean; when <code>true</code> the prompt is intended for multi-line text (Shift+Enter
        inserts newlines).
    </li>
</ul>
<pre
    style="
        white-space: pre-wrap;
        padding: 8px;
        border-radius: 6px;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, monospace;
    "
>
const edited = await api.prompt('Edit file contents', { prefill: existingText, multiline: true }); // 'edited' contains the final string the user submitted.</pre
>
<p>
    Note: the runtime preserves the original argument string shown to the user (relative paths) while resolving absolute
    paths internally. Do not rely on the worker receiving an <code>appRoot</code> value; the runtime supplies cwd info
    only.
</p>
<h3>Worker API reference</h3>
<p>
    Workers receive a runtime API object named <code>self.api</code> and a few helper globals. The exact implementation
    is created in the terminal worker bootstrap and mirrors the same protections used by the sandboxed iframe patches.
</p>
<ul>
    <li>
        <code>self.args</code> and <code>self._startArgs</code> - the startup argument object/array passed when the
        worker is spawned.
    </li>
    <li><code>self.api.readFile(path, options)</code> - read a file from the VFS.</li>
    <li><code>self.api.writeFile(path, content, options)</code> - write text or binary content.</li>
    <li><code>self.api.readFolder(path, options)</code> - read folder entries.</li>
    <li><code>self.api.writeFolder(path, options)</code> - create a folder.</li>
    <li><code>self.api.fileExists(path)</code> and <code>self.api.folderExists(path)</code> - existence checks.</li>
    <li><code>self.api.deleteFile(path)</code>, <code>self.api.deleteFolder(path)</code> - delete paths.</li>
    <li>
        <code>self.api.renameFile(path, newName)</code> and <code>self.api.renameFolder(path, newName)</code> - rename
        paths.
    </li>
    <li>
        <code>self.api.pasteFile(destination, clipboard, options)</code> and
        <code>self.api.pasteFolder(destination, clipboard, options)</code> - copy or move items.
    </li>
    <li><code>self.api.launchApp(appId, args)</code> - launch another app from the worker.</li>
    <li><code>self.api.watchFile(path, callback, options = {recursive: true|false})</code> - watch a file for changes, renames, and deletes.</li>
    <li><code>self.api.watchFolder(path, callback, options = {recursive: true|false})</code> - watch a folder tree and receive change events.</li>
    <li><code>self.api.closeWatch(watchId)</code> - stop a specific watcher created by this worker.</li>
    <li><code>self.api.clearAllWatchers()</code> - stop every watcher registered by this worker instance.</li>
    <li>
        <code>self.api.writeline(...args)</code> - print a terminal-style line, including optional text color, size, and
        font.
    </li>
    <li>
        <code>self.api.prompt(message, options)</code> - show a prompt and await the response through
        <code>promptResponse</code>.
    </li>
    <li><code>self.api.getStartArgs()</code> - return the original startup arguments object.</li>
</ul>
<h4>Using the line handle</h4>
<p>
    <code>self.api.writeline()</code> returns a handle object you can update in place instead of writing a completely
    new line. The handle exposes <code>.update(...args)</code> and <code>.rewriteLine(...args)</code>, and it also keeps
    the original DOM element at <code>.element</code>.
</p>
<pre><code>const status = await api.writeline('Downloading...', 'ui-monospace, SFMono-Regular, Menlo, Monaco, monospace', '#ffcc66', 14); status.update('Downloading... 25%', 'ui-monospace, SFMono-Regular, Menlo, Monaco, monospace', '#3ddc97', 14); await new Promise((resolve) =&gt; setTimeout(resolve, 1000)); status.rewriteLine('Downloading... 100%', 'ui-monospace, SFMono-Regular, Menlo, Monaco, monospace', '#3ddc97', 16);</code></pre>
<p>
    The first argument can be a string and the optional arguments are the same as terminal styling:
    <code>(text, font, color, size)</code>. This is the easiest way to make progress indicators or status rows that
    update live without spamming the terminal output.
</p>
<p>
    Workers also see a guarded network surface: <code>fetch</code>, <code>XMLHttpRequest</code>, and
    <code>WebSocket</code> are replaced so they fail when the runtime blocks network access. The runtime relays the
    current Wi-Fi/user network policy via <code>networkToggle</code> / <code>allowNetwork</code> and the worker updates
    its local policy from the broadcast state.
</p>
<h2>Iframe App API</h2>
<h3>Iframe API reference</h3>
<p>
    Sandboxed apps should call <code>window.__goldenbodyAPI</code>. Most methods return a promise, so await it in async
    code. (note: some methods have options objects that are for later use, options objects this docs does not cover, are not used yet but may be used in the future)
</p>
<p>API summary:</p>
<ul>
    <li><code>readFile(pathOrHandle, options)</code> - read a file from the VFS as text, binary data, or a stream.</li>
    <li><code>writeFile(pathOrHandle, contents, options)</code> - write text or binary content to a file.</li>
    <li><code>readFolder(pathOrHandle, options)</code> - list the contents of a folder, with optional detail metadata.</li>
    <li><code>writeFolder(pathOrHandle, options)</code> - create a folder in the VFS.</li>
    <li><code>deleteFile(pathOrHandle, options)</code> - delete a file.</li>
    <li><code>deleteFolder(pathOrHandle, options)</code> - delete a folder.</li>
    <li><code>renameFile(pathOrHandle, newName, options)</code> - rename a file.</li>
    <li><code>renameFolder(pathOrHandle, newName, options)</code> - rename a folder.</li>
    <li><code>pasteFile(destinationOrHandle, clipboard, options)</code> - copy or move a file payload into a destination.</li>
    <li><code>pasteFolder(destinationOrHandle, clipboard, options)</code> - copy or move a folder payload into a destination.</li>
    <li><code>folderExists(pathOrHandle, options)</code> - check whether a path is a folder.</li>
    <li><code>fileExists(pathOrHandle, options)</code> - check whether a path is a file.</li>
    <li><code>showOpenFilePicker(options)</code> - let the user pick a file and return a permission handle. If <code>multiple: true</code>, return an array of handles.</li>
    <li><code>showSaveFilePicker(options)</code> - let the user choose a save target and return a handle.</li>
    <li><code>showDirectoryPicker(options)</code> - let the user pick a directory and return a handle. If <code>multiple: true</code>, return an array of handles.</li>
    <li><code>watchFile(pathOrHandle, callback, options)</code> - watch a file for changes, renames, and deletes.</li>
    <li><code>watchFolder(pathOrHandle, callback, options)</code> - watch a folder tree and receive change events.</li>
    <li><code>closeWatch(watchId)</code> - stop a specific watcher by the id returned when it was created.</li>
    <li><code>clearAllWatchers()</code> - stop every watcher owned by this iframe app instance.</li>
    <li><code>closeWindow(force)</code> - request the runtime to close the current instance window. force (boolean): if true, close without confirmation.</li>
    <li><code>getBounds()</code> - get the current app window bounds as an object with x, y, width, and height.</li>
    <li><code>setBounds(bounds)</code> - resize or reposition the current app window, including maximize/minimize states.</li>
    <li><code>setInstanceTitle(title)</code> - update the title of the current instance.</li>
    <li><code>setDragThreshold({ px })</code> - change the pointer drag threshold for the current instance.</li>
    <li><code>setDragstripHeight({ percent || px })</code> - change the titlebar/dragstrip height for the current instance.</li>
    <li><code>setDragstripVisibility(visible)</code> - show or hide the dragstrip for the current instance.</li>
    <li><code>getAvailableAppsToLaunch()</code> - get a list of apps that can be launched from this instance.</li>
    <li><code>setTitlebarVisibility(visible)</code> - show or hide the titlebar for the current instance.</li>
    <li><code>message(message, toInstance)</code> - send a message to another instance or '*' to broadcast to all instances. toInstance is an integer representing the instance index.</li>
    <li><code>messageToWorker(message)</code> - relay a message to the app worker for this instance. If any</li>
    <li><code>getCurInstanceNum()</code> - get the current instance index.</li>
    <li><code>getLiveInstanceIndex()</code> - get the number of active instances for this app.</li>
    <li><code>getInstanceTitle(instanceIndex)</code> - read the title of a specific app instance.</li>
    <li><code>launchApp(appId, [arg1, arg2, ...])</code> - start another app from this iframe app.</li>
    <li><code>getTheme()</code> - return the current UI theme as <code>dark</code> or <code>light</code>.</li>
    <li><code>setTheme(theme)</code> - change the current app theme to <code>dark</code> or <code>light</code> or <code>auto</code>.</li>
    <li><code>setAskUserBeforeClose(value)</code> - enable or disable the close-confirmation prompt for this app.</li>
    <li><code>Observer(callback, type)</code> - watch runtime messages of a given type.</li>
    <li><code>observer.disconnect()</code> - stop an existing message observer.</li>
    <li><code>FShandle({ path, key })</code> - lightweight handle wrapper used to reuse a permissioned VFS path/key pair.</li>
</ul>
<p>Examples:</p>
<pre
    style="
        white-space: pre-wrap;
        padding: 8px;
        border-radius: 6px;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, monospace;
    "
>
// object form
await window.__goldenbodyAPI.setBounds({ x: 120, y: 90, width: 900, height: 640 });

// maximize the window
await window.__goldenbodyAPI.setBounds({ maximize: true });

// minimize or restore
await window.__goldenbodyAPI.setBounds({ minimize: true });

// switch the app to dark mode
await window.__goldenbodyAPI.setTheme('dark');

// switch it back to light mode
await window.__goldenbodyAPI.setTheme('light');

// hide the titlebar for a fullscreen-style app
await window.__goldenbodyAPI.setTitlebarVisibility(false);

// show it again later
await window.__goldenbodyAPI.setTitlebarVisibility(true);
</pre>
<p>
    Note: <code>observer.disconnect()</code> and <code>FShandle({ path, key })</code> are convenience items that were
    introduced in the runtime surface, and they are still part of the API even though the examples above focus on the
    most common app-window and theme calls.
</p>
<p>These methods send a message to the host frame and return a promise.</p>
<h3>Watcher API and close-code handling</h3>
<p>
    File watchers are app-relative, not raw server paths. When you call <code>watchFile()</code>,
    <code>watchFolder()</code>, the path is resolved against the current app root
    before the runtime opens the watch socket. The app callback payload is also normalized back to the app-local form,
    so the callback path is intentionally not the same as the server-side internal VFS path.<br />
    A handle-based call is also accepted when the app is using a picked file or folder permission.
</p>
<p>
    <strong>Important:</strong> the watcher may stop unexpectedly. It is stateful, not a permanently-open channel, and
    app code must release watcher state when the app closes or the worker is terminated. Do not assume the watch stays
    alive across app reloads, reconnects, or worker restarts.
</p>
<pre><code>// iframe app
const watch = window.__goldenbodyAPI.watchFile('./notes.txt', (event) => {
    if (!event || event.closed) return;
    console.log(event.type, event.path, event.changeType);
});
// close the watcher
watch.close();
// both watch.close() and window.__goldenbodyAPI.closeWatch(watch.id) are valid ways to stop the watcher.
// admin app / trusted runtime app
const adminWatch = window.protectedGlobals.WatchFolder('./data', (event) => {
    console.log('folder event', event);
});
// close the watcher
adminWatch.close();

// terminal worker
const workerWatch = self.api.watchFolder('./data', (event) => {
    console.log('worker watch event', event);
});
// close the watcher
workerWatch.close();

// send/listen to message from other instances
const observer = window.__goldenbodyAPI.Observer((msg) => {
    console.log('received message', msg);
}, 'message');

// send a message to all instances
window.__goldenbodyAPI.message({ type: 'hello', payload: 42 }, '*');

// send a message to a specific instance
window.__goldenbodyAPI.message({ type: 'hello', payload: 42 }, 1);

// stop listening for messages
observer.disconnect();

// send notification to the user
alert('Hello, this is a notification!');
// it will only show if the user has granted permission for notifications to this app
</code></pre>
<p>
    The runtime strips the internal app-root prefix from callback payloads so app code receives a stable,
    app-scoped path. This means <code>event.path</code> is intentionally app-local and is not always the same literal
    path string used inside the server watcher logic.
</p>
<ul>
    <li><code>1008</code> - watcher rejected by the server: missing username, invalid token, invalid path, or requested path does not exist.</li>
    <li><code>1010</code> - max watcher count exceeded for the account.</li>
    <li><code>1013</code> - socket idled too long and was closed for inactivity.</li>
    <li><code>1014</code> - server-side rate limit rejected the watch connection.</li>
</ul>
<p>
    The underlying browser/server websocket may also surface close codes such as <code>1009</code>, <code>1011</code>,
    or <code>1012</code> when the socket fails or the runtime is restarting. Those are connection-level events, not the
    server-side watch validation contract. Treat them as a closure signal and decide in your app whether to reconnect,
    but do not assume the runtime will reconnect automatically for every close code.
</p>
<p>
    In other words, a watcher socket is not a permanent channel. It can close at any time for auth, policy, quota,
    inactivity, rate-limit, or unrelated network/server reasons, so every app and worker should handle <code>close</code>,
    release stale state, and reestablish the watch intentionally when the app wants to resume watching.
</p>
<h3>Quick FS API Introduction</h3>
<p>
    This section teaches the full VFS surface available to app authors. Read it end-to-end if you haven't written apps
    here before — it covers the primitives, picker handles, permissions, common pitfalls, and concrete examples.
</p>
<h4>What you can do</h4>
<p>
    The runtime exposes a promise-based VFS on <code>window.__goldenbodyAPI</code> for sandboxed apps and on
    <code>self.api</code> for workers. Admin apps can call <code>window.protectedGlobals.*</code> directly when
    verified. The core FS operations are:
</p>
<ul>
    <li><code>readFile(pathOrHandle, options)</code></li>
    <li><code>readFolder(pathOrHandle, options)</code></li>
    <li><code>writeFile(pathOrHandle, contents, options)</code></li>
    <li><code>writeFolder(pathOrHandle, options)</code></li>
    <li><code>deleteFile(pathOrHandle)</code>, <code>deleteFolder(pathOrHandle)</code></li>
    <li><code>renameFile(pathOrHandle, newName)</code>, <code>renameFolder(pathOrHandle, newName)</code></li>
    <li>
        <code>pasteFile(destination, clipboard, options)</code>,
        <code>pasteFolder(destination, clipboard, options)</code>
    </li>
    <li><code>fileExists(pathOrHandle)</code>, <code>folderExists(pathOrHandle)</code></li>
    <li>
        Picker helpers: <code>showOpenFilePicker()</code>, <code>showSaveFilePicker()</code>,
        <code>showDirectoryPicker()</code>
    </li>
</ul>
<h4>Workers vs Iframes vs Admin apps</h4>
<p>
    - Sandbox iframe apps: call <code>window.__goldenbodyAPI.*</code> (promises).<br />- Workers: call
    <code>self.api.*</code>.<br />- Admin apps (verified with keys): may call
    <code>window.protectedGlobals.*</code> directly.
</p>
<h4>Paths vs Handles (picker results)</h4>
<p>
    Every file/folder argument can be either a plain VFS string like <code>/path/file.txt</code> or a handle object
    produced by the runtime pickers. A handle is shaped like:
</p>
<pre><code>{ kind: 'file'|'directory', path: '/whatever', key: 'uuid-permission-key', name: 'prettyname.txt' }</code></pre>
<p>
    Use strings for simple read-only operations against known paths. Use handles when you need persistent write
    permission to a user-selected target — keep the handle object and pass it back to subsequent calls.
</p>
<h4>How handles work</h4>
<p>
    A handle in this platform is not a browser <code>FileSystemHandle</code> and it is not a special object you need to
    open or close. It is a small runtime record shaped like:
</p>
<pre><code>{ path: '/some/path.txt', key: 'uuid-key' }</code></pre>
<p>
    The <code>path</code> field tells the runtime which VFS path to use. The <code>key</code> field is the permission
    token created when the user picked that file or folder. You keep this object and pass it back to later FS calls
    whenever you want to keep using the same picked target.
</p>
<p>
    <strong>Important:</strong> this is a custom runtime capability object, not a native browser filesystem handle. A
    picked directory handle does not become a special “directory context” object that automatically applies to every
    child file. For child-file operations inside a picked folder, you still build a child path with the same key, such
    as <code>{ path: folderHandle.path + '/notes.txt', key: folderHandle.key }</code>.
</p>
<p>There are two common patterns:</p>
<ol>
    <li>
        <strong>Plain path</strong>: use a normal string such as <code>/demo/notes.txt</code> when the target is
        already known and you are not using a picker token. This is the simplest pattern for paths you already know.
    </li>
    <li>
        <strong>Handle object</strong>: use the object returned by <code>showOpenFilePicker</code>,
        <code>showSaveFilePicker</code>, or <code>showDirectoryPicker</code> when you want to keep editing the same
        picked target after the picker closes. The runtime uses the saved <code>path</code> plus the saved
        <code>key</code> for future calls. This is the pattern you want for writes and edits to a picked file or folder.
        For a picked folder, you must usually append the child file name to <code>folderHandle.path</code> and reuse
        <code>folderHandle.key</code>.
    </li>
</ol>
<h4>ReadFile (options and patterns)</h4>
<p>Signature: <code>readFile(pathOrHandle, options)</code>. Options (mutually exclusive except direct):</p>
<ul>
    <li><code>{ text: true }</code> — returns the file as UTF-8 text (string).</li>
    <li><code>{ buffer: true }</code> — returns an ArrayBuffer.</li>
    <li><code>{ stream: true }</code> — returns a ReadableStream for incremental reads.</li>
    <li><code>{ direct: true }</code> — return raw response value.</li>
</ul>
<p>Example (simple):</p>
<pre><code>const { fileSize, fileContent } = await window.__goldenbodyAPI.readFile('/doc.txt', { text: true }); console.log('size', fileSize, 'contents', fileContent);</code></pre>
<p>Example (streaming large files):</p>
<pre><code>const stream = await window.__goldenbodyAPI.readFile('/big.bin', { stream: true }); const reader = stream.getReader(); let received = 0; while (true) { const { done, value } = await reader.read(); if (done) break; received += value.byteLength; // process chunk } console.log('received', received);</code></pre>
<h4>WriteFile (options, chunking, and retries)</h4>
<p>Signature: <code>writeFile(pathOrHandle, contents, options)</code>. Important options:</p>
<ul>
    <li><code>{ replace: true|false }</code> — whether to replace the target (default true). If set false it will append the contents.</li>
    <li>
        <code>{ stream: true }</code> — caller supplies a ReadableStream or Blob; runtime will convert to bytes and
        upload.
    </li>
    <li><code>{ retrytimeout: ms }</code> — per-chunk timeout used for retries (default set by runtime).</li>
</ul>
<p>The runtime uploads large files in ~10MB chunks with robust retry logic. Example:</p>
<pre><code>// small text write await window.__goldenbodyAPI.writeFile('/notes.txt', 'hello world', { replace: true });

// write using a picked handle
await window.__goldenbodyAPI.writeFile(savedHandle, fileBytes, { replace: true });</code></pre>
<h4>ReadFolder (listing details)</h4>
<p>
    Signature: <code>readFolder(pathOrHandle, { detail: false, directoryDetail: false })</code>. When
    <code>detail: true</code> the runtime returns entries with <code>{ path, type }</code>. Example:
</p>
<pre><code>const names = await window.__goldenbodyAPI.readFolder('/projects'); const detailed = await window.__goldenbodyAPI.readFolder('/projects', { detail: true });</code></pre>
<h4>WriteFolder / Create folder</h4>
<p>Signature: <code>writeFolder(pathOrHandle, options)</code>. Use to create a new folder. Example:</p>
<pre><code>await window.__goldenbodyAPI.writeFolder('/projects/new-app'); // or with a picked folder handle (reuses permission) await window.__goldenbodyAPI.writeFolder(folderHandle);</code></pre>
<h4>Exists, Delete, Rename</h4>
<ul>
    <li><code>fileExists(pathOrHandle)</code> / <code>folderExists(pathOrHandle)</code> — resolves boolean.</li>
    <li><code>deleteFile(pathOrHandle, { permanent: true|false })</code>, <code>deleteFolder(pathOrHandle, { permanent: true|false })</code> — remove targets.</li>
    <li>
        <code>renameFile(pathOrHandle, newName)</code> and <code>renameFolder(pathOrHandle, newName)</code> — rename
        entries.
    </li>
</ul>
<h4>PasteFile / PasteFolder</h4>
<p>
    These APIs are used to copy or move clipboard-style payloads into a destination folder. Both API behave exactly the same, the naming difference is only in the function name, to keep code organized. The
    <code>clipboard</code> array contains objects like
    <code>{ path: '/source/thing.txt' }</code>. Example:
</p>
<pre><code>await window.__goldenbodyAPI.pasteFile('/dest', { path: '/source/template.txt' }); // use options: { move: true } to move instead of copy await window.__goldenbodyAPI.pasteFolder(destHandle, { path: '/source' }, { move: false });</code></pre>
<h4>Permission note</h4>
<p>
    Read-like operations such as <code>readFile</code>, <code>readFolder</code>, <code>fileExists</code>, and
    <code>folderExists</code> do not require the write permission gate. Write-like operations that change files,
    folders, or storage usage, such as <code>writeFile</code>, <code>deleteFile</code>, <code>renameFile</code>, and
    similar actions, are checked against the saved permission key for the picked target.
</p>
<h4>Pickers and the handle lifecycle</h4>
<p>Picker helpers return handle objects you should store when you want continued permission to write. Typical flow:</p>
<pre><code>// pick a file to open const handle = await window.__goldenbodyAPI.showOpenFilePicker(); const text = await window.__goldenbodyAPI.readFile(handle, { text: true });

// keep 'handle' to write later without re-picking
await window.__goldenbodyAPI.writeFile(handle, updatedText, { replace: true });</code></pre>
<h4>Picker results</h4>
<p>Results from external pickers include:</p>
<pre><code>{ kind: 'file' | 'directory', path, key, name }</code></pre>
<p>When you pass <code>{ multiple: true }</code> to <code>showOpenFilePicker()</code> or <code>showDirectoryPicker()</code>, the runtime resolves to an array of handles instead of a single handle. Each item keeps the same shape as above.</p>
<pre><code>// pick multiple files or folders
const handles = await window.__goldenbodyAPI.showOpenFilePicker({ multiple: true });
console.log(handles[0].path);

const folders = await window.__goldenbodyAPI.showDirectoryPicker({ multiple: true });
for (const folder of folders) {
  console.log(folder.path);
}
</code></pre>
<p>If the picker path is not authorized with a valid key, writes do not go to the external path.</p>
<h4>How to write a file inside a folder you picked</h4>
<p>
    First pick a directory. Then build a child path inside that directory and reuse the same <code>key</code> from the
    folder handle.
</p>
<pre><code>const folderHandle = await window.__goldenbodyAPI.showDirectoryPicker(); const childFilePath = folderHandle.path + '/notes.txt';

await window.__goldenbodyAPI.writeFile(
{ path: childFilePath, key: folderHandle.key },
'hello from the picked folder',
{ text: true }
);
</code></pre>
<p>
    The important detail is that the folder handle object is not the file itself and it is not a native directory
    context object. It describes a directory, and you create the real child file path by appending the file name to that
    directory path while reusing the same <code>key</code> from the folder handle. In other words, a picked directory is
    effectively a saved <code>{ path, key }</code> pair, not a live browser directory handle.
</p>
<h4>How to modify a file you picked</h4>
<p>If you want to edit a file the user picked, keep the picker result and reuse it for later read/write calls.</p>
<pre><code>const pickedFile = await window.__goldenbodyAPI.showOpenFilePicker(); const currentText = await window.__goldenbodyAPI.readFile(pickedFile, { text: true });

await window.__goldenbodyAPI.writeFile(
pickedFile,
currentText + '\n\nappended by the app',
{ text: true }
);
</code></pre>
<p>
    The same handle object can be passed to <code>readFile</code>, <code>writeFile</code>, <code>deleteFile</code>, and
    the other file APIs. You do not need to re-pick the file for each operation as long as you keep the object around.
</p>
<h4>Using a directory picked with showDirectoryPicker</h4>
<p>
    When you call <code>showDirectoryPicker</code>, the returned object is a folder handle that can be reused for all
    subsequent operations against that folder. The important part is that you keep the returned object and use it as the
    first argument whenever you want to operate inside that directory.
</p>
<pre><code>const folderHandle = await window.__goldenbodyAPI.showDirectoryPicker();
const listing = await window.__goldenbodyAPI.readFolder(folderHandle, { detail: true });
console.log(listing);

// check whether a child exists
const childExists = await window.__goldenbodyAPI.fileExists({
path: folderHandle.path + '/notes.txt',
key: folderHandle.key
});
console.log(childExists);

// write a new file inside that picked folder
await window.__goldenbodyAPI.writeFile(
{ path: folderHandle.path + '/notes.txt', key: folderHandle.key },
'created via picked folder handle',
{ text: true }
);

// rename an existing child inside that folder
await window.__goldenbodyAPI.renameFile(
{ path: folderHandle.path + '/notes.txt', key: folderHandle.key },
'renamed.txt'
);

// delete a child inside that folder
await window.__goldenbodyAPI.deleteFile({
path: folderHandle.path + '/renamed.txt',
key: folderHandle.key
});
</code></pre>
<p>
    You can also use the same handle for a directory-level operation such as creating a subfolder, listing children, or
    checking whether the directory itself exists.
</p>
<pre><code>const folderHandle = await window.__goldenbodyAPI.showDirectoryPicker(); const exists = await window.__goldenbodyAPI.folderExists(folderHandle);

if (!exists) {
await window.__goldenbodyAPI.writeFolder(folderHandle);
}

const children = await window.__goldenbodyAPI.readFolder(folderHandle);
console.log(children);
</code></pre>
<h4>File Explorer "Open with" (immediate handle from explorer)</h4>
<p>
    When a user chooses "Open with" from the File Explorer (rather than using the runtime pickers), the runtime injects
    an immediate handle into sandboxed iframe apps so the app can operate on the opened file without showing a picker.
    The iframe patch sets two helpers for this flow:
</p>
<ul>
    <li><code>window.__path__</code> - the VFS path of the file the user opened.</li>
    <li><code>window.__filehandle__</code> - an internal permission key string for that file.</li>
    <li>
        <code>window.userPickedFileHandle</code> - This is a handle assigned if the app is launched via the File Explorer.
    </li>
</ul>
<p>Because this is a runtime-provided handle (not a picker promise), you can use it directly. Example:</p>
<pre><code>// read the file that the user opened via Explorer if (window.userPickedFileHandle) { const text = await window.__goldenbodyAPI.readFile( window.userPickedFileHandle, { text: true } ); console.log('opened file contents:', text); }

// write back to the same file
if (window.userPickedFileHandle) {
await window.__goldenbodyAPI.writeFile(
window.userPickedFileHandle,
'updated content',
{ text: true }
);
}
</code></pre>
<h3>/downloads — shared space</h3>
<p>
    The runtime exposes a special shared path prefix <code>/downloads</code>. Sandboxed apps and workers are allowed to
    access paths under <code>/downloads</code> without a picker key (the runtime treats <code>/downloads</code> as an
    application-visible shared area). Use it for non-sensitive shared assets, caches, or inter-app data; avoid storing
    secrets or personal data there.
</p>
<h3>Common examples</h3>
<pre><code>const saveHandle = await window.__goldenbodyAPI.showSaveFilePicker({ suggestedName: 'hello.txt' });

await window.__goldenbodyAPI.writeFile(
saveHandle,
'hello world',
{ text: true }
);

const contents = await window.__goldenbodyAPI.readFile(
saveHandle,
{ text: true }
);

console.log(contents);
</code></pre>
<pre><code>const folderHandle = await window.__goldenbodyAPI.showDirectoryPicker(); const folderExists = await window.__goldenbodyAPI.folderExists(folderHandle);

if (!folderExists) {
await window.__goldenbodyAPI.writeFolder(folderHandle);
}

const listing = await window.__goldenbodyAPI.readFolder(
folderHandle,
{ detail: true }
);

console.log(listing);

await window.__goldenbodyAPI.renameFolder(folderHandle, 'new-name');
</code></pre>
<pre><code>const targetFolder = '/demo'; const clipboard = { path: '/demo/template.txt' };

await window.__goldenbodyAPI.pasteFile(
targetFolder,
clipboard
);
</code></pre>
<h3>Error handling, retries, and best practices</h3>
<ul>
    <li>Read and write APIs throw on permanent errors; catch and show friendly messages.</li>
    <li>For large files prefer streaming reads and let the runtime handle chunked uploads when writing.</li>
    <li>Keep picker handles if you need persistent permission; treat the handle as your token.</li>
    <li>
        When writing into a picked folder, append the child filename to <code>folderHandle.path</code> and reuse
        <code>folderHandle.key</code>.
    </li>
</ul>
<h3>Quick checklist for first app</h3>
<ol>
    <li>Decide whether you need write access. If yes, call a picker and keep the returned handle.</li>
    <li>Use <code>readFile</code> to load templates or existing data.</li>
    <li>Use <code>writeFile</code> to save changes; prefer small writes or rely on runtime chunking for big files.</li>
    <li>Test the app as sandboxed first; convert to admin mode only when you understand key management.</li>
</ol>
<p>
    All of the examples above use the same API surface the runtime provides to workers and iframes — use the variant for
    your execution context (<code>self.api</code> in workers, <code>window.__goldenbodyAPI</code> in iframes, or
    <code>window.protectedGlobals</code> in admin apps).
</p>
<h3>Bottom line</h3>
<p>
    There are no hidden files or directories anywhere in cloud storage. You can edit <code>systemfiles</code> to change
    how the client behaves. If you break it, you can restore the system tree from the login page and remove broken
    non-system apps there. A copy of broken files will also be stored in your cloud storage. A complete app example will not be shown in this docs. To explore details this docs has not mentioned about the apps, you can inspect the files of existing apps. (note: only system app that aren't using admin perm mode is zipUtils, it is the only iframe app already installed in the system)
</p>