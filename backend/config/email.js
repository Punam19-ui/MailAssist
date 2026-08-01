/**
 * Email Configuration
 * IMAP and SMTP settings for email processing
 */

module.exports = {
  // IMAP Configuration for fetching emails
  imap: {
    user: process.env.IMAP_USER || 'your-email@example.com',
    password: process.env.IMAP_PASSWORD || 'your-app-password',
    host: process.env.IMAP_HOST || 'imap.gmail.com',
    port: process.env.IMAP_PORT || 993,
    tls: process.env.IMAP_TLS !== 'false', // default to true
    tlsOptions: {
      rejectUnauthorized: false
    },
    // Mailbox to monitor
    mailbox: process.env.IMAP_MAILBOX || 'INBOX',
    // Polling interval in milliseconds
    fetchInterval: process.env.FETCH_INTERVAL || 30000, // 30 seconds
  },

  // SMTP Configuration for sending replies
  smtp: {
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: process.env.SMTP_PORT || 587,
    secure: process.env.SMTP_SECURE === 'true', // true for 465, false for other ports
    auth: {
      user: process.env.SMTP_USER || 'your-email@example.com',
      pass: process.env.SMTP_PASSWORD || 'your-app-password',
    },
  },

  // Email processing settings
  processing: {
    // Mark processed emails with this flag
    processedFlag: process.env.PROCESSED_FLAG || 'MailAssist-Processed',
    // Maximum number of emails to fetch per batch
    maxFetchBatch: process.env.MAX_FETCH_BATCH || 50,
    // Duplicate prevention window in hours
    duplicateWindow: process.env.DUPLICATE_WINDOW || 24,
  }
};
