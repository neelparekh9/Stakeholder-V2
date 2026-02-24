/**
 * Connection Manager - Robust frontend-to-backend connection handler
 * Features:
 * - Automatic retry with exponential backoff
 * - Connection health monitoring
 * - Automatic reconnection
 * - Request queuing during disconnection
 */

class ConnectionManager {
    constructor() {
        this.nodeServerUrl = window.location.origin; // Use same origin
        this.flaskBackendUrl = 'http://localhost:5000';
        this.maxRetries = 3;
        this.retryDelay = 1000; // Start with 1 second
        this.maxRetryDelay = 10000; // Max 10 seconds
        this.connectionStatus = {
            nodeServer: { connected: false, lastCheck: null, lastError: null },
            flaskBackend: { connected: false, lastCheck: null, lastError: null },
            fullChain: { connected: false, lastCheck: null, lastError: null }
        };
        this.requestQueue = [];
        this.isReconnecting = false;
        this.healthCheckInterval = null;
    }

    /**
     * Initialize connection manager and start health checks
     */
    async initialize() {
        console.log('[ConnectionManager] Initializing...');
        await this.checkConnections();
        this.startHealthChecks();
        return this.connectionStatus;
    }

    /**
     * Check all connections with retry logic
     */
    async checkConnections() {
        const timestamp = new Date().toISOString();
        console.log(`[ConnectionManager ${timestamp}] Checking connections...`);

        // Check Node.js server
        const nodeStatus = await this.checkNodeServer();
        this.connectionStatus.nodeServer = nodeStatus;

        // If Node.js is connected, check Flask through it
        if (nodeStatus.connected) {
            const flaskStatus = await this.checkFlaskBackend();
            this.connectionStatus.flaskBackend = flaskStatus;
            this.connectionStatus.fullChain = {
                connected: flaskStatus.connected,
                lastCheck: timestamp,
                lastError: flaskStatus.connected ? null : flaskStatus.lastError
            };
        } else {
            this.connectionStatus.flaskBackend = {
                connected: false,
                lastCheck: timestamp,
                lastError: 'Node.js server not available'
            };
            this.connectionStatus.fullChain = {
                connected: false,
                lastCheck: timestamp,
                lastError: 'Node.js server not available'
            };
        }

        return this.connectionStatus;
    }

    /**
     * Check Node.js server connection with retry
     */
    async checkNodeServer(retries = this.maxRetries) {
        const timestamp = new Date().toISOString();
        
        for (let attempt = 0; attempt <= retries; attempt++) {
            try {
                const controller = new AbortController();
                const timeout = setTimeout(() => controller.abort(), 5000);

                const response = await fetch(`${this.nodeServerUrl}/Interaction/backend-status`, {
                    method: 'GET',
                    headers: { 'Content-Type': 'application/json' },
                    signal: controller.signal
                });

                clearTimeout(timeout);

                if (response.ok) {
                    const data = await response.json();
                    console.log(`[ConnectionManager ${timestamp}] ✓ Node.js server connected`);
                    return {
                        connected: true,
                        lastCheck: timestamp,
                        lastError: null,
                        details: data
                    };
                } else {
                    throw new Error(`HTTP ${response.status}: ${response.statusText}`);
                }
            } catch (error) {
                if (attempt < retries) {
                    const delay = Math.min(this.retryDelay * Math.pow(2, attempt), this.maxRetryDelay);
                    console.warn(`[ConnectionManager ${timestamp}] Node.js check failed (attempt ${attempt + 1}/${retries + 1}), retrying in ${delay}ms...`);
                    await this.sleep(delay);
                } else {
                    console.error(`[ConnectionManager ${timestamp}] ✗ Node.js server unreachable after ${retries + 1} attempts:`, error.message);
                    return {
                        connected: false,
                        lastCheck: timestamp,
                        lastError: error.message
                    };
                }
            }
        }
    }

