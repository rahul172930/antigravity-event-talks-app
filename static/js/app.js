// ==========================================================================
// APPLICATION STATE
// ==========================================================================
let allUpdates = [];
let filteredUpdates = [];
let activeCategory = 'all';
let searchQuery = '';
let activeUpdateForTweet = null;
let activePreset = 'standard';
let lastFetchedTimestamp = null;

// ==========================================================================
// INITIALIZATION & EVENT BINDING
// ==========================================================================
document.addEventListener('DOMContentLoaded', () => {
    initApp();
});

function initApp() {
    // Load saved theme preference
    const savedTheme = localStorage.getItem('theme') || 'dark';
    const body = document.body;
    const initialIcon = document.getElementById('themeIcon');
    if (savedTheme === 'light') {
        body.classList.add('light-theme');
        body.classList.remove('dark-theme');
        if (initialIcon) initialIcon.className = 'bx bx-moon';
    } else {
        body.classList.add('dark-theme');
        body.classList.remove('light-theme');
        if (initialIcon) initialIcon.className = 'bx bx-sun';
    }

    // Fetch elements
    const refreshBtn = document.getElementById('refreshBtn');
    const exportCsvBtn = document.getElementById('exportCsvBtn');
    const themeToggleBtn = document.getElementById('themeToggleBtn');
    const retryBtn = document.getElementById('retryBtn');
    const searchInput = document.getElementById('searchInput');
    const clearSearchBtn = document.getElementById('clearSearchBtn');
    const filterPills = document.getElementById('filterPills');
    const resetFiltersBtn = document.getElementById('resetFiltersBtn');
    
    // Tweet modal elements
    const closeTweetModalBtn = document.getElementById('closeTweetModalBtn');
    const cancelTweetBtn = document.getElementById('cancelTweetBtn');
    const submitTweetBtn = document.getElementById('submitTweetBtn');
    const tweetTextArea = document.getElementById('tweetTextArea');
    const presetBtns = document.querySelectorAll('.preset-btn');
    
    // Bind main action events
    refreshBtn.addEventListener('click', () => fetchUpdates(true));
    if (exportCsvBtn) {
        exportCsvBtn.addEventListener('click', exportToCSV);
    }
    if (themeToggleBtn) {
        themeToggleBtn.addEventListener('click', toggleTheme);
    }
    retryBtn.addEventListener('click', () => fetchUpdates(true));
    resetFiltersBtn.addEventListener('click', resetFilters);
    
    // Search event
    searchInput.addEventListener('input', (e) => {
        searchQuery = e.target.value.toLowerCase().stripHtmlTags().trim();
        clearSearchBtn.style.display = searchQuery.length > 0 ? 'flex' : 'none';
        applyFilters();
    });
    
    clearSearchBtn.addEventListener('click', () => {
        searchInput.value = '';
        searchQuery = '';
        clearSearchBtn.style.display = 'none';
        applyFilters();
        searchInput.focus();
    });
    
    // Filter pills event delegation
    filterPills.addEventListener('click', (e) => {
        const pill = e.target.closest('.filter-pill');
        if (!pill) return;
        
        // Remove active class from all pills
        document.querySelectorAll('.filter-pill').forEach(btn => btn.classList.remove('active'));
        
        // Add active class to clicked pill
        pill.classList.add('active');
        activeCategory = pill.getAttribute('data-category');
        applyFilters();
    });
    
    // Tweet modal events
    closeTweetModalBtn.addEventListener('click', closeTweetComposer);
    cancelTweetBtn.addEventListener('click', closeTweetComposer);
    submitTweetBtn.addEventListener('click', submitTweet);
    tweetTextArea.addEventListener('input', updateCharCount);
    
    // Tweet preset events
    presetBtns.forEach(btn => {
        btn.addEventListener('click', (e) => {
            presetBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            activePreset = btn.getAttribute('data-preset');
            generateTweetText();
        });
    });
    
    // Initial fetch
    fetchUpdates(false);
    
    // Auto-update relative time label every 15 seconds
    setInterval(updateRelativeTimeLabel, 15000);
}

