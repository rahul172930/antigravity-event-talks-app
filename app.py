import os
import time
import json
import hashlib
import requests
import xml.etree.ElementTree as ET
from flask import Flask, jsonify, render_template, request
from bs4 import BeautifulSoup

app = Flask(__name__)

FEED_URL = "https://docs.cloud.google.com/feeds/bigquery-release-notes.xml"
CACHE_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "feed_cache.json")
CACHE_DURATION = 300  # 5 minutes in seconds

def get_cached_updates():
    """Reads cached updates from local JSON file if not expired."""
    if os.path.exists(CACHE_FILE):
        try:
            with open(CACHE_FILE, "r", encoding="utf-8") as f:
                cache_data = json.load(f)
            timestamp = cache_data.get("timestamp", 0)
            if time.time() - timestamp < CACHE_DURATION:
                return cache_data.get("updates"), cache_data.get("fetched_at")
        except Exception as e:
            app.logger.warning(f"Error reading cache: {e}")
    return None, None

def save_cache(updates):
    """Saves updates to the local JSON cache file."""
    fetched_at = time.strftime("%Y-%m-%d %H:%M:%S", time.localtime())
    cache_data = {
        "timestamp": time.time(),
        "fetched_at": fetched_at,
        "updates": updates
    }
    try:
        with open(CACHE_FILE, "w", encoding="utf-8") as f:
            json.dump(cache_data, f, indent=2, ensure_ascii=False)
    except Exception as e:
        app.logger.error(f"Error writing cache: {e}")
    return fetched_at

def fetch_and_parse_feed():
    """Fetches feed from URL and parses it into structured release items."""
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
    }
    
    response = requests.get(FEED_URL, headers=headers, timeout=15)
    response.raise_for_status()
    
    root = ET.fromstring(response.content)
    namespaces = {"atom": "http://www.w3.org/2005/Atom"}
    entries = root.findall(".//atom:entry", namespaces)
    
    all_updates = []
    
    for entry in entries:
        title_elem = entry.find("atom:title", namespaces)
        date_str = title_elem.text.strip() if title_elem is not None else "Unknown Date"
        
        updated_elem = entry.find("atom:updated", namespaces)
        updated_time = updated_elem.text.strip() if updated_elem is not None else ""
        
        link_elem = entry.find("atom:link[@rel='alternate']", namespaces)
        if link_elem is None:
            link_elem = entry.find("atom:link", namespaces)
        link_href = link_elem.get("href", "") if link_elem is not None else ""
        
        # Clean the link base (strip existing hash to append custom deep anchors cleanly)
        if "#" in link_href:
            base_link = link_href.split("#")[0]
        else:
            base_link = link_href
            
        content_elem = entry.find("atom:content", namespaces)
        if content_elem is None or content_elem.text is None:
            continue
            
        content_html = content_elem.text
        soup = BeautifulSoup(content_html, "html.parser")
        
        current_type = None
        current_content_parts = []
        
        # Iterate over all root elements in the HTML body content
        for element in soup.contents:
            if element.name == "h3":
                # Save the previous section
                if current_type is not None:
                    item_content_html = "".join(str(c) for c in current_content_parts).strip()
                    if item_content_html:
                        # Generate MD5 hash as a stable identifier
                        hasher = hashlib.md5()
                        hasher.update(f"{date_str}_{current_type}_{item_content_html}".encode("utf-8"))
                        update_id = hasher.hexdigest()
                        
                        anchor = date_str.replace(" ", "_").replace(",", "")
                        update_link = f"{base_link}#{anchor}" if base_link else ""
                        
                        all_updates.append({
                            "id": update_id,
                            "date": date_str,
                            "updated_time": updated_time,
                            "category": current_type,
                            "content_html": item_content_html,
                            "link": update_link
                        })
                current_type = element.get_text().strip()
                current_content_parts = []
            else:
                if current_type is not None:
                    current_content_parts.append(element)
                else:
                    # Content before the first <h3> header (if any)
                    # We can assign a default category like "Announcement" if there's text
                    text_content = str(element).strip()
                    if text_content and not text_content.isspace() and element.name:
                        current_type = "Announcement"
                        current_content_parts.append(element)
                        
        # Save the final parsed section
        if current_type is not None:
            item_content_html = "".join(str(c) for c in current_content_parts).strip()
            if item_content_html:
                hasher = hashlib.md5()
                hasher.update(f"{date_str}_{current_type}_{item_content_html}".encode("utf-8"))
                update_id = hasher.hexdigest()
                
                anchor = date_str.replace(" ", "_").replace(",", "")
                update_link = f"{base_link}#{anchor}" if base_link else ""
                
                all_updates.append({
                    "id": update_id,
                    "date": date_str,
                    "updated_time": updated_time,
                    "category": current_type,
                    "content_html": item_content_html,
                    "link": update_link
                })
                
    return all_updates

@app.route("/")
def home():
    """Serves the main application page."""
    return render_template("index.html")

@app.route("/api/updates")
def get_updates():
    """API endpoint returning lists of release updates."""
    force_refresh = request.args.get("refresh", "").lower() == "true"
    
    if not force_refresh:
        cached_data, fetched_at = get_cached_updates()
        if cached_data:
            return jsonify({
                "success": True,
                "cached": True,
                "fetched_at": fetched_at,
                "updates": cached_data
            })
            
    try:
        updates = fetch_and_parse_feed()
        fetched_at = save_cache(updates)
        return jsonify({
            "success": True,
            "cached": False,
            "fetched_at": fetched_at,
            "updates": updates
        })
    except Exception as e:
        # Fallback to expired cache if feed request fails
        app.logger.error(f"Error fetching feed: {e}")
        if os.path.exists(CACHE_FILE):
            try:
                with open(CACHE_FILE, "r", encoding="utf-8") as f:
                    cache_data = json.load(f)
                return jsonify({
                    "success": True,
                    "cached": True,
                    "fetched_at": cache_data.get("fetched_at"),
                    "updates": cache_data.get("updates"),
                    "warning": "Failed to fetch fresh data. Showing cached copy."
                })
            except Exception:
                pass
        return jsonify({
            "success": False,
            "error": f"Failed to fetch and parse release notes: {str(e)}"
        }), 500

if __name__ == "__main__":
    app.run(debug=True, host="127.0.0.1", port=5000)
