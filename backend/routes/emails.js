const express = require('express');
const { authenticateToken, requireAdmin } = require('./auth');

const router = express.Router();

// Factory function to create router with ImapService instance
module.exports = (ImapService) => {
  /**
   * GET /api/emails
   * Get recent emails (admin only)
   */
  router.get('/', authenticateToken, requireAdmin, async (req, res) => {
    try {
      // Get recent emails from IMAP service (default 30 emails)
      const recentEmails = await ImapService.getRecentEmails(30);
      
      // Map emails without fetching bodies (much faster)
      const emailsWithoutBody = recentEmails.map((email) => {
        return {
          id: email.uid,
          from: email.from,
          subject: email.subject,
          preview: 'Click "View" to see email content', // No body fetching for speed
          time: email.date ? new Date(email.date).toLocaleString() : 'Unknown time',
          processed: email.processed || false,
          flags: email.flags || []
        };
      });
      
      res.json({
        success: true,
        emails: emailsWithoutBody
      });
    } catch (error) {
      console.error('Error fetching emails:', error);
      res.status(500).json({ error: 'Failed to fetch emails' });
    }
  });

  /**
   * POST /api/emails/:id/process
   * Manually process an email (admin only)
   */
  router.post('/:id/process', authenticateToken, async (req, res) => {
    console.log('🚀 EMAIL PROCESS ROUTE HIT! Email ID:', req.params.id);
    console.log('🚀 Request body:', req.body);
    console.log('🚀 User from token:', req.user?.email);
    
    try {
      const emailId = req.params.id;
      console.log('🔄 Processing email ID:', emailId);
      
      // Get email by ID
      const email = await ImapService.getEmailById(emailId);
      
      if (!email) {
        return res.status(404).json({ error: 'Email not found' });
      }
      
      console.log('📧 Email data for processing:', {
        from: email.from,
        subject: email.subject,
        bodyLength: email.body ? email.body.length : 0,
        bodyPreview: email.body ? email.body.substring(0, 100) + '...' : 'No body',
        date: email.date,
        timestamp: email.timestamp,
        processed: email.processed
      });
      
      // Process the email through the decision engine
      console.log('🔄 Calling DecisionEngine.processEmail...');
      const DecisionEngine = require('../services/DecisionEngine');
      const result = await DecisionEngine.processEmail(email);
      console.log('📋 DecisionEngine result:', result);
      
      if (result && result.action === 'ticket-created') {
        res.json({
          success: true,
          message: 'Email processed successfully',
          ticketId: result.ticket.ticketId
        });
      } else if (result && result.action === 'reopened') {
        res.json({
          success: true,
          message: 'Ticket reopened for same issue',
          ticketId: result.ticketId,
          action: 'reopened'
        });
      } else {
        res.json({
          success: true,
          message: 'Email processed (auto-reply sent)'
        });
      }
    } catch (error) {
      console.error('Error processing email:', error);
      res.status(500).json({ error: 'Failed to process email' });
    }
  });

  // Debug route to catch all POST requests
  router.post('*', (req, res) => {
    console.log('🚨 CATCH-ALL ROUTE HIT:', req.method, req.originalUrl);
    console.log('🚨 Params:', req.params);
    console.log('🚨 Body:', req.body);
    res.status(404).json({ error: 'Route not found' });
  });

  /**
   * GET /api/emails/:id
   * Get specific email details (admin only)
   */
  router.get('/:id', authenticateToken, requireAdmin, async (req, res) => {
    try {
      const emailId = req.params.id;
      const email = await ImapService.getEmailById(emailId);
      
      if (!email) {
        return res.status(404).json({ error: 'Email not found' });
      }
      
      res.json({
        success: true,
        email: {
          id: email.uid,
          from: email.from,
          to: email.to,
          subject: email.subject,
          body: email.body,
          date: email.date,
          time: email.date ? new Date(email.date).toLocaleString() : 'Unknown time',
          processed: email.processed || false,
          flags: email.flags || []
        }
      });
    } catch (error) {
      console.error('Error fetching email:', error);
      res.status(500).json({ error: 'Failed to fetch email' });
    }
  });

  return router;
};
