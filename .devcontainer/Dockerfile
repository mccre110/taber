# Use Node.js base image
FROM mcr.microsoft.com/devcontainers/javascript-node:1-20-bullseye

# Switch to root to install system packages
USER root

# Install Chrome/Chromium for testing extensions
RUN apt-get update && export DEBIAN_FRONTEND=noninteractive \
    && apt-get -y install --no-install-recommends \
    chromium \
    chromium-driver \
    && apt-get autoremove -y && apt-get clean -y && rm -rf /var/lib/apt/lists/*

# Install XFCE, VNC server, and noVNC
RUN apt-get update && export DEBIAN_FRONTEND=noninteractive \
    && apt-get -y install --no-install-recommends \
    xfce4 \
    xfce4-goodies \
    tigervnc-standalone-server \
    tigervnc-common \
    dbus-x11 \
    x11-utils \
    x11-xserver-utils \
    supervisor \
    wget \
    python3 \
    python3-numpy \
    && apt-get autoremove -y && apt-get clean -y && rm -rf /var/lib/apt/lists/*

# Install noVNC
RUN mkdir -p /opt/noVNC/utils/websockify \
    && wget -qO- https://github.com/novnc/noVNC/archive/refs/tags/v1.4.0.tar.gz | tar xz --strip 1 -C /opt/noVNC \
    && wget -qO- https://github.com/novnc/websockify/archive/refs/tags/v0.11.0.tar.gz | tar xz --strip 1 -C /opt/noVNC/utils/websockify \
    && ln -s /opt/noVNC/vnc.html /opt/noVNC/index.html

# Set up VNC password for node user
RUN mkdir -p /home/node/.vnc \
    && echo "password" | vncpasswd -f > /home/node/.vnc/passwd \
    && chmod 600 /home/node/.vnc/passwd \
    && chown -R node:node /home/node/.vnc

# Create VNC startup script (must not exit early - don't background startxfce4)
RUN echo '#!/bin/bash\n[ -f $HOME/.Xresources ] && xrdb $HOME/.Xresources\nexec startxfce4' > /home/node/.vnc/xstartup \
    && chmod +x /home/node/.vnc/xstartup \
    && chown node:node /home/node/.vnc/xstartup

# Create startup script for VNC and noVNC
RUN echo '#!/bin/bash\n\
export DISPLAY=:1\n\
# Clean up any existing VNC locks\n\
rm -f /tmp/.X1-lock /tmp/.X11-unix/X1 2>/dev/null || true\n\
# Start VNC server in background\n\
vncserver :1 -geometry 1920x1080 -depth 24 -localhost no\n\
# Wait for VNC to be ready\n\
sleep 3\n\
# Start noVNC in background (novnc_proxy is a bash script, not python)\n\
nohup /opt/noVNC/utils/novnc_proxy --vnc localhost:5901 --listen 6080 > /tmp/novnc.log 2>&1 &\n\
echo "VNC started on :1 (port 5901)"\n\
echo "noVNC started on port 6080"\n\
' > /home/node/start-vnc.sh \
    && chmod +x /home/node/start-vnc.sh \
    && chown node:node /home/node/start-vnc.sh

# Set environment variables for Chrome
ENV CHROME_BIN=/usr/bin/chromium
ENV CHROMIUM_FLAGS="--no-sandbox --disable-dev-shm-usage"
ENV DISPLAY=:1

# Install global npm packages useful for extension development
RUN npm install -g \
    web-ext \
    typescript \
    @types/node

# Create symlink for google-chrome
RUN ln -s /usr/bin/chromium /usr/bin/google-chrome

# Set working directory (will be overridden by workspace mount)
WORKDIR /workspaces/taber

# Switch back to node user (the base image creates this user)
USER node

# Keep container running
CMD ["sleep", "infinity"]