// Helper to strip HTML tags from input
String.prototype.stripHtmlTags = function() {
    return this.replace(/<[^>]*>?/gm, '');
};

// ==========================================================================
// DATA FETCHING & PROCESSORS
// ==========================================================================
async function fetchUpdates(forceRefresh = false) {
    const loader = document.getElementById('feedLoader');
    const timeline = document.getElementById('timelineContainer');
    const errorCont = document.getElementById('errorContainer');
    const emptyCont = document.getElementById('emptyContainer');
    const refreshIcon = document.getElementById('refreshIcon');
    
    // Reset view states
    loader.style.display = 'flex';
    timeline.style.display = 'none';
    errorCont.style.display = 'none';
    emptyCont.style.display = 'none';
    refreshIcon.classList.add('bx-spin');
    
    try {
        const url = `/api/updates${forceRefresh ? '?refresh=true' : ''}`;
        const response = await fetch(url);
        
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        
        const data = await response.json();
        
        if (data.success) {
            allUpdates = data.updates;
            
            // Set metadata timestamps
            lastFetchedTimestamp = new Date();
            updateRelativeTimeLabel();
            document.getElementById('cacheAlert').style.display = data.cached ? 'flex' : 'none';
            
            // Update dashboard state counts
            updateStats(allUpdates);
            updateFilterCounts(allUpdates);
            
            // Apply current filters
            applyFilters();
            
            if (forceRefresh) {
                showToast(data.cached ? 'Updated from cache' : 'Successfully fetched fresh updates!', 'success');
            }
        } else {
            throw new Error(data.error || 'Failed to fetch release notes.');
        }
    } catch (err) {
        console.error('Error fetching release notes:', err);
        document.getElementById('errorMessage').innerText = err.message || 'Could not load BigQuery release notes feed.';
        errorCont.style.display = 'flex';
        loader.style.display = 'none';
        showToast('Failed to fetch updates.', 'error');
    } finally {
        refreshIcon.classList.remove('bx-spin');
    }
}

function updateStats(updates) {
    const total = updates.length;
    const features = updates.filter(u => u.category === 'Feature').length;
    const issues = updates.filter(u => u.category === 'Issue').length;
    const changes = updates.filter(u => u.category === 'Change').length;
    
    document.getElementById('statTotal').innerText = total;
    document.getElementById('statFeatures').innerText = features;
    document.getElementById('statIssues').innerText = issues;
    document.getElementById('statChanges').innerText = changes;
}

function updateFilterCounts(updates) {
    document.getElementById('countAll').innerText = updates.length;
    
    const categories = ['Feature', 'Issue', 'Change', 'Deprecation', 'Announcement'];
    categories.forEach(cat => {
        const count = updates.filter(u => u.category === cat).length;
        const countElem = document.getElementById(`count${cat}`);
        if (countElem) {
            countElem.innerText = count;
        }
    });
}

function applyFilters() {
    filteredUpdates = allUpdates.filter(update => {
        // Category Filter
        const matchesCategory = activeCategory === 'all' || update.category === activeCategory;
        
        // Search Filter
        const plainText = extractTextFromHtml(update.content_html).toLowerCase();
        const matchesSearch = !searchQuery || 
                             update.date.toLowerCase().includes(searchQuery) ||
                             update.category.toLowerCase().includes(searchQuery) ||
                             plainText.includes(searchQuery);
                             
        return matchesCategory && matchesSearch;
    });
    
    renderTimeline();
}

function resetFilters() {
    document.getElementById('searchInput').value = '';
    searchQuery = '';
    document.getElementById('clearSearchBtn').style.display = 'none';
    
    // Set 'all' pill active
    document.querySelectorAll('.filter-pill').forEach(btn => btn.classList.remove('active'));
    const allPill = document.querySelector('.filter-pill[data-category="all"]');
    if (allPill) allPill.classList.add('active');
    activeCategory = 'all';
    
    applyFilters();
}

