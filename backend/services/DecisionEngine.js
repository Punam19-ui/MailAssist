const Ticket = require('../models/Ticket');
const SLARule = require('../models/SLARule');
const NlpEngine = require('./NlpEngine');
const SmtpService = require('./SmtpService');
const SystemState = require('../models/SystemState');

/**
 * Decision Engine
 * Central module that decides whether to create tickets or send auto-replies
 * Implements the core business logic: confidenceScore < 60 = auto-reply, >= 60 = ticket
 */
class DecisionEngine {
  constructor() {
    this.confidenceThreshold = 60; // Threshold for ticket creation
    this.processedEmails = new Set(); // Track processed emails in memory
  }

  /**
   * Process incoming email and make decision
   */
  async processEmail(emailData) {
    try {
      console.log(`Decision Engine: Processing email from ${emailData.from}`);
      console.log(`Email subject: "${emailData.subject}"`);
      console.log(`Email body length: ${emailData.body ? emailData.body.length : 0}`);
      console.log(`Email body preview: "${emailData.body ? emailData.body.substring(0, 100) : 'No body'}..."`);
      
      // Check if already processed (memory check)
      if (this.processedEmails.has(emailData.messageId)) {
        console.log(`Email ${emailData.messageId} already processed in memory, skipping`);
        return null;
      }
      
      // Check if ticket already exists for this email (database check)
      const Ticket = require('../models/Ticket');
      const existingTicket = await Ticket.findOne({
        $or: [
          { userEmail: emailData.from, emailSubject: emailData.subject },
          { userEmail: emailData.from, emailTimestamp: emailData.date || emailData.timestamp }
        ]
      });
      
      if (existingTicket) {
        console.log(`Found existing ticket: ${existingTicket.ticketId} with status: ${existingTicket.status}`);
        
        // If ticket is closed or resolved, reopen it for the same issue
        if (['Closed', 'Resolved'].includes(existingTicket.status)) {
          console.log(`Reopening existing ticket: ${existingTicket.ticketId}`);
          
          existingTicket.status = 'Open';
          existingTicket.reopenCount = (existingTicket.reopenCount || 0) + 1;
          existingTicket.lastReopenedAt = new Date();
          existingTicket.userAcknowledged = false;
          existingTicket.userAcknowledgedAt = null;
          existingTicket.resolutionNotes = null;
          existingTicket.resolvedAt = null;
          existingTicket.resolvedBy = null;
          
          // Update SLA deadline based on current urgency
          const analysis = NlpEngine.analyzeEmail(emailData.subject, emailData.body);
          const newSLADeadline = Ticket.getSLADeadline(analysis.urgency);
          existingTicket.slaDeadline = newSLADeadline;
          
          await existingTicket.save();
          
          console.log(`✅ Ticket reopened: ${existingTicket.ticketId}`);
          
          // Emit socket event for real-time update
          const { getIO } = require('../server');
          const io = getIO();
          if (io) {
            io.to(existingTicket.userEmail).emit('ticketReopened', {
              ticketId: existingTicket.ticketId,
              message: 'Ticket reopened due to new email about same issue'
            });
            io.to('admin-room').emit('ticketReopened', {
              ticketId: existingTicket.ticketId,
              message: 'Ticket reopened due to new email about same issue'
            });
          }
          
          return {
            success: true,
            action: 'reopened',
            message: 'Ticket reopened for same issue',
            ticketId: existingTicket.ticketId,
            ticket: existingTicket
          };
        } else {
          console.log(`Ticket already exists and is ${existingTicket.status}, skipping`);
          return null;
        }
      }
      
      // Analyze email using NLP engine
      const analysis = NlpEngine.analyzeEmail(emailData.subject, emailData.body);
      console.log(`NLP Analysis:`, {
        category: analysis.category,
        urgency: analysis.urgency,
        confidence: analysis.confidenceScore,
        categoryScore: analysis.categoryScore,
        urgencyScore: analysis.urgencyScore
      });
      
      // Core decision logic
      console.log(`Decision threshold: ${this.confidenceThreshold}`);
      console.log(`Comparing: ${analysis.confidenceScore} < ${this.confidenceThreshold} = ${analysis.confidenceScore < this.confidenceThreshold}`);
      
      if (analysis.confidenceScore < this.confidenceThreshold) {
        console.log(`✅ Decision: Confidence score ${analysis.confidenceScore} < ${this.confidenceThreshold}, sending auto-reply`);
        await this.sendAutoReply(emailData, analysis);
        return { action: 'auto-reply', analysis };
      } else {
        console.log(`✅ Decision: Confidence score ${analysis.confidenceScore} >= ${this.confidenceThreshold}, creating ticket`);
        const ticket = await this.createTicket(emailData, analysis);
        return { action: 'ticket-created', ticket, analysis };
      }
      
    } catch (error) {
      console.error('Error in Decision Engine:', error);
      return { action: 'error', error: error.message };
    }
  }

