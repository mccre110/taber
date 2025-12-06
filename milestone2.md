# 🧭 Milestone 2: Task + Downloads Integration + Dashboard

Milestone 2 transforms the extension from "smart tab organizer" → a personal task intelligence system.

Here's the full breakdown.

## ⭐ Milestone 2 Feature Set

### 1. Add Downloads as a Context Signal

Chrome extensions can listen to:

- `chrome.downloads.onCreated`
- `chrome.downloads.onChanged`
- `chrome.downloads.search`

#### How downloads help task inference:

- Matching filenames to tab titles
- Matching referrer URLs
- Temporal co-occurrence (download happens while working on task X)

#### Extension can store metadata:

- filename
- URL
- download time
- MIME type
- opener-tab-id
- referrer

#### Match score example:

- If download initiated from tab in Task A → assign download to Task A automatically
- If ambiguous: keyword similarity + timing

Downloads → task enrichment.

### 2. Task Dashboard (Popup or New Tab Page)

User gets an actual UI to inspect tasks.

#### Dashboard shows:

**Active Tasks**

- Name
- tabs
- downloads
- Recent titles
- Last activity timestamp

**Inactive (Archived) Tasks**

- Tasks with no activity in X hours/days
- Option to resume or delete

**Search/Filter Tasks**

### 3. Task Detail Page

A full breakdown when the user clicks a task:

#### Task Summary

- Auto-generated description
  - e.g., "Working on GitHub Actions workflow failure related to missing permissions."

#### Open Tabs (interactive)

- Click → navigate
- Close tab
- Remove tab from task

#### History Items

- Filtered by:
  - URLs visited during the lifespan of this task
  - Weighted by time and similarity

#### Downloads List

- File names
- Referrer tab
- Link to open or reveal file
- "Add note / rename" (optional)

#### Timeline View

Chronological sequence:

- Tabs opened
- Page visits
- Downloads
- Group updates
- Last active time

### 4. Optional: Local Embeddings for Task Naming

Once you've added more context:

- Use a small local embedding model (ONNX wasm)
- Compute clustering on titles + download filenames + history
- Summarize task → friendly label

#### Example:

**Title keywords:**
```
["terraform", "aws", "s3", "kms", "stacktrace"]
```

**Download:**
```
terraform-error-log.txt
```

**Generated name:**
```
"Terraform AWS Debugging"
```
instead of generic: "AWS"

### 5. Enhanced Storage Model

Task object in storage:

```json
{
  "taskId": "...",
  "name": "Terraform AWS Debugging",
  "tabs": [231, 244, 250],
  "downloads": ["downloadId1", "downloadId2"],
  "history": ["url1", "url2"],
  "createdAt": 1732671832000,
  "lastActive": 1732676832000,
  "summary": "Debugging an AWS S3 lifecycle issue using Terraform.",
  "keywords": ["aws", "terraform", "s3", "error"]
}
```

This becomes the backbone of the dashboard.

## 📌 Milestone 2 Deliverables

- Downloads monitoring + task association
- Task dashboard (React or vanilla DOM + Tailwind)
- Task detail page with tab list, history, downloads
- Better autonaming + optional embedding model
- Archiving + resuming tasks
- Much more powerful clustering using new signals