// ==========================================================================
// RENDERERS
// ==========================================================================
function renderTimeline() {
    const container = document.getElementById('timelineContainer');
    const loader = document.getElementById('feedLoader');
    const emptyCont = document.getElementById('emptyContainer');
    
    loader.style.display = 'none';
    
    if (filteredUpdates.length === 0) {
        container.style.display = 'none';
        emptyCont.style.display = 'flex';
        return;
    }
    
    emptyCont.style.display = 'none';
    container.style.display = 'block';
    
    // Group updates by date
    const groups = {};
    filteredUpdates.forEach(update => {
        if (!groups[update.date]) {
            groups[update.date] = [];
        }
        groups[update.date].push(update);
    });
    
    // Sort dates descending
    const sortedDates = Object.keys(groups).sort((a, b) => {
        return new Date(b) - new Date(a);
    });
    
    let html = '';
    
    sortedDates.forEach((dateStr, idx) => {
        html += `
            <div class="timeline-group">
                <div class="timeline-date-header">
                    <div class="timeline-dot"></div>
                    <span class="timeline-date-title">${dateStr}</span>
                </div>
                <div class="timeline-cards">
        `;
        
        groups[dateStr].forEach(update => {
            const badgeClass = getBadgeClass(update.category);
            const cardClass = getCardClass(update.category);
            
            html += `
                <div class="update-card ${cardClass}" id="card-${update.id}">
                    <div class="card-header">
                        <span class="card-badge ${badgeClass}">
                            ${getCategoryIcon(update.category)} ${update.category}
                        </span>
                        
                        <div class="card-meta">
                            ${update.link ? `
                                <a href="${update.link}" target="_blank" class="card-meta-link" title="Open official release notes page">
                                    <i class='bx bx-link-external'></i>
                                    <span>Google Docs</span>
                                </a>
                            ` : ''}
                            <button class="card-meta-link btn-copy" onclick="copyUpdateLink('${update.link}', '${update.id}')" title="Copy link to clipboard">
                                <i class='bx bx-copy'></i>
                                <span>Copy Link</span>
                            </button>
                        </div>
                    </div>
                    
                    <div class="card-content">
                        ${update.content_html}
                    </div>
                    
                    <div class="card-footer">
                        <button class="btn btn-secondary btn-copy-content" onclick="copyUpdateContent('${update.id}')" title="Copy release note content to clipboard">
                            <i class='bx bx-copy-alt'></i>
                            <span>Copy Content</span>
                        </button>
                        <button class="btn btn-secondary btn-share" onclick="openTweetComposer('${update.id}')">
                            <i class='bx bxl-twitter'></i>
                            <span>Tweet Update</span>
                        </button>
                    </div>
                </div>
            `;
        });
        
        html += `
                </div>
            </div>
        `;
    });
    
    container.innerHTML = html;
}

// ==========================================================================
// TWEET PRESENTS & SHARING COMPONENT
// ==========================================================================
function openTweetComposer(updateId) {
    activeUpdateForTweet = allUpdates.find(u => u.id === updateId);
    if (!activeUpdateForTweet) return;
    
    // Reset preseter
    activePreset = 'standard';
    document.querySelectorAll('.preset-btn').forEach(btn => {
        btn.classList.remove('active');
        if (btn.getAttribute('data-preset') === 'standard') {
            btn.classList.add('active');
        }
    });
    
    // Generate text
    generateTweetText();
    
    // Open modal
    const modal = document.getElementById('tweetModal');
    modal.style.display = 'flex';
    document.getElementById('tweetTextArea').focus();
}

function closeTweetComposer() {
    const modal = document.getElementById('tweetModal');
    modal.style.display = 'none';
    activeUpdateForTweet = null;
}

