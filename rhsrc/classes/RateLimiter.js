class RateLimiter {
    constructor({ windowMs = 5000, maxRequests = 1000 } = {}) {
        this.windowMs = windowMs;
        this.maxRequests = maxRequests;
        this.clients = new Map();
    }

    check(ip) {
        const now = Date.now();
        let client = this.clients.get(ip);

        if (!client || now - client.start >= this.windowMs) {
            client = {
                start: now,
                count: 0
            };
        }

        client.count++;
        this.clients.set(ip, client);

        return {
            allowed: client.count <= this.maxRequests,
            remaining: Math.max(0, this.maxRequests - client.count),
            reset: client.start + this.windowMs
        };
    }

    cleanup() {
        const now = Date.now();

        for (const [ip, client] of this.clients) {
            if (now - client.start >= this.windowMs) {
                this.clients.delete(ip);
            }
        }
    }
}

module.exports = RateLimiter;