  /**
   * Send auto-reply for low-confidence emails
   */
  async sendAutoReply(emailData, analysis) {
    try {
      const replyContent = this.generateAutoReplyContent(emailData, analysis);
      await SmtpService.sendEmail({
        to: emailData.from,
        subject: `Re: ${emailData.subject}`,
        html: replyContent.html,
        text: replyContent.text
      });
      
      console.log(`Auto-reply sent to ${emailData.from}`);
      
      // Log the auto-reply
      await this.logAutoReply(emailData, analysis);
      
    } catch (error) {
      console.error('Error sending auto-reply:', error);
      throw error;
    }
  }

  /**
   * Create ticket for high-confidence emails
   */
  async createTicket(emailData, analysis) {
    try {
      console.log('🎫 Creating ticket with data:', {
        from: emailData.from,
        subject: emailData.subject,
        date: emailData.date,
        timestamp: emailData.timestamp,
        bodyLength: emailData.body ? emailData.body.length : 0
      });
      
      // Get SLA rule for this category and urgency
      const slaRule = await SLARule.getRule(analysis.urgency, analysis.category);
      
      // Generate ticket ID
      const ticketId = Ticket.generateTicketId();
      
      // Calculate SLA deadline - use Ticket model logic for consistency
      const slaDeadline = Ticket.getSLADeadline(analysis.urgency);
      
      // Only use SLA rules if they exist and are properly configured
      // if (slaRule && slaRule.responseTimeHours > 0) {
      //   slaDeadline = this.calculateSLADeadline(slaRule.responseTimeHours);
      // }
      
      // Ensure we have a valid timestamp
      const emailTimestamp = emailData.timestamp || emailData.date || new Date();
      console.log(`Using timestamp: ${emailTimestamp}`);
      
      // Create ticket
      const ticket = new Ticket({
        ticketId,
        userEmail: emailData.from,
        emailSubject: emailData.subject || '(No Subject)',
        emailBody: emailData.body || '(No body content)',
        emailTimestamp: emailTimestamp,
        category: analysis.category,
        urgency: analysis.urgency,
        confidenceScore: analysis.confidenceScore,
        slaDeadline,
        assignedTeam: slaRule?.defaultTeam || 'General Support'
      });
      
      await ticket.save();
      console.log(`✅ Ticket created: ${ticketId} for ${emailData.from}`);
      
      // Update system state
      await this.updateSystemMetrics('ticket_created');
      
      return ticket;
      
    } catch (error) {
      console.error('Error creating ticket:', error);
      throw error;
    }
  }