function generateTweetText() {
    if (!activeUpdateForTweet) return;
    
    const date = activeUpdateForTweet.date;
    const category = activeUpdateForTweet.category;
    const rawContent = activeUpdateForTweet.content_html;
    const link = activeUpdateForTweet.link || '';
    
    // Extract readable text from HTML description
    const plainText = extractTextFromHtml(rawContent);
    
    let tweetText = '';
    
    // Build different formats based on presets
    // X has a strict 280 character limit. We need to reserve chars for links/hashtags.
    // X counts any URL (like link) as 23 characters regardless of length.
    const urlLength = link ? 23 : 0;
    
    // We calculate available length for the summary text:
    // 280 limit - preset overheads - urlLength
    let reservedLength = 0;
    let summary = '';
    
    switch (activePreset) {
        case 'excited':
            reservedLength = `🚀 BigQuery Update (${date})!\n\n✨ \n\n🔗  #GoogleCloud #BigQuery`.length + urlLength;
            summary = truncateText(plainText, 280 - reservedLength);
            tweetText = `🚀 BigQuery Update (${date})!\n\n✨ ${summary}\n\n🔗 ${link} #GoogleCloud #BigQuery`;
            break;
            
        case 'short':
            reservedLength = `BQ Update (${date}): ""  #BigQuery`.length + urlLength;
            summary = truncateText(plainText, 280 - reservedLength);
            tweetText = `BQ Update (${date}): "${summary}" ${link} #BigQuery`;
            break;
            
        case 'technical':
            reservedLength = `🛠️ BigQuery Release notes [${category}] - ${date}:\n\n\n\nDocs:  #GCP #DataEngine`.length + urlLength;
            summary = truncateText(plainText, 280 - reservedLength);
            tweetText = `🛠️ BigQuery Release notes [${category}] - ${date}:\n\n${summary}\n\nDocs: ${link} #GCP #DataEngine`;
            break;
            
        case 'standard':
        default:
            reservedLength = `Google BigQuery update (${date}):\n\n\n\nRead more:  #BigQuery #GCP`.length + urlLength;
            summary = truncateText(plainText, 280 - reservedLength);
            tweetText = `Google BigQuery update (${date}):\n\n${summary}\n\nRead more: ${link} #BigQuery #GCP`;
            break;
    }
    
    const textarea = document.getElementById('tweetTextArea');
    textarea.value = tweetText;
    updateCharCount();
}

function updateCharCount() {
    const textarea = document.getElementById('tweetTextArea');
    const counter = document.getElementById('charCounter');
    const fill = document.getElementById('charProgress');
    
    const text = textarea.value;
    
    // X links are always counted as 23 characters.
    // Let's perform X's character count simulation.
    let length = text.length;
    
    // If there is an http link in the text, adjust character counting
    const urlRegex = /https?:\/\/[^\s]+/g;
    const urls = text.match(urlRegex) || [];
    
    urls.forEach(url => {
        // Strip original url length and add 23
        length = length - url.length + 23;
    });
    
    counter.innerText = `${length} / 280`;
    
    // Progress calculation
    const pct = Math.min((length / 280) * 100, 100);
    fill.style.width = `${pct}%`;
    
    // Style adjustments
    if (length > 280) {
        counter.className = 'danger';
        fill.className = 'progress-bar-fill danger';
    } else if (length > 250) {
        counter.className = 'warning';
        fill.className = 'progress-bar-fill warning';
    } else {
        counter.className = '';
        fill.className = 'progress-bar-fill';
    }
}

