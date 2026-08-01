const Imap = require('imap');
const { simpleParser } = require('mailparser');
const SystemState = require('../models/SystemState');
const emailConfig = require('../config/email');

/**
 * IMAP Email Fetching Service
 * Handles fetching emails from IMAP server with UID tracking and duplicate prevention
 */
class ImapService {
  constructor() {
    this.imap = null;
    this.isConnected = false;
    this.isProcessing = false;
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 5;
    this.reconnectDelay = 5000; // 5 seconds
  }

  /**
   * Initialize IMAP connection
   */
  async initialize() {
    try {
      this.imap = new Imap(emailConfig.imap);
      
      this.imap.once('ready', () => {
        console.log('IMAP connection established');
        this.isConnected = true;
        this.reconnectAttempts = 0;
        this.openInbox();
      });

      this.imap.once('error', (err) => {
        console.error('IMAP connection error:', err);
        this.isConnected = false;
        this.handleReconnect();
      });

      this.imap.once('end', () => {
        console.log('IMAP connection ended');
        this.isConnected = false;
        this.handleReconnect();
      });

      this.imap.connect();
    } catch (error) {
      console.error('Failed to initialize IMAP:', error);
      this.handleReconnect();
    }
  }

  /**
   * Handle automatic reconnection
   */
  handleReconnect() {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      console.error('Max reconnection attempts reached. Stopping IMAP service.');
      return;
    }

    this.reconnectAttempts++;
    console.log(`Attempting to reconnect (${this.reconnectAttempts}/${this.maxReconnectAttempts}) in ${this.reconnectDelay}ms...`);
    
