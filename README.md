# VelvetSync — Native 1080p/4K Watch Party

Watch HBO Max, Netflix, YouTube, or any HTML5 video together at full native 1080p/4K quality with built-in WebRTC voice chat.

## Project Structure

- `server/` — Node.js + TypeScript WebSocket sync & WebRTC signaling server
- `web/` — Dark cinema React + Vite + Tailwind web app (voice lounge + room invites)
- `extension/` — Chrome/Edge Manifest V3 extension (syncs HBO Max, Netflix, YouTube, and any HTML5 `<video>`)

## Local Development

1. **Start the sync server:**
   ```bash
   cd server
   npm install
   npm run dev
   ```
2. **Start the web app:**
   ```bash
   cd web
   npm install
   npm run dev
   ```
3. **Load the Chrome/Edge extension:**
   - Open `chrome://extensions` (or `edge://extensions`)
   - Enable **Developer mode**
   - Click **Load unpacked** and select the `extension/` folder.

## Cloud Deployment

1. **Deploy `server/`** to Render (using `render.yaml`), Railway, or Fly.io (using `server/Dockerfile`). Note the public `wss://your-server-url` address.
2. **Deploy `web/`** to Vercel with Root Directory set to `web` and environment variable:
   ```
   VITE_WS_URL=wss://your-server-url
   ```
3. **Update the extension** popup's **Sync Server URL** field to `wss://your-server-url`.
