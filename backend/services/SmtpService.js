const nodemailer = require('nodemailer');
const emailConfig = require('../config/email');

/**
 * SMTP Service
 * Handles sending emails including auto-replies and notifications
 */
class SmtpService {
  constructor() {
    this.transporter = null;
    this.isInitialized = false;
  }

  /**
   * Initialize SMTP transporter
   */
  async initialize() {
    try {
      this.transporter = nodemailer.createTransport(emailConfig.smtp);
      
      // Verify connection
      await this.transporter.verify();
      console.log('SMTP service initialized successfully');
      this.isInitialized = true;
      
    } catch (error) {
      console.error('Failed to initialize SMTP service:', error);
      this.isInitialized = false;
      throw error;
    }
  }

  /**
   * Send email
   */
  async sendEmail(options) {
    if (!this.isInitialized) {
      await this.initialize();
    }

    try {
      const mailOptions = {
        from: emailConfig.smtp.auth.user,
        to: options.to,
        subject: options.subject,
        text: options.text,
        html: options.html,
        cc: options.cc,
        bcc: options.bcc,
        attachments: options.attachments,
        priority: options.priority || 'normal'
      };

      const result = await this.transporter.sendMail(mailOptions);
      console.log(`Email sent successfully to ${options.to}: ${result.messageId}`);
      
      return {
        success: true,
        messageId: result.messageId,
        response: result.response
      };
      
    } catch (error) {
      console.error('Error sending email:', error);
      throw error;
    }
  }