function submitTweet() {
    const text = document.getElementById('tweetTextArea').value;
    if (!text.trim()) {
        showToast('Cannot post empty tweet!', 'warning');
        return;
    }
    
    // Open Web Intent
    const url = `https://x.com/intent/tweet?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank');
    
    closeTweetComposer();
    showToast('Redirected to X / Twitter!', 'success');
}

// ==========================================================================
// UTILITIES (CLIPBOARD, FORMATTERS, STYLERS)
// ==========================================================================
function copyUpdateLink(link, updateId) {
    if (!link) {
        showToast('No URL available to copy.', 'warning');
        return;
    }
    
    navigator.clipboard.writeText(link).then(() => {
        showToast('Link copied to clipboard!', 'success');
        
        // Visual feedback on card button
        const card = document.getElementById(`card-${updateId}`);
        if (card) {
            const btn = card.querySelector('.btn-copy');
            const originalHtml = btn.innerHTML;
            btn.innerHTML = `<i class='bx bx-check-circle text-green'></i> <span class="text-green">Copied!</span>`;
            setTimeout(() => {
                btn.innerHTML = originalHtml;
            }, 2000);
        }
    }).catch(err => {
        console.error('Failed to copy text: ', err);
        showToast('Could not copy link.', 'error');
    });
}

function extractTextFromHtml(html) {
    const tempDiv = document.createElement('div');
    tempDiv.innerHTML = html;
    
    // Format list items and paragraphs to have sensible spacing
    const paragraphs = tempDiv.querySelectorAll('p');
    paragraphs.forEach(p => {
        p.innerHTML = p.innerHTML + '\n\n';
    });
    
    const lists = tempDiv.querySelectorAll('ul, ol');
    lists.forEach(list => {
        const items = list.querySelectorAll('li');
        items.forEach(li => {
            li.innerHTML = '• ' + li.innerHTML + '\n';
        });
        list.innerHTML = list.innerHTML + '\n';
    });
    
    let text = tempDiv.textContent || tempDiv.innerText || '';
    
    // Clean spacing
    text = text.replace(/\n\s*\n\s*\n/g, '\n\n');
    return text.trim();
}

function truncateText(text, limit) {
    if (text.length <= limit) return text;
    
    // Subtract 3 for ellipses
    const truncated = text.substring(0, limit - 3);
    
    // Slice back to last whitespace so we don't break a word
    const lastSpace = truncated.lastIndexOf(' ');
    if (lastSpace > limit / 2) {
        return truncated.substring(0, lastSpace) + '...';
    }
    return truncated + '...';
}

function getBadgeClass(category) {
    switch (category) {
        case 'Feature': return 'badge-feature';
        case 'Issue': return 'badge-issue';
        case 'Change': return 'badge-change';
        case 'Deprecation': return 'badge-deprecation';
        case 'Announcement': return 'badge-announcement';
        default: return 'badge-announcement';
    }
}

function getCardClass(category) {
    switch (category) {
        case 'Feature': return 'card-feature';
        case 'Issue': return 'card-issue';
        case 'Change': return 'card-change';
        case 'Deprecation': return 'card-deprecation';
        case 'Announcement': return 'card-announcement';
        default: return 'card-announcement';
    }
}

function getCategoryIcon(category) {
    switch (category) {
        case 'Feature': return `<i class='bx bx-rocket'></i>`;
        case 'Issue': return `<i class='bx bx-bug'></i>`;
        case 'Change': return `<i class='bx bx-git-compare'></i>`;
        case 'Deprecation': return `<i class='bx bx-trash'></i>`;
        case 'Announcement': return `<i class='bx bx-bell'></i>`;
        default: return `<i class='bx bx-info-circle'></i>`;
    }
}

function formatTimeLabel(dateTimeStr) {
    if (!dateTimeStr) return 'Never';
    // dateTimeStr is in YYYY-MM-DD HH:MM:SS format
    try {
        const parts = dateTimeStr.split(' ');
        const dateParts = parts[0].split('-');
        const timeParts = parts[1].split(':');
        
        const dateObj = new Date(dateParts[0], dateParts[1] - 1, dateParts[2], timeParts[0], timeParts[1], timeParts[2]);
        
        // Format to hh:mm:ss AM/PM
        return dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' today';
    } catch (e) {
        return dateTimeStr;
    }
}

function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    
    let icon = 'bx-info-circle';
    if (type === 'success') icon = 'bx-check-circle';
    if (type === 'warning') icon = 'bx-error-circle';
    if (type === 'error') icon = 'bx-x-circle';
    
    toast.innerHTML = `
        <i class='bx ${icon}'></i>
        <div class="toast-message">${message}</div>
    `;
    
    container.appendChild(toast);
    
    // Automatically remove after 4 seconds
    setTimeout(() => {
        toast.style.animation = 'fadeOutUp 0.3s ease-out forwards';
        setTimeout(() => {
            toast.remove();
        }, 300);
    }, 4000);
}

function copyUpdateContent(updateId) {
    const update = allUpdates.find(u => u.id === updateId);
    if (!update) return;
    
    const date = update.date;
    const category = update.category;
    const plainText = extractTextFromHtml(update.content_html);
    
    const copyText = `BigQuery Update [${date}] - ${category}:\n\n${plainText}`;
    
    navigator.clipboard.writeText(copyText).then(() => {
        showToast('Content copied to clipboard!', 'success');
        
        // Visual feedback
        const card = document.getElementById(`card-${updateId}`);
        if (card) {
            const btn = card.querySelector('.btn-copy-content');
            if (btn) {
                const originalHtml = btn.innerHTML;
                btn.innerHTML = `<i class='bx bx-check-circle text-green'></i> <span class="text-green">Copied!</span>`;
                setTimeout(() => {
                    btn.innerHTML = originalHtml;
                }, 2000);
            }
        }
    }).catch(err => {
        console.error('Failed to copy content: ', err);
        showToast('Could not copy content.', 'error');
    });
}

function exportToCSV() {
    if (filteredUpdates.length === 0) {
        showToast('No updates to export.', 'warning');
        return;
    }
    
    const headers = ['Date', 'Category', 'Description', 'Link'];
    const rows = filteredUpdates.map(update => {
        const date = update.date;
        const category = update.category;
        const description = extractTextFromHtml(update.content_html);
        const link = update.link || '';
        
        // Escape double quotes and wrap in quotes
        const formatCell = (text) => {
            let formatted = text.replace(/"/g, '""');
            return `"${formatted}"`;
        };
        
        return [
            formatCell(date),
            formatCell(category),
            formatCell(description),
            formatCell(link)
        ].join(',');
    });
    
    // Add UTF-8 BOM for Excel compatibility
    const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `bigquery_release_notes_export.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    
    showToast(`Exported ${filteredUpdates.length} updates to CSV!`, 'success');
}

