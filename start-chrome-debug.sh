#!/bin/bash

# Script to start Chrome with remote debugging for Aether Browser

echo "🚀 Starting Chrome with remote debugging on port 9222..."
echo ""

# Kill any existing Chrome debug instances
pkill -f "chrome.*9222" 2>/dev/null

# Start Chrome with debugging
/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome \
  --remote-debugging-port=9222 \
  --user-data-dir=/tmp/chrome-debug \
  --no-first-run \
  --no-default-browser-check \
  "https://www.google.com" &

echo "✅ Chrome started with CDP on port 9222"
echo "📍 User data: /tmp/chrome-debug"
echo ""
echo "Now run: npm run dev"