  /**
   * Send ticket creation notification to user
   */
  async sendTicketCreationNotification(ticket) {
    const subject = `Ticket Created: ${ticket.ticketId} - ${ticket.emailSubject}`;
    
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background: #636fa4; color: white; padding: 20px; text-align: center;">
          <h2 style="margin: 0;">Ticket Created Successfully</h2>
        </div>
        
        <div style="padding: 20px; background: #f8f9fa;">
          <p>Dear User,</p>
          
          <p>Your support request has been received and a ticket has been created:</p>
          
          <div style="background: white; padding: 15px; border-left: 4px solid #636fa4; margin: 15px 0;">
            <strong>Ticket ID:</strong> ${ticket.ticketId}<br>
            <strong>Subject:</strong> ${ticket.emailSubject}<br>
            <strong>Category:</strong> ${ticket.category}<br>
            <strong>Urgency:</strong> ${ticket.urgency}<br>
            <strong>Status:</strong> ${ticket.status}<br>
            <strong>Assigned Team:</strong> ${ticket.assignedTeam}<br>
            <strong>SLA Deadline:</strong> ${ticket.slaDeadline.toLocaleString()}
          </div>
          
          <div style="background: #e3f2fd; padding: 15px; border-radius: 5px; margin: 15px 0;">
            <h3 style="margin-top: 0; color: #1976d2;">What happens next?</h3>
            <ol>
              <li>The assigned team will review your ticket</li>
              <li>You will receive updates on the progress</li>
              <li>You can track the status using your dashboard</li>
              <li>You will be notified when the issue is resolved</li>
            </ol>
          </div>
          
          <p>You can track your ticket status by logging into your dashboard.</p>
          
          <p>Best regards,<br>MailAssist IT Support System</p>
        </div>
        
        <div style="background: #636fa4; color: white; padding: 10px; text-align: center; font-size: 12px;">
          <p>Ticket ID: ${ticket.ticketId} | Please reference this ID in all communications</p>
        </div>
      </div>
    `;
    
    const text = `
Ticket Created Successfully

Dear User,

Your support request has been received and a ticket has been created:

Ticket ID: ${ticket.ticketId}
Subject: ${ticket.emailSubject}
Category: ${ticket.category}
Urgency: ${ticket.urgency}
Status: ${ticket.status}
Assigned Team: ${ticket.assignedTeam}
SLA Deadline: ${ticket.slaDeadline.toLocaleString()}

What happens next?
1. The assigned team will review your ticket
2. You will receive updates on the progress
3. You can track the status using your dashboard
4. You will be notified when the issue is resolved

You can track your ticket status by logging into your dashboard.

Best regards,
MailAssist IT Support System

---
Ticket ID: ${ticket.ticketId} | Please reference this ID in all communications
    `;
    
    return this.sendEmail({
      to: ticket.userEmail,
      subject,
      html,
      text
    });
  }

  /**
   * Send SLA breach warning to admin
   */
  async sendSLABreachWarning(ticket) {
    const subject = `SLA Breach Warning: Ticket ${ticket.ticketId}`;
    
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background: #ff9800; color: white; padding: 20px; text-align: center;">
          <h2 style="margin: 0;">⚠️ SLA Breach Warning</h2>
        </div>
        
        <div style="padding: 20px; background: #fff3e0;">
          <p>Dear Admin,</p>
          
          <p>A ticket is approaching its SLA deadline:</p>
          
          <div style="background: white; padding: 15px; border-left: 4px solid #ff9800; margin: 15px 0;">
            <strong>Ticket ID:</strong> ${ticket.ticketId}<br>
            <strong>User:</strong> ${ticket.userEmail}<br>
            <strong>Subject:</strong> ${ticket.emailSubject}<br>
            <strong>Category:</strong> ${ticket.category}<br>
            <strong>Urgency:</strong> ${ticket.urgency}<br>
            <strong>Status:</strong> ${ticket.status}<br>
            <strong>Assigned Team:</strong> ${ticket.assignedTeam}<br>
            <strong>SLA Deadline:</strong> ${ticket.slaDeadline.toLocaleString()}<br>
            <strong>Time Remaining:</strong> ${ticket.timeToSLABreach}
          </div>
          
          <p style="color: #d84315;"><strong>Action Required:</strong></p>
          <ul>
            <li>Review the ticket immediately</li>
            <li>Ensure the assigned team is working on it</li>
            <li>Update the user if necessary</li>
          </ul>
          
          <p>Please log in to the admin dashboard for more details.</p>
          
          <p>Best regards,<br>MailAssist System</p>
        </div>
      </div>
    `;
    
    const text = `
SLA Breach Warning

Dear Admin,

A ticket is approaching its SLA deadline:

Ticket ID: ${ticket.ticketId}
User: ${ticket.userEmail}
Subject: ${ticket.emailSubject}
Category: ${ticket.category}
Urgency: ${ticket.urgency}
Status: ${ticket.status}
Assigned Team: ${ticket.assignedTeam}
SLA Deadline: ${ticket.slaDeadline.toLocaleString()}
Time Remaining: ${ticket.timeToSLABreach}

Action Required:
- Review the ticket immediately
- Ensure the assigned team is working on it
- Update the user if necessary

Please log in to the admin dashboard for more details.

Best regards,
MailAssist System
    `;
    
    return this.sendEmail({
      to: 'admin@company.com', // This should be configurable
      subject,
      html,
      text,
      priority: 'high'
    });
  }

