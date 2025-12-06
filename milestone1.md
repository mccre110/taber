# 🚀 MVP: Task-Aware Chrome Tab Manager (v0.1)

## 🎯 Goal

Automatically group Chrome tabs into "tasks" based on user behavior, recent browsing activity, and semantic similarity — without requiring complex UI or permissions beyond what's necessary.

## 1. Core Features (MVP)

### 1.1 Automatic Task Detection

Use lightweight heuristics + clustering to infer tasks:

**Inputs available without extra permissions:**

- Tab title
- Tab URL
- Timestamp of creation
- Tab switching patterns (`chrome.tabs.onActivated`)
- Tab focus history

**Basic clustering rules (v0.1):**

- Temporal proximity: Tabs opened within 3 minutes → same cluster
- Switch correlation: If user switches between tabs A ↔ B multiple times → link them
- Domain affinity: Same domain or subpath gets a higher similarity score
- Title keyword overlap: Extract top 3–5 keywords and compute overlap score

**Algorithm:**

A simple weighted graph clustering:

- Each tab is a node
- Edges = similarity score
- Cluster using connected components with threshold cutoff
- No ML needed for v0.1.

### 1.2 Automatic Chrome Tab Groups

Each "task" becomes a Chrome Tab Group:

- Group name auto-generated from keyword extraction (e.g., "GitHub Actions," "Travel," "AWS Debugging")
- Group color assigned randomly per new task

When user opens new tabs, the extension attempts to:

- Insert into an existing group
- OR start a new group

### 1.3 Passive Background Operation

A lightweight background script:

- Monitors new tabs
- Monitors tab activation events
- Recalculates clusters every 30–60 seconds
- Applies group changes non-disruptively
- No popups or complex UI needed yet.

### 1.4 Basic User Controls

Minimal UX:

Browser action icon with:

- "Re-run grouping now"
- "Pause auto grouping"
- "Ungroup current window"
- "Settings (toggle features)"

### 1.5 Permissions

**Required:**

```json
"permissions": ["tabs", "tabGroups"]
```

**Optional (with explicit user approval):**

```json
"optional_permissions": ["history"]
```

(MVP works without "history," but improves accuracy.)

## 2. Technical Architecture (MVP)

### Manifest V3

- Background service worker
- No persistent background pages

### Modules

**Observer Module**

- Watches tab creation, activation, removal

**Similarity Engine**

- Calculates scores based on title, URL, timing, switch history

**Clustering Engine**

- Weighted graph → connected components

**Group Manager**

- Applies tab groups
- Maintains mapping from taskId → tab IDs

### Storage

- `chrome.storage.local`
- Stores task clusters and similarity graphs

## 3. MVP Deliverables

- Auto-grouping logic
- Task detection + tab groups
- Minimal UI
- Settings toggle
- No ML, no dashboard
- Works entirely within standard Chrome permissions
