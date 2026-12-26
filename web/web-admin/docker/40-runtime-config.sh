#!/bin/sh
# Writes config.js from environment variables so one image works in every environment.
set -e
cat > /usr/share/nginx/html/config.js <<JS
window.__CONFIG__ = { apiUrl: '${API_URL}' };
JS
echo "runtime config written (API_URL=${API_URL})"
