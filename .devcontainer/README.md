# Dev Container with XFCE Desktop and noVNC

This dev container includes:
- Node.js 22 development environment
- Chromium and Firefox browsers
- XFCE desktop environment
- VNC server (TigerVNC)
- noVNC web client

## Accessing the Desktop

### Via Web Browser (noVNC) - Recommended
1. After the container starts, port 6080 will be forwarded
2. Open your browser and go to: `http://localhost:6080`
3. Click "Connect"
4. Enter password: `password`
5. You'll see the XFCE desktop

### Via VNC Client
If you prefer using a native VNC client:
1. Connect to `localhost:5901`
2. Password: `password`

## Running the Extension

Once you're connected to the desktop:
1. Open Terminal Emulator in XFCE
2. Navigate to your project: `cd /workspaces/taber/sample`
3. Run: `npx extension@latest dev tutorial.tabs-manager --browser=chrome`
4. Chromium will open with your extension loaded

## Ports

- **6080**: noVNC web interface (access desktop via browser)
- **5901**: VNC server
- **3000, 5173, 8080**: Development servers

## Troubleshooting

### Desktop not showing?
Check the VNC log:
```bash
ls ~/.config/tigervnc/*.log
cat ~/.config/tigervnc/*.log
```

### Restart VNC server:
```bash
vncserver -kill :1
~/start-vnc.sh
```

### Change VNC password:
```bash
vncpasswd
```

## Notes

- The desktop runs at 1920x1080 resolution
- XFCE is a lightweight desktop environment optimized for containers
- The VNC server starts automatically when the container starts


