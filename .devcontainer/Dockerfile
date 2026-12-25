# Use Node.js base image
FROM mcr.microsoft.com/devcontainers/javascript-node:24-trixie

# Switch to root to install system packages
USER root

# Install Chrome/Chromium, Firefox, XFCE, and VNC for headed extension testing
RUN apt-get update && export DEBIAN_FRONTEND=noninteractive \
    && apt-get -y install --no-install-recommends \
    chromium \
    chromium-driver \
    firefox-esr \
    fonts-liberation \
    fonts-noto-color-emoji \
    xfce4 \
    xfce4-goodies \
    tigervnc-standalone-server \
    tigervnc-common \
    tigervnc-tools \
    dbus-x11 \
    x11-utils \
    x11-xserver-utils \
    supervisor \
    wget \
    ca-certificates \
    python3 \
    python3-numpy \
    && apt-get autoremove -y && apt-get clean -y && rm -rf /var/lib/apt/lists/*

# Install noVNC
RUN mkdir -p /opt/noVNC/utils/websockify \
    && wget -qO- https://github.com/novnc/noVNC/archive/refs/tags/v1.4.0.tar.gz | tar xz --strip 1 -C /opt/noVNC \
    && wget -qO- https://github.com/novnc/websockify/archive/refs/tags/v0.11.0.tar.gz | tar xz --strip 1 -C /opt/noVNC/utils/websockify \
    && ln -s /opt/noVNC/vnc.html /opt/noVNC/index.html

# TigerVNC on Trixie uses ~/.config/tigervnc and cannot migrate a precreated ~/.vnc
RUN mkdir -p /home/node/.config/tigervnc \
    && echo "password" | vncpasswd -f > /home/node/.config/tigervnc/passwd \
    && chmod 600 /home/node/.config/tigervnc/passwd \
    && printf '%s\n' \
        '#!/bin/bash' \
        '[ -f $HOME/.Xresources ] && xrdb $HOME/.Xresources' \
        'exec startxfce4' \
        > /home/node/.config/tigervnc/xstartup \
    && chmod +x /home/node/.config/tigervnc/xstartup \
    && ln -sfn /home/node/.config/tigervnc /home/node/.vnc \
    && chown -R node:node /home/node/.config /home/node/.vnc

# Create startup script for VNC and noVNC
RUN printf '%s\n' \
    '#!/bin/bash' \
    'set -euo pipefail' \
    'export DISPLAY=:1' \
    'export USER="${USER:-node}"' \
    'export HOME="${HOME:-/home/node}"' \
    '# Clean up stale VNC locks from a previous container start' \
    'if ! pgrep -f "Xtigervnc :1|Xvnc :1" >/dev/null 2>&1; then' \
    '  rm -f /tmp/.X1-lock /tmp/.X11-unix/X1 2>/dev/null || true' \
    '  vncserver :1 -geometry 1920x1080 -depth 24 -localhost no' \
    'fi' \
    'sleep 2' \
    'xdpyinfo -display :1 >/dev/null' \
    'if ! pgrep -f "novnc_proxy" >/dev/null 2>&1; then' \
    '  nohup /opt/noVNC/utils/novnc_proxy --vnc localhost:5901 --listen 6080 > /tmp/novnc.log 2>&1 &' \
    'fi' \
    'sleep 1' \
    'echo "VNC started on :1 (port 5901)"' \
    'echo "noVNC started on port 6080"' \
    'echo "Check noVNC at http://localhost:6080"' \
    > /home/node/start-vnc.sh \
    && chmod +x /home/node/start-vnc.sh \
    && chown node:node /home/node/start-vnc.sh

# Set environment variables for Chrome and Firefox
ENV CHROME_BIN=/usr/bin/chromium
ENV CHROMIUM_FLAGS="--no-sandbox --disable-dev-shm-usage"
ENV FIREFOX_BIN=/usr/bin/firefox-esr
ENV DISPLAY=:1

# Install global npm packages useful for extension development
RUN npm install -g \
    web-ext \
    typescript \
    @types/node

# Create symlink for compatibility. firefox-esr already provides /usr/bin/firefox.
RUN ln -sf /usr/bin/chromium /usr/bin/google-chrome

# Set working directory (will be overridden by workspace mount)
WORKDIR /workspaces/taber

# Switch back to node user (the base image creates this user)
USER node

# Keep container running
CMD ["sleep", "infinity"]