    setTimeout(() => {
      this.initialize();
    }, this.reconnectDelay);
  }

  /**
   * Open the inbox and start monitoring
   */
  openInbox() {
    this.imap.openBox(emailConfig.imap.mailbox, false, (err, box) => {
      if (err) {
        console.error('Error opening inbox:', err);
        return;
      }

      console.log(`Inbox opened: ${box.messages.total} messages total, ${box.messages.unseen} unseen`);
      
      // Start fetching emails
      this.fetchEmails();
      
      // Set up periodic fetching
      this.startPeriodicFetch();
    });
  }

  /**
   * Start periodic email fetching
   */
  startPeriodicFetch() {
    setInterval(() => {
      if (this.isConnected && !this.isProcessing) {
        this.fetchEmails();
      }
    }, emailConfig.imap.fetchInterval);
  }

  /**
   * Fetch emails from inbox
   */
  async fetchEmails() {
    if (this.isProcessing || !this.isConnected) {
      return;
    }

    this.isProcessing = true;

    try {
      // Get the current mailbox state first
      this.imap.openBox('INBOX', false, (err, mailbox) => {
        if (err) {
          console.error('Error opening inbox:', err);
          this.isProcessing = false;
          return;
        }

        console.log(`Inbox has ${mailbox.messages.total} total messages, ${mailbox.messages.unseen} unseen`);

        // Get the last processed UID from system state
        SystemState.getLastProcessedUID().then(lastProcessedUID => {
          console.log(`Last processed UID: ${lastProcessedUID}`);
          
          // Fetch ALL emails since the last processed UID (not just UNSEEN)
          this.imap.search([['UID', `${lastProcessedUID + 1}:*`]], (err, results) => {
            if (err) {
              console.error('Error searching emails:', err);
              this.isProcessing = false;
              return;
            }

            if (!results || results.length === 0) {
              console.log('No new emails found since last processed UID');
              this.isProcessing = false;
              return;
            }

            console.log(`Found ${results.length} new emails to process`);
            this.processEmails(results);
          });
        }).catch(error => {
          console.error('Error getting last processed UID:', error);
          this.isProcessing = false;
        });
      });
    } catch (error) {
      console.error('Error in fetchEmails:', error);
      this.isProcessing = false;
    }
  }

  /**
   * Process fetched emails
   */
  processEmails(uids) {
    if (uids.length === 0) {
      this.isProcessing = false;
      return;
    }

    const batch = uids.slice(0, emailConfig.processing.maxFetchBatch);
    const maxUID = Math.max(...batch);

    const fetch = this.imap.fetch(batch, {
      bodies: '',
      struct: true
    });

    fetch.on('message', (msg, seqno) => {
      let buffer = Buffer.alloc(0);

      msg.on('body', (stream, info) => {
        stream.on('data', (chunk) => {
          buffer = Buffer.concat([buffer, chunk]);
        });

        stream.once('end', async () => {
          try {
            const parsed = await simpleParser(buffer);
            const uid = batch[seqno - 1];
            
            await this.processEmail(parsed, uid);
          } catch (error) {
            console.error(`Error parsing email ${seqno}:`, error);
          }
        });
      });

      msg.once('attributes', (attrs) => {
        // Store UID for later processing
        msg.uid = attrs.uid;
      });
    });

    fetch.once('error', (err) => {
      console.error('Fetch error:', err);
      this.isProcessing = false;
    });

    fetch.once('end', async () => {
      // Update last processed UID
      await SystemState.setLastProcessedUID(maxUID);
      await SystemState.setLastFetchTime(new Date());
      
      console.log(`Processed batch of ${batch.length} emails`);
      
      // Process remaining emails if any
      const remainingUIDs = uids.slice(emailConfig.processing.maxFetchBatch);
      if (remainingUIDs.length > 0) {
        setTimeout(() => this.processEmails(remainingUIDs), 1000);
      } else {
        this.isProcessing = false;
      }
    });
  }

  /**
   * Process individual email
   */
  async processEmail(email, uid) {
    try {
      // Check for duplicates based on message ID and timestamp
      const isDuplicate = await this.checkDuplicate(email.messageId);
      if (isDuplicate) {
        console.log(`Skipping duplicate email: ${email.messageId}`);
        return null;
      }

      // Extract email data
      const emailData = {
        uid,
        messageId: email.messageId,
        from: email.from?.value?.[0]?.address || '',
        fromName: email.from?.value?.[0]?.name || '',
        subject: email.subject || '',
        body: email.text || email.html || '',
        timestamp: email.date || new Date(),
        to: email.to?.value?.map(addr => addr.address) || [],
        cc: email.cc?.value?.map(addr => addr.address) || [],
      };

      console.log(`Processing email from ${emailData.from}: ${emailData.subject}`);
      
      // Mark email as processed
      await this.markEmailAsProcessed(uid);
      
      return emailData;
    } catch (error) {
      console.error('Error processing email:', error);
      return null;
    }
  }

  /**
   * Check for duplicate emails
   */
  async checkDuplicate(messageId) {
    if (!messageId) return false;
    
    try {
      // Check if we've processed this message ID recently
      const duplicateWindow = emailConfig.processing.duplicateWindow * 60 * 60 * 1000; // Convert hours to ms
      const cutoffTime = new Date(Date.now() - duplicateWindow);
      
      // This would typically check against a processed emails collection
      // For now, we'll use a simple approach with system state
      const lastProcessedTime = await SystemState.getLastFetchTime();
      if (lastProcessedTime && lastProcessedTime > cutoffTime) {
        // Additional duplicate checking logic would go here
        // For now, we rely on UID tracking
      }
      
      return false;
    } catch (error) {
      console.error('Error checking duplicate:', error);
      return false;
    }
  }

  /**
   * Mark email as processed
   */
  async markEmailAsProcessed(uid) {
    return new Promise((resolve, reject) => {
      this.imap.addFlags(uid, [emailConfig.processing.processedFlag], (err) => {
        if (err) {
          console.error('Error marking email as processed:', err);
          reject(err);
        } else {
          console.log(`Marked email UID ${uid} as processed`);
          resolve();
        }
      });
    });
  }

  /**
   * Get recent emails from inbox with smart filtering
   */
  async getRecentEmails(limit = 30) {
    if (!this.imap || !this.isConnected) {
      console.log('IMAP not connected, attempting to connect...');
      try {
        await this.connect();
        // Wait a bit for connection to establish
        await new Promise(resolve => setTimeout(resolve, 2000));
      } catch (error) {
        console.error('Failed to connect IMAP:', error);
        return [];
      }
    }
    
    return new Promise((resolve, reject) => {
      this.imap.openBox('INBOX', false, (err, mailbox) => {
        if (err) {
          reject(err);
          return;
        }
        
        console.log(`Fetching ${limit} most recent emails from ${mailbox.messages.total} total messages`);
        
        // Get the most recent UIDs directly
        this.imap.search(['ALL'], (err, results) => {
          if (err) {
            reject(err);
            return;
          }
          
          if (!results || results.length === 0) {
            resolve([]);
            return;
          }
          
          // Get the most recent UIDs
          const recentUIDs = results.slice(-limit).reverse();
          console.log(`Fetching most recent emails with UIDs: ${recentUIDs.slice(0, 5).join(', ')}${recentUIDs.length > 5 ? '...' : ''}`);
          
          const fetch = this.imap.fetch(recentUIDs, {
            bodies: 'HEADER.FIELDS (FROM TO SUBJECT DATE MESSAGE-ID)',
            struct: true
          });
          
          const emails = [];
          
          fetch.on('message', (msg, seqno) => {
            const email = { uid: null, from: '', to: '', subject: '', date: '', body: '', processed: false };
            
            msg.on('body', (stream, info) => {
              let buffer = '';
              stream.on('data', (chunk) => {
                buffer += chunk.toString('ascii');
              });
              stream.once('end', () => {
                const header = ImapService.parseHeader(buffer);
                email.from = header.from;
                email.to = header.to;
                email.subject = header.subject || '(No Subject)';
                email.date = header.date;
              });
            });
            
            msg.once('attributes', (attrs) => {
              email.uid = attrs.uid;
              email.flags = attrs.flags || [];
              email.processed = email.flags.includes(emailConfig.processing.processedFlag || 'MailAssist-Processed');
            });
            
            msg.once('end', () => {
              emails.push(email);
            });
          });
          
          fetch.once('error', (err) => {
            reject(err);
          });
          
          fetch.once('end', () => {
            // Sort by UID (most recent first) - recency is priority
            const sortedEmails = emails
              .sort((a, b) => b.uid - a.uid) // Most recent first
              .slice(0, limit);
            
            console.log(`Successfully fetched ${sortedEmails.length} recent emails (sorted by recency)`);

            console.log(`Recent UIDs: ${sortedEmails.map(e => e.uid).slice(0, 10).join(', ')}`);
            resolve(sortedEmails);
          });
        });
      });
    });
  }

  /**
   * Get email by ID with full body
   */
  async getEmailById(emailId) {
    if (!this.imap || !this.isConnected) {
      console.log('IMAP not connected, attempting to connect...');
      try {
        await this.connect();
        // Wait a bit for connection to establish
        await new Promise(resolve => setTimeout(resolve, 2000));
      } catch (error) {
        console.error('Failed to connect IMAP:', error);
        return null;
      }
    }
    
    return new Promise((resolve, reject) => {
      this.imap.openBox('INBOX', false, (err, mailbox) => {
        if (err) {
          reject(err);
          return;
        }
        
        console.log(`Fetching email ID: ${emailId} from ${mailbox.messages.total} total messages`);
        
        const fetch = this.imap.fetch(emailId, { 
          bodies: ['HEADER.FIELDS (FROM TO SUBJECT DATE MESSAGE-ID)', ''],
          struct: true 
        });
        
        let email = null;
        let headerProcessed = false;
        let bodyProcessed = false;
        
        const checkComplete = () => {
          if (headerProcessed && bodyProcessed) {
            console.log(`Email fetch complete for UID ${emailId}, body length: ${email.body ? email.body.length : 0}`);
            resolve(email);
          }
        };
        
        fetch.on('message', (msg, seqno) => {
          email = { uid: null, from: '', to: '', subject: '', date: '', body: '', processed: false };
          
          msg.on('body', (stream, info) => {
            let buffer = Buffer.alloc(0);
            
            stream.on('data', (chunk) => {
              buffer = Buffer.concat([buffer, chunk]);
            });
            
            stream.once('end', async () => {
              try {
                if (info.which === 'HEADER.FIELDS (FROM TO SUBJECT DATE MESSAGE-ID)') {
                  // Process header
                  const header = ImapService.parseHeader(buffer.toString('utf8'));
                  email.from = header.from;
                  email.to = header.to;
                  email.subject = header.subject || '(No Subject)';
                  email.date = header.date;
                  headerProcessed = true;
                  console.log(`Header processed for UID ${emailId}: ${email.subject}`);
                } else if (info.which === '') {
                  // Process body
                  console.log(`Processing body for UID ${emailId}, buffer size: ${buffer.length}`);
                  
                  if (buffer.length > 0) {
                    try {
                      const rawEmail = buffer.toString('utf8');
                      console.log(`Processing raw email of ${rawEmail.length} characters`);
                      
                      // Try mailparser first
                      try {
                        const parsed = await simpleParser(buffer);
                        
                        // Extract the best available content
                        if (parsed.text && parsed.text.trim()) {
                          email.body = parsed.text;
                          console.log(`Extracted text content: ${parsed.text.length} characters`);
                        } else if (parsed.html && parsed.html.trim()) {
                          // If only HTML is available, convert to text
                          email.body = parsed.html
                            .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
                            .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
                            .replace(/<head[^>]*>[\s\S]*?<\/head>/gi, '')
                            .replace(/<[^>]*>/g, ' ')
                            .replace(/\s+/g, ' ')
                            .trim();
                          console.log(`Extracted HTML content: ${email.body.length} characters`);
                        } else {
                          throw new Error('No content from mailparser');
                        }
                        
                        // Add attachment info if any
                        if (parsed.attachments && parsed.attachments.length > 0) {
                          email.body += '\n\n[Attachments: ' + parsed.attachments.map(a => a.filename || 'Unnamed').join(', ') + ']';
                        }
                        
                      } catch (parseError) {
                        console.log('Mailparser failed, trying manual extraction');
                        
                        // Manual extraction for complex MIME emails
                        const bodyText = this.extractTextFromRawEmail(rawEmail);
                        if (bodyText) {
                          email.body = bodyText;
                          console.log(`Manual extraction successful: ${bodyText.length} characters`);
                        } else {
                          email.body = rawEmail.substring(0, 1000) + '\n\n[Content truncated - unable to extract readable text]';
                          console.log('Using truncated raw content');
                        }
                      }
                      
                    } catch (error) {
                      console.error('Email processing error:', error);
                      // Fallback to raw content
                      email.body = buffer.toString('utf8').substring(0, 1000) + '\n\n[Content truncated due to parsing error]';
                      console.log(`Error fallback: ${email.body.length} characters`);
                    }
                  } else {
                    email.body = 'No body content available';
                    console.log(`No body content found for UID ${emailId}`);
                  }
                  
                  bodyProcessed = true;
                  checkComplete();
                }
              } catch (error) {
                console.error(`Error processing email part for UID ${emailId}:`, error);
                if (info.which === '') {
                  bodyProcessed = true;
                  checkComplete();
                }
              }
            });
          });
          
          msg.once('attributes', (attrs) => {
            email.uid = attrs.uid;
            email.flags = attrs.flags || [];
            email.processed = email.flags.includes(emailConfig.processing.flag || 'MailAssist-Processed');
            console.log(`Attributes processed for UID ${emailId}: flags=${email.flags.join(',')}, processed=${email.processed}`);
          });
        });
        
        fetch.once('error', (err) => {
          console.error(`Fetch error for UID ${emailId}:`, err);
          reject(err);
        });
        
        // Set a timeout in case the email doesn't exist
        const timeout = setTimeout(() => {
          console.error(`Timeout waiting for email UID ${emailId}`);
          reject(new Error('Email fetch timeout'));
        }, 10000);
        
        fetch.once('end', () => {
          clearTimeout(timeout);
        });
      });
    });
  }

  /**
   * Extract text content from raw email (fallback method)
   */
  extractTextFromRawEmail(rawEmail) {
    try {
      // Split the email by MIME boundaries
      const boundaryMatch = rawEmail.match(/boundary="([^"]+)"/);
      if (!boundaryMatch) {
        // No boundaries found, try simple HTML extraction
        return this.extractTextFromHTML(rawEmail);
      }
      
      const boundary = boundaryMatch[1];
      const parts = rawEmail.split('--' + boundary);
      
      for (const part of parts) {
        // Look for text/plain or text/html parts
        if (part.includes('Content-Type: text/plain')) {
          const textMatch = part.match(/Content-Type: text\/plain[^]*]*\n\n([\s\S]*?)(?=\n--|$)/);
          if (textMatch && textMatch[1]) {
            return textMatch[1].trim();
          }
        } else if (part.includes('Content-Type: text/html')) {
          const htmlMatch = part.match(/Content-Type: text\/html[^]*]*\n\n([\s\S]*?)(?=\n--|$)/);
          if (htmlMatch && htmlMatch[1]) {
            return this.extractTextFromHTML(htmlMatch[1]);
          }
        }
      }
      
      // If no specific parts found, try to extract from the whole email
      return this.extractTextFromHTML(rawEmail);
      
    } catch (error) {
      console.error('Error extracting text from raw email:', error);
      return null;
    }
  }

  /**
   * Extract readable text from HTML content
   */
  extractTextFromHTML(html) {
    try {
      // Remove HTML tags and clean up
      let text = html
        .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
        .replace(/<head[^>]*>[\s\S]*?<\/head>/gi, '')
        .replace(/<[^>]*>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/\s+/g, ' ')
        .trim();
      
      // Remove email headers if present
      const lines = text.split('\n');
      const contentLines = [];
      let skipHeaders = true;
      
      for (const line of lines) {
        if (skipHeaders) {
          if (line.trim() === '' || line.includes('<html>') || line.includes('<body>')) {
            skipHeaders = false;
          }
          // Skip header lines like From:, To:, Subject:, etc.
          if (!line.match(/^(From|To|Subject|Date|CC|BCC|Reply-To|Message-ID|In-Reply-To|References|Content-Type|Content-Transfer-Encoding|MIME-Version|X-)/i)) {
            if (!skipHeaders) {
              contentLines.push(line);
            }
          }
        } else {
          contentLines.push(line);
        }
      }
      
      return contentLines.join('\n').trim();
    } catch (error) {
      console.error('Error extracting text from HTML:', error);
      return null;
    }
  }

  /**
   * Parse email header
   */
  static parseHeader(header) {
    const lines = header.split('\n');
    const parsed = { from: '', to: '', subject: '', date: '' };
    
    lines.forEach(line => {
      if (line.startsWith('From:')) {
        parsed.from = line.substring(5).trim();
      } else if (line.startsWith('To:')) {
        parsed.to = line.substring(3).trim();
      } else if (line.startsWith('Subject:')) {
        parsed.subject = line.substring(8).trim();
      } else if (line.startsWith('Date:')) {
        parsed.date = line.substring(5).trim();
      }
    });
    
    return parsed;
  }

  /**
   * Get service status
   */
  getStatus() {
    return {
      isConnected: this.isConnected,
      isProcessing: this.isProcessing,
      reconnectAttempts: this.reconnectAttempts,
    };
  }

  /**
   * Disconnect from IMAP server
   */
  disconnect() {
    if (this.imap) {
      this.imap.end();
      this.isConnected = false;
    }
  }
}

module.exports = new ImapService();