function toggleTheme() {
    const body = document.body;
    const icon = document.getElementById('themeIcon');
    
    if (body.classList.contains('light-theme')) {
        body.classList.remove('light-theme');
        body.classList.add('dark-theme');
        if (icon) icon.className = 'bx bx-sun';
        localStorage.setItem('theme', 'dark');
        showToast('Switched to Dark Mode!', 'info');
    } else {
        body.classList.remove('dark-theme');
        body.classList.add('light-theme');
        if (icon) icon.className = 'bx bx-moon';
        localStorage.setItem('theme', 'light');
        showToast('Switched to Light Mode!', 'info');
    }
}

function updateRelativeTimeLabel() {
    const labelElem = document.getElementById('feedFetchedTime');
    if (!labelElem || !lastFetchedTimestamp) return;
    
    const now = new Date();
    const diffMs = now - lastFetchedTimestamp;
    const diffSeconds = Math.floor(diffMs / 1000);
    const diffMinutes = Math.floor(diffSeconds / 60);
    const diffHours = Math.floor(diffMinutes / 60);
    
    let text = '';
    if (diffSeconds < 10) {
        text = 'Just now';
    } else if (diffSeconds < 60) {
        text = `${diffSeconds} seconds ago`;
    } else if (diffMinutes === 1) {
        text = '1 minute ago';
    } else if (diffMinutes < 60) {
        text = `${diffMinutes} minutes ago`;
    } else if (diffHours === 1) {
        text = '1 hour ago';
    } else {
        text = `${diffHours} hours ago`;
    }
    
    labelElem.innerText = text;
}