  /**
   * Generate auto-reply content based on analysis
   */
  generateAutoReplyContent(emailData, analysis) {
    const category = analysis.category.toLowerCase();
    const urgency = analysis.urgency.toLowerCase();
    
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background: #636fa4; color: white; padding: 20px; text-align: center;">
          <h2 style="margin: 0;">MailAssist Auto-Response</h2>
        </div>
        
        <div style="padding: 20px; background: #f8f9fa;">
          <p>Dear ${emailData.fromName || emailData.from},</p>
          
          <p>Thank you for contacting IT Support. We have received your email regarding:</p>
          
          <div style="background: white; padding: 15px; border-left: 4px solid #636fa4; margin: 15px 0;">
            <strong>Subject:</strong> ${emailData.subject}<br>
            <strong>Category:</strong> ${analysis.category}<br>
            <strong>Urgency:</strong> ${analysis.urgency}<br>
            <strong>Confidence Score:</strong> ${analysis.confidenceScore}%
          </div>
          
          <p>Based on our analysis, your request requires additional clarification or more specific information to create a support ticket automatically.</p>
          
          <div style="background: #e3f2fd; padding: 15px; border-radius: 5px; margin: 15px 0;">
            <h3 style="margin-top: 0; color: #1976d2;">To help us assist you better:</h3>
            <ul>
              ${this.getCategorySpecificHelp(category)}
            </ul>
          </div>
          
          <p>Please reply with more details, and we will create a ticket for you immediately.</p>
          
          <div style="background: #fff3cd; padding: 15px; border-radius: 5px; margin: 15px 0;">
            <p><strong>For urgent issues:</strong></p>
            <p>If this is an emergency affecting business operations, please contact the IT Help Desk directly at:</p>
            <ul>
              <li>Phone: [Your IT Help Desk Number]</li>
              <li>Emergency Email: [Emergency Email Address]</li>
            </ul>
          </div>
          
          <p>Best regards,<br>MailAssist IT Support System</p>
        </div>
        
        <div style="background: #636fa4; color: white; padding: 10px; text-align: center; font-size: 12px;">
          <p>This is an automated response. Please do not reply to this email.</p>
        </div>
      </div>
    `;
    
    const text = `
MailAssist Auto-Response

Dear ${emailData.fromName || emailData.from},

Thank you for contacting IT Support. We have received your email regarding:

Subject: ${emailData.subject}
Category: ${analysis.category}
Urgency: ${analysis.urgency}
Confidence Score: ${analysis.confidenceScore}%

Based on our analysis, your request requires additional clarification to create a support ticket automatically.

To help us assist you better:
${this.getCategorySpecificHelpText(category)}

Please reply with more details, and we will create a ticket for you immediately.

For urgent issues:
If this is an emergency affecting business operations, please contact the IT Help Desk directly.

Best regards,
MailAssist IT Support System

---
This is an automated response. Please do not reply to this email.
    `;
    
    return { html, text };
  }

  /**
   * Get category-specific help content
   */
  getCategorySpecificHelp(category) {
    const helpContent = {
      login: '<li>Your username or employee ID</li><li>Specific error messages you are seeing</li><li>When the issue started</li><li>What you were trying to do when it occurred</li>',
      network: '<li>Your location or office</li><li>Devices affected (laptop, mobile, etc.)</li><li>Specific error messages</li><li>Whether other colleagues are affected</li>',
      server: '<li>Server name or IP address</li><li>Application name</li><li>Specific error messages or logs</li><li>Time when the issue started</li>',
      other: '<li>Detailed description of your issue</li><li>Steps to reproduce the problem</li><li>Expected vs actual behavior</li><li>Any screenshots if applicable</li>'
    };
    
    return helpContent[category] || helpContent.other;
  }

  /**
   * Get category-specific help content for text format
   */
  getCategorySpecificHelpText(category) {
    const helpContent = {
      login: '- Your username or employee ID\n- Specific error messages you are seeing\n- When the issue started\n- What you were trying to do when it occurred',
      network: '- Your location or office\n- Devices affected (laptop, mobile, etc.)\n- Specific error messages\n- Whether other colleagues are affected',
      server: '- Server name or IP address\n- Application name\n- Specific error messages or logs\n- Time when the issue started',
      other: '- Detailed description of your issue\n- Steps to reproduce the problem\n- Expected vs actual behavior\n- Any screenshots if applicable'
    };
    
    return helpContent[category] || helpContent.other;
  }

  /**
   * Calculate SLA deadline based on hours
   */
  calculateSLADeadline(hours) {
    return new Date(Date.now() + (hours * 60 * 60 * 1000));
  }

  /**
   * Log auto-reply for tracking
   */
  async logAutoReply(emailData, analysis) {
    try {
      // This could be stored in a separate collection for analytics
      await SystemState.setValue(
        `autoReply_${Date.now()}`,
        {
          email: emailData.from,
          subject: emailData.subject,
          category: analysis.category,
          urgency: analysis.urgency,
          confidence: analysis.confidenceScore,
          timestamp: new Date()
        },
        'Auto-reply sent'
      );
    } catch (error) {
      console.error('Error logging auto-reply:', error);
    }
  }

  /**
   * Update system metrics
   */
  async updateSystemMetrics(action) {
    try {
      const currentMetrics = await SystemState.getValue('systemMetrics') || {
        ticketsCreated: 0,
        autoRepliesSent: 0,
        lastUpdated: new Date()
      };
      
      if (action === 'ticket_created') {
        currentMetrics.ticketsCreated++;
      } else if (action === 'auto_reply_sent') {
        currentMetrics.autoRepliesSent++;
      }
      
      currentMetrics.lastUpdated = new Date();
      
      await SystemState.setValue('systemMetrics', currentMetrics, 'System performance metrics');
    } catch (error) {
      console.error('Error updating system metrics:', error);
    }
  }

  /**
   * Get decision engine statistics
   */
  async getStatistics() {
    try {
      const metrics = await SystemState.getValue('systemMetrics') || {};
      return {
        confidenceThreshold: this.confidenceThreshold,
        processedEmailsCount: this.processedEmails.size,
        ...metrics
      };
    } catch (error) {
      console.error('Error getting statistics:', error);
      return {};
    }
  }

  /**
   * Clear processed emails cache (for memory management)
   */
  clearProcessedCache() {
    this.processedEmails.clear();
    console.log('Decision Engine: Processed emails cache cleared');
  }
}

module.exports = new DecisionEngine();
