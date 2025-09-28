// Sidepanel JavaScript functionality
class ScraperUI {
    constructor() {
        this.inputText = document.getElementById('inputText');
        this.scrapeBtn = document.getElementById('scrapeBtn');
        this.clearBtn = document.getElementById('clearBtn');
        this.downloadBtn = document.getElementById('downloadBtn');
        this.result = document.getElementById('result');
        this.status = document.getElementById('status');
        this.outputFormat = document.getElementById('outputFormat');
        this.provider = document.getElementById('provider');
        this.apiKey = document.getElementById('apiKey');
        this.saveSettingsBtn = document.getElementById('saveSettingsBtn');
        
        // Store the last scraped data for download
        this.lastScrapedData = null;
        this.lastFormat = 'json';
        
        this.initEventListeners();
        this.loadSettings();
    }

    initEventListeners() {
        this.scrapeBtn.addEventListener('click', () => this.handleScrape());
        this.clearBtn.addEventListener('click', () => this.handleClear());
        this.downloadBtn.addEventListener('click', () => this.handleDownload());
        this.saveSettingsBtn.addEventListener('click', () => this.handleSaveSettings());
    document.getElementById('testApiBtn')?.addEventListener('click', () => this.handleTestApi());
        
        // Enable scrape button only when there's text
        this.inputText.addEventListener('input', () => {
            this.scrapeBtn.disabled = !this.inputText.value.trim();
        });

        // Handle Enter key in textarea
        this.inputText.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                this.handleScrape();
            }
        });
    }

    async handleScrape() {
        const query = this.inputText.value.trim();
        if (!query) {
            this.showStatus('Please enter what you want to scrape', 'error');
            return;
        }

        this.setLoading(true);
        this.showStatus('Scraping current page...', 'loading');

        try {
            // Get current active tab
            const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
            const currentTab = tabs[0];

            if (!currentTab) {
                throw new Error('No active tab found');
            }

            // Send message to background script to perform scraping
            const response = await chrome.runtime.sendMessage({
                action: 'scrape',
                query: query,
                tabId: currentTab.id,
                url: currentTab.url,
                outputFormat: this.outputFormat.value,
                provider: this.provider?.value
            });

            if (response.success) {
                this.displayResult(response.data, this.outputFormat.value);
                this.lastScrapedData = response.data;
                this.lastFormat = this.outputFormat.value;
                this.downloadBtn.disabled = false;
                const aiMeta = response.ai;
                const metaNote = aiMeta ? ` [provider: ${aiMeta.providerUsed}${aiMeta.model ? `, model: ${aiMeta.model}` : ''}${aiMeta.ok === false ? ', fallback' : ''}]` : '';
                this.showStatus(`Scraping completed successfully!${metaNote}`, 'success');
            } else {
                throw new Error(response.error || 'Scraping failed');
            }

        } catch (error) {
            console.error('Scraping error:', error);
            this.displayResult(`Error: ${error.message}`);
            this.showStatus('Scraping failed. Please try again.', 'error');
        } finally {
            this.setLoading(false);
        }
    }

    async handleTestApi() {
        const diag = document.getElementById('apiDiag');
        diag.textContent = 'Testing...';
        try {
            const res = await chrome.runtime.sendMessage({ action: 'aiProcess', provider: this.provider.value, outputFormat: 'raw', query: 'Return OK' });
            if (res?.success) {
                const aiMeta = res.ai;
                diag.textContent = `OK via ${aiMeta?.providerUsed || 'unknown'}${aiMeta?.model ? ` (${aiMeta.model})` : ''}`;
            } else {
                diag.textContent = 'Failed (check key/provider)';
            }
        } catch (e) {
            diag.textContent = 'Error testing API';
        }
    }

    async loadSettings() {
        try {
            const data = await chrome.storage.local.get(['provider', 'apiKey']);
            if (data.provider) this.provider.value = data.provider;
            if (data.apiKey) this.apiKey.value = data.apiKey; // remains masked
        } catch (e) {
            console.error('Failed to load settings');
        }
    }

    async handleSaveSettings() {
        const provider = this.provider.value;
        const apiKey = this.apiKey.value.trim();
        if (!apiKey) {
            this.showSettingsStatus('Please enter an API key', 'error');
            return;
        }
        try {
            await chrome.storage.local.set({ provider, apiKey });
            this.showSettingsStatus('Saved API settings', 'success');
            setTimeout(() => this.hideSettingsStatus(), 1500);
        } catch (e) {
            this.showSettingsStatus('Failed to save settings', 'error');
        }
    }

    showSettingsStatus(message, type) {
        const el = document.getElementById('apiSettingsStatus');
        el.textContent = message;
        el.className = `status ${type}`;
        el.style.display = 'block';
    }

    hideSettingsStatus() {
        const el = document.getElementById('apiSettingsStatus');
        el.style.display = 'none';
    }

    handleClear() {
        this.inputText.value = '';
        this.result.textContent = 'Click "Scrape Page" to extract data from the current webpage...';
        this.hideStatus();
        this.scrapeBtn.disabled = true;
        this.downloadBtn.disabled = true;
        this.lastScrapedData = null;
    }

    handleDownload() {
        if (!this.lastScrapedData) {
            this.showStatus('No data available to download', 'error');
            return;
        }

        try {
            const format = this.lastFormat;
            let content, filename, mimeType;

            switch (format) {
                case 'csv':
                    content = this.formatAsCSV(this.lastScrapedData);
                    filename = `scraped_data_${this.getTimestamp()}.csv`;
                    mimeType = 'text/csv';
                    break;
                case 'raw':
                    content = this.formatAsRaw(this.lastScrapedData);
                    filename = `scraped_data_${this.getTimestamp()}.txt`;
                    mimeType = 'text/plain';
                    break;
                case 'json':
                default:
                    content = this.formatAsJSON(this.lastScrapedData);
                    filename = `scraped_data_${this.getTimestamp()}.json`;
                    mimeType = 'application/json';
                    break;
            }

            this.downloadFile(content, filename, mimeType);
            this.showStatus(`Downloaded as ${filename}`, 'success');

        } catch (error) {
            console.error('Download error:', error);
            this.showStatus('Failed to download file', 'error');
        }
    }

    downloadFile(content, filename, mimeType) {
        const blob = new Blob([content], { type: mimeType });
        const url = URL.createObjectURL(blob);
        
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.style.display = 'none';
        
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        
        // Clean up the URL object
        setTimeout(() => URL.revokeObjectURL(url), 100);
    }

    getTimestamp() {
        const now = new Date();
        return now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
    }

    displayResult(data, format = 'json') {
        let formattedData;
        
        try {
            switch (format) {
                case 'csv':
                    formattedData = this.formatAsCSV(data);
                    break;
                case 'raw':
                    formattedData = this.formatAsRaw(data);
                    break;
                case 'json':
                default:
                    formattedData = this.formatAsJSON(data);
                    break;
            }
            
            this.result.textContent = formattedData;
        } catch (error) {
            console.error('Error formatting data:', error);
            this.result.textContent = `Error formatting data: ${error.message}`;
        }
    }

    formatAsJSON(data) {
        if (typeof data === 'object') {
            return JSON.stringify(data, null, 2);
        }
        return data || 'No data found';
    }

    formatAsCSV(data) {
        if (!data || typeof data !== 'object') {
            return data || 'No data found';
        }

        // Handle arrays of objects
        if (Array.isArray(data)) {
            if (data.length === 0) return 'No data found';
            
            const headers = Object.keys(data[0]);
            const csvHeader = headers.join(',');
            const csvRows = data.map(item => 
                headers.map(header => {
                    const value = item[header];
                    // Escape quotes and wrap in quotes if contains comma or quote
                    if (typeof value === 'string' && (value.includes(',') || value.includes('"'))) {
                        return `"${value.replace(/"/g, '""')}"`;
                    }
                    return value;
                }).join(',')
            );
            
            return [csvHeader, ...csvRows].join('\n');
        }

        // Handle objects with array properties
        let csvContent = '';
        for (const [key, value] of Object.entries(data)) {
            if (Array.isArray(value) && value.length > 0) {
                csvContent += `\n${key.toUpperCase()}:\n`;
                if (typeof value[0] === 'object') {
                    const headers = Object.keys(value[0]);
                    csvContent += headers.join(',') + '\n';
                    csvContent += value.map(item => 
                        headers.map(header => {
                            const val = item[header];
                            if (typeof val === 'string' && (val.includes(',') || val.includes('"'))) {
                                return `"${val.replace(/"/g, '""')}"`;
                            }
                            return val;
                        }).join(',')
                    ).join('\n') + '\n';
                } else {
                    csvContent += value.join('\n') + '\n';
                }
            } else if (typeof value !== 'object') {
                csvContent += `${key},${value}\n`;
            }
        }

        return csvContent || 'No data available for CSV format';
    }

    formatAsRaw(data) {
        if (!data) return 'No data found';
        
        if (typeof data === 'object') {
            let rawText = '';
            
            const formatValue = (value, indent = 0) => {
                const spaces = '  '.repeat(indent);
                
                if (Array.isArray(value)) {
                    return value.map(item => {
                        if (typeof item === 'object') {
                            return Object.entries(item).map(([k, v]) => 
                                `${spaces}- ${k}: ${v}`
                            ).join('\n');
                        }
                        return `${spaces}- ${item}`;
                    }).join('\n');
                } else if (typeof value === 'object') {
                    return Object.entries(value).map(([k, v]) => 
                        `${spaces}${k}: ${formatValue(v, indent + 1)}`
                    ).join('\n');
                }
                
                return value;
            };

            for (const [key, value] of Object.entries(data)) {
                rawText += `${key.toUpperCase()}:\n${formatValue(value, 1)}\n\n`;
            }
            
            return rawText.trim();
        }
        
        return data.toString();
    }

    setLoading(isLoading) {
        this.scrapeBtn.disabled = isLoading;
        this.scrapeBtn.textContent = isLoading ? 'Scraping...' : 'Scrape Page';
    }

    showStatus(message, type) {
        this.status.textContent = message;
        this.status.className = `status ${type}`;
        this.status.style.display = 'block';
    }

    hideStatus() {
        this.status.style.display = 'none';
    }
}

// Initialize the scraper UI when the DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    new ScraperUI();
});

// Listen for messages from background script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'updateResult') {
        const ui = document.querySelector('.scraper-ui');
        if (ui) {
            ui.displayResult(message.data);
        }
    }
});