  /**
   * Send SLA breach notification to admin
   */
  async sendSLABreachNotification(ticket) {
    const subject = `🚨 SLA BREACHED: Ticket ${ticket.ticketId}`;
    
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background: #d32f2f; color: white; padding: 20px; text-align: center;">
          <h2 style="margin: 0;">🚨 SLA BREACHED</h2>
        </div>
        
        <div style="padding: 20px; background: #ffebee;">
          <p>Dear Admin,</p>
          
          <p style="color: #d32f2f; font-weight: bold;">A ticket has breached its SLA deadline:</p>
          
          <div style="background: white; padding: 15px; border-left: 4px solid #d32f2f; margin: 15px 0;">
            <strong>Ticket ID:</strong> ${ticket.ticketId}<br>
            <strong>User:</strong> ${ticket.userEmail}<br>
            <strong>Subject:</strong> ${ticket.emailSubject}<br>
            <strong>Category:</strong> ${ticket.category}<br>
            <strong>Urgency:</strong> ${ticket.urgency}<br>
            <strong>Status:</strong> ${ticket.status}<br>
            <strong>Assigned Team:</strong> ${ticket.assignedTeam}<br>
            <strong>SLA Deadline:</strong> ${ticket.slaDeadline.toLocaleString()}<br>
            <strong>Breached Since:</strong> ${new Date().toLocaleString()}
          </div>
          
          <p style="color: #d32f2f;"><strong>IMMEDIATE ACTION REQUIRED:</strong></p>
          <ul>
            <li>Investigate the delay immediately</li>
            <li>Contact the assigned team</li>
            <li>Update the user with an explanation</li>
            <li>Document the reason for breach</li>
          </ul>
          
          <p>Please log in to the admin dashboard for immediate action.</p>
          
          <p>Best regards,<br>MailAssist System</p>
        </div>
      </div>
    `;
    
    const text = `
SLA BREACHED

Dear Admin,

A ticket has breached its SLA deadline:

Ticket ID: ${ticket.ticketId}
User: ${ticket.userEmail}
Subject: ${ticket.emailSubject}
Category: ${ticket.category}
Urgency: ${ticket.urgency}
Status: ${ticket.status}
Assigned Team: ${ticket.assignedTeam}
SLA Deadline: ${ticket.slaDeadline.toLocaleString()}
Breached Since: ${new Date().toLocaleString()}

IMMEDIATE ACTION REQUIRED:
- Investigate the delay immediately
- Contact the assigned team
- Update the user with an explanation
- Document the reason for breach

Please log in to the admin dashboard for immediate action.

Best regards,
MailAssist System
    `;
    
    return this.sendEmail({
      to: 'admin@company.com', // This should be configurable
      subject,
      html,
      text,
      priority: 'high'
    });
  }

  /**
   * Send resolution notification to user
   */
  async sendResolutionNotification(ticket) {
    const subject = `Ticket Resolved: ${ticket.ticketId} - ${ticket.emailSubject}`;
    
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background: #4caf50; color: white; padding: 20px; text-align: center;">
          <h2 style="margin: 0;">✅ Ticket Resolved</h2>
        </div>
        
        <div style="padding: 20px; background: #e8f5e8;">
          <p>Dear User,</p>
          
          <p>Your support ticket has been resolved:</p>
          
          <div style="background: white; padding: 15px; border-left: 4px solid #4caf50; margin: 15px 0;">
            <strong>Ticket ID:</strong> ${ticket.ticketId}<br>
            <strong>Subject:</strong> ${ticket.emailSubject}<br>
            <strong>Resolution Notes:</strong> ${ticket.resolutionNotes || 'No additional notes provided.'}<br>
            <strong>Resolved By:</strong> ${ticket.resolvedBy}<br>
            <strong>Resolved At:</strong> ${ticket.resolvedAt.toLocaleString()}
          </div>
          
          <div style="background: #e3f2fd; padding: 15px; border-radius: 5px; margin: 15px 0;">
            <h3 style="margin-top: 0; color: #1976d2;">Next Steps:</h3>
            <ol>
              <li>Please confirm that your issue is resolved</li>
              <li>If you're satisfied, the ticket will be closed automatically</li>
              <li>If the issue persists, you can reopen the ticket</li>
            </ol>
          </div>
          
          <p>Please log in to your dashboard to acknowledge the resolution.</p>
          
          <p>Best regards,<br>MailAssist IT Support System</p>
        </div>
      </div>
    `;
    
    const text = `
Ticket Resolved

Dear User,

Your support ticket has been resolved:

Ticket ID: ${ticket.ticketId}
Subject: ${ticket.emailSubject}
Resolution Notes: ${ticket.resolutionNotes || 'No additional notes provided.'}
Resolved By: ${ticket.resolvedBy}
Resolved At: ${ticket.resolvedAt.toLocaleString()}

Next Steps:
1. Please confirm that your issue is resolved
2. If you're satisfied, the ticket will be closed automatically
3. If the issue persists, you can reopen the ticket

Please log in to your dashboard to acknowledge the resolution.

Best regards,
MailAssist IT Support System
    `;
    
    return this.sendEmail({
      to: ticket.userEmail,
      subject,
      html,
      text
    });
  }

  /**
   * Get service status
   */
  getStatus() {
    return {
      isInitialized: this.isInitialized,
      transporter: this.transporter ? 'configured' : 'not configured'
    };
  }
}

module.exports = new SmtpService();
