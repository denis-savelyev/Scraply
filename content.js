// Content script for web scraping functionality
class WebScraper {
    constructor() {
        this.setupMessageListener();
    }

    setupMessageListener() {
        chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
            if (message.action === 'performScrape') {
                this.performScrape(message.query, message.url)
                    .then(data => sendResponse({ success: true, data }))
                    .catch(error => sendResponse({ success: false, error: error.message }));
                return true; // Keep the message channel open for async response
            }
        });
    }

    async performScrape(query, url) {
        console.log('Content script performing scrape:', query);

        const results = {
            url: url,
            title: document.title,
            timestamp: new Date().toISOString(),
            query: query
        };

        // Analyze the query to determine what to extract
        const queryLower = query.toLowerCase();

        if (queryLower.includes('email')) {
            results.emails = this.extractEmails();
        }
        
        if (queryLower.includes('phone') || queryLower.includes('number')) {
            results.phones = this.extractPhoneNumbers();
        }
        
        if (queryLower.includes('link') || queryLower.includes('url')) {
            results.links = this.extractLinks();
        }
        
        if (queryLower.includes('price') || queryLower.includes('cost') || queryLower.includes('$')) {
            results.prices = this.extractPrices();
        }
        
        if (queryLower.includes('image') || queryLower.includes('img')) {
            results.images = this.extractImages();
        }
        
        if (queryLower.includes('text') || queryLower.includes('content') || queryLower.includes('paragraph')) {
            results.text = this.extractText();
        }
        
        if (queryLower.includes('heading') || queryLower.includes('title') || queryLower.includes('h1') || queryLower.includes('h2')) {
            results.headings = this.extractHeadings();
        }
        
        if (queryLower.includes('table') || queryLower.includes('data')) {
            results.tables = this.extractTables();
        }

        // If no specific extractors matched, perform general extraction
        if (Object.keys(results).length === 4) { // Only url, title, timestamp, query
            results.general = this.extractGeneral();
        }

        return results;
    }

    extractEmails() {
        const emailRegex = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g;
        const text = document.body.innerText;
        const emails = text.match(emailRegex) || [];
        return [...new Set(emails)]; // Remove duplicates
    }

    extractPhoneNumbers() {
        const phoneRegex = /(\+?1?[-.\s]?)?\(?([0-9]{3})\)?[-.\s]?([0-9]{3})[-.\s]?([0-9]{4})/g;
        const text = document.body.innerText;
        const phones = text.match(phoneRegex) || [];
        return [...new Set(phones)];
    }

    extractLinks() {
        const links = Array.from(document.querySelectorAll('a[href]')).map(link => ({
            text: link.textContent.trim(),
            href: link.href,
            title: link.title || null
        })).filter(link => link.text && link.href);
        
        return links.slice(0, 50); // Limit to first 50 links
    }

    extractPrices() {
        const priceRegex = /\$\s*\d+(?:,\d{3})*(?:\.\d{2})?|\d+(?:,\d{3})*(?:\.\d{2})?\s*(?:USD|dollars?)/gi;
        const text = document.body.innerText;
        const prices = text.match(priceRegex) || [];
        return [...new Set(prices)];
    }

    extractImages() {
        const images = Array.from(document.querySelectorAll('img')).map(img => ({
            src: img.src,
            alt: img.alt || null,
            title: img.title || null,
            width: img.width || null,
            height: img.height || null
        })).filter(img => img.src);
        
        return images.slice(0, 20); // Limit to first 20 images
    }

    extractText() {
        const paragraphs = Array.from(document.querySelectorAll('p, div, span')).map(el => {
            const text = el.textContent.trim();
            if (text.length > 50) { // Only include substantial text
                return text;
            }
            return null;
        }).filter(text => text);
        
        return paragraphs.slice(0, 20); // Limit to first 20 paragraphs
    }

    extractHeadings() {
        const headings = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6')).map(heading => ({
            level: heading.tagName.toLowerCase(),
            text: heading.textContent.trim()
        })).filter(heading => heading.text);
        
        return headings;
    }

    extractTables() {
        const tables = Array.from(document.querySelectorAll('table')).map(table => {
            const rows = Array.from(table.querySelectorAll('tr')).map(row => {
                return Array.from(row.querySelectorAll('td, th')).map(cell => 
                    cell.textContent.trim()
                );
            }).filter(row => row.length > 0);
            
            return { rows };
        }).filter(table => table.rows.length > 0);
        
        return tables.slice(0, 5); // Limit to first 5 tables
    }

    extractGeneral() {
        return {
            title: document.title,
            description: this.getMetaDescription(),
            headings: this.extractHeadings().slice(0, 5),
            links: this.extractLinks().slice(0, 10),
            text_snippets: this.extractText().slice(0, 5),
            page_info: {
                url: window.location.href,
                domain: window.location.hostname,
                path: window.location.pathname
            }
        };
    }

    getMetaDescription() {
        const metaDesc = document.querySelector('meta[name="description"]');
        return metaDesc ? metaDesc.getAttribute('content') : null;
    }
}

// Initialize the scraper when the content script loads
console.log('Web Scraper content script loaded');
new WebScraper();