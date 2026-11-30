function startFlowAwayGoldenBody(proxyServer, logger) {
    const { handleWatchConnection } = require('./filesystemWatcher');
    const systemRecovery = require('./systemRecovery');
    const { updateUserSystemApps } = require('./updateSystem');
    const fsp = require('fs/promises');
    const fs = require('fs');
    const path = require('path');
    const crypto = require('crypto');
    const fetchfiles = require('./fetchfiles');
    const { handleFetchApps } = require('./appstore-manager/fetchAvaliableApps');
    const userAccountsDir = path.resolve(__dirname, './zmcdfiles');
    function getUserDir(username) {
        return path.join(userAccountsDir, getUserShard(username), username);
    }
    const EXPECTED_USER = 'ServerAdmin';
    let EXPECTED_PASS = '183115428'; // default password, will be overwritten if the file exists
    try {
    EXPECTED_PASS = JSON.parse(
        fs.readFileSync(
            path.join(getUserDir(EXPECTED_USER), `${EXPECTED_USER}.txt`)
        )
    ).password;
    } catch {
        // If the file doesn't exist or can't be read, we keep the default password
    }
    const { zmcdRateLimit, fetchFilesRateLimit, systemRecoveryRateLimit, downloadRateLimit, getBrowserSessionRateLimit, fetchAppsRateLimit, getRequestIP } = require('./rateLimiters');
    const moderationDir = path.resolve(__dirname, '../../moderation');
    const knownIpsPath = path.join(moderationDir, 'known_ips.txt');
    const bannedIpsPath = path.join(moderationDir, 'banned_ips.json');
    const ipLogsPath = path.join(moderationDir, 'ip_logs.txt');
    // make the dirs if they don't exist
    fs.mkdirSync(moderationDir, { recursive: true });
    if (!fs.existsSync(bannedIpsPath)) {
        fs.writeFileSync(bannedIpsPath, JSON.stringify({ ips: [] }, null, 2));
    }
    if (!fs.existsSync(knownIpsPath)) {
        fs.writeFileSync(knownIpsPath, '');
    }
    if (!fs.existsSync(ipLogsPath)) {
        fs.writeFileSync(ipLogsPath, '');
    }

    function getUserShard(username) {
        return crypto
            .createHash('sha256')
            .update(String(username))
            .digest('hex')
            .slice(0, 3);
    }


    const readIpList = (filePath) => {
        try {
            return fs.readFileSync(filePath, 'utf8').split(/\r?\n/).map((line) => line).filter((line) => line.length > 0);
        } catch (e) {
            return [];
        }
    };
    const knownIps = readIpList(knownIpsPath);
    const bannedIpdata = JSON.parse(fs.readFileSync(bannedIpsPath));
    const bannedIps = Array.isArray(bannedIpdata.ips) ? bannedIpdata.ips.map((entry) => entry.address).filter((address) => typeof address === 'string' && address.length > 0) : [];
    async function isValidUpdateUser(username, password) {
        const normalizedUsername = String(username || '');
        const normalizedPassword = String(password || '');
        if (!normalizedUsername || !normalizedPassword) return false;

        if (!/^[a-zA-Z0-9_-]{3,20}$/.test(normalizedUsername)) {
            return false;
        }
        const userDir = getUserDir(normalizedUsername);
        const authPath = path.join(userDir, `${normalizedUsername}.txt`);


        try {
            const data = JSON.parse(await fsp.readFile(authPath, 'utf8'));
            if (!data || typeof data !== 'object') return false;
            return String(data.username || '') === normalizedUsername
                && String(data.password || '') === normalizedPassword;
        } catch (e) {
            return false;
        }
    }
    proxyServer.WS('/ws/fswatch', (ws, req) => {
        if (!fetchFilesRateLimit(req, null)) {
            ws.close(1014, 'rate limit exceeded');
            return;
        }
        handleWatchConnection(ws, req);
    });
    // register websocket handler for app polling through the proxy
    // mount zmcd and fetchfiles handlers under proxy routes
    const download = require('./download');
    const MAX_REQUEST_BODY = 100 * 1024 * 1024; // 100 MB

    async function processFetchfilesRequest(req, res) {
        try {
            await fetchfiles.handleFetchfiles(req, res);
        } catch (e) {
            logger.error('fetchfiles handler error: ' + e.message);
            try {
                if (!res.headersSent) {
                    if (e.message == 'Storage Exceeded: cannot write file') {
                        res.writeHead(413, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ error: e.message }));
                    } else {
                        res.writeHead(500, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ error: 'Server Error' }));
                    }
                }
            } catch (er) {
                logger.debug('Failed to write fetchfiles error response: ' + er.message);
            }
        }
    }
    proxyServer.addToOnRequestPipeline((req, res) => {
        const ip = getRequestIP(req);
        fsp.appendFile(ipLogsPath, `${ip} - ${req.url} - ${req.headers['x-username'] || 'unknown'} - ${new Date()}` + '\n').catch(() => {});
        if (!knownIps.includes(ip)) {
            knownIps.push(ip);
            fsp.appendFile(knownIpsPath, ip + '\n').catch(() => {});
        }
        if (bannedIps.includes(ip)) {
            const banEntry = bannedIpdata.ips.find((entry) => entry.address === ip);
            if (banEntry && banEntry.expiration) {
                const expirationDate = new Date(banEntry.expiration * 1000);
                const daysRemaining = Math.ceil((expirationDate - new Date()) / (1000 * 60 * 60 * 24));
                if (daysRemaining > 0) {
                    console.log('(SERVER) banned ip: ' + ip + ' url: ' + req.url + " username: " + (req.headers['x-username'] || 'unknown'));
                    res.writeHead(403);
                    res.end(JSON.stringify({ error: `You have been banned. Yep. Expires in ${daysRemaining < 34 ? daysRemaining : 34} days.` }));
                    return true;
                }
            }
            else {
                res.writeHead(403);
                res.end(JSON.stringify({ error: "You have been banned. Yep. Expires in 34 days." }));
                return true;
            }
        }

        if (req.url.startsWith('/server/zmcd')) {
            // strip prefix so handler sees original paths
            let passed = zmcdRateLimit(req, res);
            if (!passed) return true;
            req.url = req.url.slice('/server/zmcd'.length) || '/';
            try {
                const zmcd = require('./zmcd');
                zmcd.handleZMCd(req, res);
            } catch (e) {
                logger.error('zmcd handler error: ' + e.message);
                res.writeHead(500);
                res.end('Server Error');
            }
            return true;
        }
        if (req.url.startsWith('/server/fetchApps')) {
            let passed = fetchAppsRateLimit(req, res);
            if (!passed) return true;
            req.url = req.url.slice('/server/fetchApps'.length) || '/';
            try {
                handleFetchApps(req, res);
            } catch (e) {
                logger.error('fetchApps handler error: ' + e.message);
                res.writeHead(500);
                res.end('Server Error');
            }
            return true;
        }
        if (req.url.startsWith('/server/download')) {
            let passed = downloadRateLimit(req, res);
            if (!passed) return true;
            req.url = req.url.slice('/server/download'.length) || '/';
            try {
                const maybe = download.handleDownload(req, res);
                if (maybe && typeof maybe.then === 'function') maybe.catch((e) => {
                    logger.error('download handler error: ' + e.message);
                    try { res.writeHead(500); res.end('Server Error'); } catch (er) {
                        logger.debug('Failed to write download error response: ' + er.message);
                    }
                });
            } catch (e) {
                logger.error('download handler error: ' + e.message);
                res.writeHead(500);
                res.end('Server Error');
            }
            return true;
        }
        if (req.url.startsWith('/server/fetchfiles')) {
            if (!fetchFilesRateLimit(req, res)) return true;
            req.url = req.url.slice('/server/fetchfiles'.length) || '/';
            processFetchfilesRequest(req, res);
            return true;
        }
        if (req.url.startsWith('/server/updatesystem')) {
            if (!systemRecoveryRateLimit(req, res)) return true;
            (async () => {
                try {
                    const parsed = new URL(req.url, 'http://localhost');
                    const username = req.headers['x-username'];
                    const password = req.headers['x-password'];
                    const forceUpdate = ['1', 'true', 'yes'].includes(String(parsed.searchParams.get('forceUpdate') || '').toLowerCase());

                    if (!username) {
                        res.writeHead(400, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ ok: false, updated: false, reason: 'missing_username' }));
                        return;
                    }

                    if (!(await isValidUpdateUser(username, password))) {
                        res.writeHead(401, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ ok: false, updated: false, reason: 'unauthorized' }));
                        return;
                    }

                    const result = await updateUserSystemApps(username, forceUpdate);
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify(result));
                } catch (e) {
                    logger.error('updatesystem handler error: ' + e.message);
                    if (!res.headersSent) {
                        res.writeHead(500, { 'Content-Type': 'application/json' });
                    }
                    if (!res.writableEnded) {
                        res.end(JSON.stringify({ ok: false, updated: false, reason: 'server_error' }));
                    }
                }
            })();
            return true;
        }
        if (req.url.startsWith('/server/systemRecovery')) {
            if (!systemRecoveryRateLimit(req, res)) return true;
            req.url = req.url.slice('/server/systemRecovery'.length) || '/';
            try {
                systemRecovery.handleSystemRecoveryRequest(req, res);
            } catch (e) {
                logger.error('systemRecovery handler error: ' + e.message);
                res.writeHead(500);
                res.end('Server Error');
            }
            return true;
        }
        if (req.url.startsWith('/moderation') && !req.url.includes('/ban') && !req.url.includes('/mailEveryone')) {
            if (!zmcdRateLimit(req, res)) return true;
            const authHeader = req.headers.authorization || '';
            const b64auth = authHeader.split(' ') || '';
            let getCredentials = null;
            try {
                const [login, password] = Buffer.from(b64auth[1], 'base64').toString().split(':');
                getCredentials = { login, password };
            } catch {}
            // Change these to your actual desired credentials
            const login = getCredentials?.login;
            const password = getCredentials?.password;

            if (!login || !password || login !== EXPECTED_USER || password !== EXPECTED_PASS) {
                res.writeHead(401, {
                    'WWW-Authenticate': 'Basic realm="Moderation Dashboard"',
                    'Content-Type': 'text/plain'
                });
                res.end('Authentication required to view logs.');
                return true; // Stops the connection here before exposing logs
            }
            (async () => {          
                const html = `<!DOCTYPE html>
                <html lang="en">
                <head>
                    <meta charset="UTF-8">
                    <meta name="viewport" content="width=device-width, initial-scale=1.0">
                    <title>Moderation</title>
                </head>
                <body>
                    <h1>Moderation</h1>
                    <p>Known IPs: ${knownIps.join(', ')}</p>
                    <p>Banned IPs: ${bannedIps.join(', ')}</p>
                    <p>IP Logs: <pre>${fs.existsSync(ipLogsPath) ? await fsp.readFile(ipLogsPath, 'utf8') : 'No logs available'}</pre></p>
                    <input type="text" id="passwordInput" placeholder="Password"/>
                    <script>
                        function banIp(ip) {
                            fetch('/moderation/ban', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ ip, password: document.getElementById('passwordInput').value, expiration: document.getElementById('expirationInput').value || 34 }) // default expiration of 30 days
                            }).then(response => response.json())
                                .then(data => {
                                    if (data.success) {
                                        alert('IP banned successfully');
                                    } else {
                                        alert('Failed to ban IP: ' + data.error);
                                    }
                                }).catch(err => {
                                    alert('Error banning IP: ' + err.message);
                                });
                        }
                        function unBanIp(ip) {
                            fetch('/moderation/ban', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ ip, password: document.getElementById('passwordInput').value, unban: true }) // unban flag
                            }).then(response => response.json())
                                .then(data => {
                                    if (data.success) {
                                        alert('IP unbanned successfully');
                                    } else {
                                        alert('Failed to unban IP: ' + data.error);
                                    }
                                }).catch(err => {
                                    alert('Error unbanning IP: ' + err.message);
                                });
                        }
                        function mailEveryone(msg) {
                            fetch('/moderation/mailEveryone', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ message: msg, password: document.getElementById('passwordInput').value })
                            }).then(response => response.json())
                                .then(data => {
                                    if (data.success) {
                                        alert('Message sent to everyone successfully');
                                    } else {
                                        alert('Failed to send message: ' + data.error);
                                    }
                                }).catch(err => {
                                    alert('Error sending message: ' + err.message);
                                });
                        }
                    </script>
                    <input type="text" id="ipToUnban" placeholder="Enter IP to unban">
                    <button onclick="unBanIp(document.getElementById('ipToUnban').value)">Unban IP</button>
                    <br><br>
                    <input type="text" id="ipToBan" placeholder="Enter IP to ban">
                    <input type="number" id="expirationInput" placeholder="Expiration (days)" defaultValue="30">
                    <button onclick="banIp(document.getElementById('ipToBan').value)">Ban IP</button>
                    <br><br>
                    <textarea id="messageToMail" placeholder="Enter message to mail everyone"></textarea>
                    <button onclick="mailEveryone(document.getElementById('messageToMail').value)">Mail Everyone</button>
                </body>
                </body>
                </html>`;
                res.writeHead(200, { 'Content-Type': 'text/html' });
                res.end(html);
            })();
            return true;
        }
        if (req.url.startsWith('/moderation/ban')) {
            if (!zmcdRateLimit(req, res)) return true;
            (async () => {
                try {
                    let body = '';
                    req.on('data', chunk => {
                        body += chunk.toString();
                        if (body.length > MAX_REQUEST_BODY) {
                            res.writeHead(413, { 'Content-Type': 'application/json' });
                            res.end(JSON.stringify({ success: false, error: 'Request body too large' }));
                            req.connection.destroy();
                        }
                    });
                    req.on('end', async () => {
                        const data = JSON.parse(body);
                        const ipToBan = data.ip;
                        const password = data.password;

                        if (!ipToBan || !password) {
                            res.writeHead(400, { 'Content-Type': 'application/json' });
                            res.end(JSON.stringify({ success: false, error: 'Missing IP or password' }));
                            return;
                        }
                        if (password !== EXPECTED_PASS) {
                            res.writeHead(401, { 'Content-Type': 'application/json' });
                            res.end(JSON.stringify({ success: false, error: 'Unauthorized' }));
                            return;
                        }

                        if (!bannedIps.includes(ipToBan)) {
                            bannedIps.push(ipToBan);
                            data.expiration = Math.floor(Date.now() / 1000) + data.expiration * 24 * 60 * 60; // convert to timestamp in seconds since epoch
                            const expiration = data.expiration || Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60; // default to 30 days from now
                            bannedIpdata.ips.push({ address: ipToBan, expiration });
                            await fsp.writeFile(bannedIpsPath, JSON.stringify(bannedIpdata, null, 2));
                        } else if (data.unban) {
                            // Unban logic
                            const index = bannedIps.indexOf(ipToBan);
                            if (index > -1) {
                                bannedIps.splice(index, 1);
                                bannedIpdata.ips = bannedIpdata.ips.filter(entry => entry.address !== ipToBan);
                                await fsp.writeFile(bannedIpsPath, JSON.stringify(bannedIpdata, null, 2));
                            }
                        } else {
                            // try updating expiration if provided
                            if (data.expiration) {
                                const banEntry = bannedIpdata.ips.find(entry => entry.address === ipToBan);
                                if (banEntry) {
                                    banEntry.expiration = Math.floor(Date.now() / 1000) + data.expiration * 24 * 60 * 60;
                                    await fsp.writeFile(bannedIpsPath, JSON.stringify(bannedIpdata, null, 2));
                                }
                            }
                        }
                        res.writeHead(200, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ success: true }));
                    });
                } catch (e) {
                    logger.error('moderation/ban handler error: ' + e.message);
                    res.writeHead(500, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Server Error' }));
                }
            })();
            return true;
        }
        if (req.url.startsWith('/moderation/mailEveryone')) {
            if (!zmcdRateLimit(req, res)) return true;
            (async () => {
                try {
                    let body = '';
                    req.on('data', chunk => {
                        body += chunk.toString();
                        if (body.length > MAX_REQUEST_BODY) {
                            res.writeHead(413, { 'Content-Type': 'application/json' });
                            res.end(JSON.stringify({ success: false, error: 'Request body too large' }));
                            req.connection.destroy();
                        }
                    });
                    req.on('end', async () => {
                        const data = JSON.parse(body);
                        const message = data.message;
                        const password = data.password;

                        if (!message || !password) {
                            res.writeHead(400, { 'Content-Type': 'application/json' });
                            res.end(JSON.stringify({ success: false, error: 'Missing message or password' }));
                            return;
                        }
                        if (password !== EXPECTED_PASS) {
                            res.writeHead(401, { 'Content-Type': 'application/json' });
                            res.end(JSON.stringify({ success: false, error: 'Unauthorized' }));
                            return;
                        }

                        logger.info(`Mailing everyone: ${message}`);
                        const shardDirs = fs.readdirSync(userAccountsDir, {
                            withFileTypes: true
                        }).filter(entry => entry.isDirectory());

                        for (const shard of shardDirs) {
                            const shardPath = path.join(userAccountsDir, shard.name);

                            const userDirs = fs.readdirSync(shardPath, {
                                withFileTypes: true
                            }).filter(entry => entry.isDirectory());

                            for (const user of userDirs) {
                                const username = user.name;

                                // Verify that this directory belongs to the expected shard.
                                if (getUserShard(username) !== shard.name) continue;

                                const userDir = path.join(shardPath, username);

                                const authFile = path.join(userDir, `${username}.txt`);
                                if (!fs.existsSync(authFile)) continue;

                                const inboxPath = path.join(
                                    userDir,
                                    'root/systemfiles/userprofile/startupNotifications'
                                );

                                fs.mkdirSync(inboxPath, { recursive: true });

                                fs.writeFileSync(
                                    path.join(inboxPath, `notification-${Date.now()}.txt`),
                                    message
                                );
                            }
                        }
                        res.writeHead(200, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ success: true }));
                    });
                } catch (e) {
                    logger.error('moderation/mailEveryone handler error: ' + e.message);
                    res.writeHead(500, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Server Error' }));
                }
            })();
            return true;
        }
    });
}
module.exports = { startFlowAwayGoldenBody };