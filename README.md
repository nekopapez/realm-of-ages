# Realm of Ages

A 3D sandbox and conquest game you play in the browser, with online multiplayer.

- `public/index.html`: the game
- `public/shim.js`: connects the game to this server's multiplayer rooms and the VIP password check
- `server.js`: serves the game and runs the online rooms over WebSockets

## Run it

```
npm install
npm start
```

Then open http://localhost:3000

## Settings

- `PORT`: the port to listen on (Render sets this for you)
- `VIP_PASSWORD`: the owner's secret VIP password. To unlock VIP on a device, open the site once as `https://YOUR-SITE/#vip=YOUR_PASSWORD`.
