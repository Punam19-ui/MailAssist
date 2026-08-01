# MailAssist - ITSM Email Automation System

MailAssist is a rule-based IT support email automation system that automatically converts incoming emails into support tickets using Node.js, Express.js, MongoDB, and JavaScript.

## Features
- Automatic email-to-ticket conversion
- Rule-based email classification (No AI/ML)
- SLA tracking
- User & Admin dashboards
- Real-time updates with Socket.IO

## Tech Stack
- Node.js
- Express.js
- MongoDB
- JavaScript
- HTML/CSS

## Installation

```bash
git clone <repository-url>
cd mailassist
npm install
npm run dev
```

## How to Use
1. Configure the `.env` file with MongoDB and email credentials.
2. Start MongoDB and run the project.
3. Open `http://localhost:3000`.
4. Send an email to the configured mailbox.
5. MailAssist automatically creates a support ticket and displays it on the dashboard.
