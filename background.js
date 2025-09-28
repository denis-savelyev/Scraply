chrome.runtime.onInstalled.addListener(() => {
    console.log('AI Web Scraper extension installed.');
});

// Handle extension icon clicks to open sidepanel
chrome.action.onClicked.addListener(async (tab) => {
    console.log('Extension icon clicked for tab:', tab.id);
    
    try {
        // Try to open the sidepanel
        await chrome.sidePanel.open({ windowId: tab.windowId });
        console.log('Sidepanel opened successfully');
    } catch (error) {
        console.error('Error opening sidepanel:', error);
        
        // Alternative approach for older Chrome versions
        try {
            await chrome.sidePanel.setOptions({
                tabId: tab.id,
                path: 'sidepanel.html',
                enabled: true
            });
            await chrome.sidePanel.open({ tabId: tab.id });
            console.log('Sidepanel opened with alternative method');
        } catch (altError) {
            console.error('Alternative method failed:', altError);
        }
    }
});

// Handle messages from sidepanel and content scripts
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    console.log('Background received message:', request);

    if (request.action === 'scrape') {
        handleScrapeRequest(request, sendResponse);
        return true; // Keep the message channel open for async response
    }

    if (request.action === 'aiProcess') {
        handleAIProcessRequest(request, sendResponse);
        return true;
    }

    return false;
});

async function handleScrapeRequest(request, sendResponse) {
    try {
        const { query, tabId, url, outputFormat = 'json' } = request;
        
        // Inject content script into the current tab
        await chrome.scripting.executeScript({
            target: { tabId: tabId },
            files: ['content.js']
        });

        // Send scraping instructions to content script
        const response = await chrome.tabs.sendMessage(tabId, {
            action: 'performScrape',
            query: query,
            url: url,
            outputFormat: outputFormat
        });

        if (response && response.success) {
            // Process the scraped data with AI via provider
            const { data: aiData, meta: aiMeta } = await processWithProviderAI({ rawData: response.data, query, outputFormat, providerHint: request.provider });
            
            sendResponse({
                success: true,
                data: aiData,
                rawData: response.data,
                format: outputFormat,
                ai: aiMeta
            });
        } else {
            throw new Error(response?.error || 'Failed to scrape data');
        }

    } catch (error) {
        console.error('Scraping error in background:', error);
        sendResponse({
            success: false,
            error: error.message || 'An error occurred while scraping'
        });
    }
}

// Hidden system prompt (not visible in UI), always prepended to prompts
const SYSTEM_PROMPT = `You are an assistant that reformats and summarizes scraped webpage data for end users. 
Rules:
- Be concise and structured.
- Never include secrets or API keys.
- Respect requested output format: JSON, CSV, or plain text.
- When data is ambiguous or incomplete, state assumptions clearly.`;

async function processWithProviderAI({ rawData, query, outputFormat = 'json', providerHint }) {
    // Read provider and apiKey from storage; allow hint override for provider
    const { provider: storedProvider, apiKey } = await chrome.storage.local.get(['provider', 'apiKey']);
    const provider = providerHint || storedProvider || 'openai';

    if (!apiKey) {
        // If no key, fall back to local formatting similar to prior behavior
        return { data: await localFallbackProcessing(rawData, query, outputFormat, 'Missing API key - using local processing'), meta: { providerUsed: 'local-fallback', model: null, ok: true } };
    }

    try {
        const prompt = buildUserPrompt(rawData, query, outputFormat);
        if (provider === 'gemini') {
            const data = await callGemini(apiKey, prompt, outputFormat);
            return { data, meta: { providerUsed: 'gemini', model: 'gemini-1.5-flash', ok: true } };
        }
        const data = await callOpenAI(apiKey, prompt, outputFormat);
        return { data, meta: { providerUsed: 'openai', model: 'gpt-4o-mini', ok: true } };
    } catch (e) {
        console.error('Provider AI call failed:', e);
        return { data: await localFallbackProcessing(rawData, query, outputFormat, 'AI call failed - using local processing'), meta: { providerUsed: 'local-fallback', model: null, ok: false, error: String(e) } };
    }
}

function buildUserPrompt(rawData, query, outputFormat) {
    const formatInstruction = outputFormat === 'csv' ? 'Return CSV only.' : outputFormat === 'raw' ? 'Return plain text only.' : 'Return minified JSON only.';
    const user = `Task: ${query}\nOutput format: ${outputFormat}\n${formatInstruction}\nData:\n${JSON.stringify(rawData).slice(0, 20000)}`;
    return { system: SYSTEM_PROMPT, user };
}

async function callOpenAI(apiKey, promptObj, outputFormat) {
    const body = {
        model: 'gpt-4o-mini',
        messages: [
            { role: 'system', content: promptObj.system },
            { role: 'user', content: promptObj.user }
        ],
        temperature: 0.2
    };
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify(body)
    });
    if (!res.ok) throw new Error(`OpenAI error: ${res.status}`);
    const data = await res.json();
    const content = data.choices?.[0]?.message?.content || '';
    return normalizeAIResponse(content, outputFormat);
}

async function callGemini(apiKey, promptObj, outputFormat) {
    const url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=' + encodeURIComponent(apiKey);
    const body = {
        contents: [
            { role: 'user', parts: [{ text: promptObj.system + '\n\n' + promptObj.user }] }
        ]
    };
    const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    if (!res.ok) throw new Error(`Gemini error: ${res.status}`);
    const data = await res.json();
    const content = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
    return normalizeAIResponse(content, outputFormat);
}

function normalizeAIResponse(text, outputFormat) {
    try {
        if (outputFormat === 'json') {
            // Try to parse JSON if present
            const start = text.indexOf('{');
            const end = text.lastIndexOf('}');
            if (start !== -1 && end !== -1 && end > start) {
                return JSON.parse(text.slice(start, end + 1));
            }
            return { result: text };
        }
        // For CSV and raw, just return text
        return text;
    } catch {
        return text;
    }
}

async function localFallbackProcessing(rawData, query, outputFormat, note) {
    // Keep prior behavior but annotate it
    const base = {
        query,
        timestamp: new Date().toISOString(),
        extracted_data: rawData,
        note
    };
    if (outputFormat === 'json') return base;
    if (outputFormat === 'csv') return `query,timestamp,note\n"${query.replace(/"/g, '""')}",${base.timestamp},"${note}"`;
    return `Query: ${query}\nTimestamp: ${base.timestamp}\nNote: ${note}\n`;
}

// Optional direct AI processing path for testing provider/key from UI
async function handleAIProcessRequest(request, sendResponse) {
    try {
        const { provider, query = 'Return the word OK only', outputFormat = 'raw' } = request;
        const { data, meta } = await processWithProviderAI({ rawData: { ping: true }, query, outputFormat, providerHint: provider });
        sendResponse({ success: true, data, ai: meta });
    } catch (e) {
        sendResponse({ success: false, error: String(e) });
    }
}

// Handle content script errors
chrome.runtime.onConnect.addListener((port) => {
    if (port.name === 'scraper') {
        port.onMessage.addListener((message) => {
            console.log('Background received port message:', message);
        });
    }
});