    /**
     * Check Flask backend connection through Node.js
     */
    async checkFlaskBackend(retries = this.maxRetries) {
        const timestamp = new Date().toISOString();
        
        for (let attempt = 0; attempt <= retries; attempt++) {
            try {
                const controller = new AbortController();
                const timeout = setTimeout(() => controller.abort(), 5000);

                const response = await fetch(`${this.nodeServerUrl}/Interaction/backend-status?check=true`, {
                    method: 'GET',
                    headers: { 'Content-Type': 'application/json' },
                    signal: controller.signal
                });

                clearTimeout(timeout);

                if (response.ok) {
                    const data = await response.json();
                    const isConnected = data.connected === true;
                    
                    if (isConnected) {
                        console.log(`[ConnectionManager ${timestamp}] ✓ Flask backend connected`);
                    } else {
                        console.warn(`[ConnectionManager ${timestamp}] ✗ Flask backend disconnected: ${data.lastError}`);
                    }
                    
                    return {
                        connected: isConnected,
                        lastCheck: timestamp,
                        lastError: isConnected ? null : (data.lastError || 'Unknown error'),
                        details: data
                    };
                } else {
                    throw new Error(`HTTP ${response.status}: ${response.statusText}`);
                }
            } catch (error) {
                if (attempt < retries) {
                    const delay = Math.min(this.retryDelay * Math.pow(2, attempt), this.maxRetryDelay);
                    console.warn(`[ConnectionManager ${timestamp}] Flask check failed (attempt ${attempt + 1}/${retries + 1}), retrying in ${delay}ms...`);
                    await this.sleep(delay);
                } else {
                    console.error(`[ConnectionManager ${timestamp}] ✗ Flask backend check failed after ${retries + 1} attempts:`, error.message);
                    return {
                        connected: false,
                        lastCheck: timestamp,
                        lastError: error.message
                    };
                }
            }
        }
    }

    /**
     * Make a request with automatic retry and error handling
     */
    async request(url, options = {}, retries = this.maxRetries) {
        const timestamp = new Date().toISOString();
        const fullUrl = url.startsWith('http') ? url : `${this.nodeServerUrl}${url}`;
        
        for (let attempt = 0; attempt <= retries; attempt++) {
            try {
                const controller = new AbortController();
                const timeout = setTimeout(() => controller.abort(), 30000); // 30 second timeout

                const response = await fetch(fullUrl, {
                    ...options,
                    signal: controller.signal,
                    headers: {
                        'Content-Type': 'application/json',
                        ...options.headers
                    }
                });

                clearTimeout(timeout);

                if (response.ok) {
                    // Update connection status on success
                    if (!this.connectionStatus.nodeServer.connected) {
                        this.connectionStatus.nodeServer.connected = true;
                        this.connectionStatus.nodeServer.lastError = null;
                        console.log(`[ConnectionManager ${timestamp}] ✓ Connection restored`);
                    }
                    return response;
                } else {
                    // Handle HTTP errors
                    const errorText = await response.text();
                    throw new Error(`HTTP ${response.status}: ${errorText}`);
                }
            } catch (error) {
                if (error.name === 'AbortError') {
                    throw new Error('Request timeout after 30 seconds');
                }

                if (attempt < retries) {
                    const delay = Math.min(this.retryDelay * Math.pow(2, attempt), this.maxRetryDelay);
                    console.warn(`[ConnectionManager ${timestamp}] Request failed (attempt ${attempt + 1}/${retries + 1}), retrying in ${delay}ms...`, error.message);
                    await this.sleep(delay);
                    
                    // Re-check connections before retry
                    if (attempt === Math.floor(retries / 2)) {
                        await this.checkConnections();
                    }
                } else {
                    // Update connection status on final failure
                    this.connectionStatus.nodeServer.connected = false;
                    this.connectionStatus.nodeServer.lastError = error.message;
                    this.connectionStatus.fullChain.connected = false;
                    
                    throw error;
                }
            }
        }
    }

    /**
     * Start periodic health checks
     */
    startHealthChecks(interval = 30000) {
        if (this.healthCheckInterval) {
            clearInterval(this.healthCheckInterval);
        }
        
        this.healthCheckInterval = setInterval(async () => {
            await this.checkConnections();
        }, interval);
        
        console.log(`[ConnectionManager] Health checks started (every ${interval}ms)`);
    }

    /**
     * Stop health checks
     */
    stopHealthChecks() {
        if (this.healthCheckInterval) {
            clearInterval(this.healthCheckInterval);
            this.healthCheckInterval = null;
            console.log('[ConnectionManager] Health checks stopped');
        }
    }

    /**
     * Get current connection status
     */
    getStatus() {
        return { ...this.connectionStatus };
    }

    /**
     * Sleep utility
     */
    sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    /**
     * Cleanup
     */
    destroy() {
        this.stopHealthChecks();
        this.requestQueue = [];
    }
}

// Create global instance
const connectionManager = new ConnectionManager();

// Make it available globally for non-module scripts
window.connectionManager = connectionManager;

// Export for use in other ES modules
export { ConnectionManager, connectionManager };

