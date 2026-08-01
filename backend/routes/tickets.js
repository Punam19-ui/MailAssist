const express = require('express');
const Ticket = require('../models/Ticket');
const { authenticateToken, requireAdmin } = require('./auth');
const SmtpService = require('../services/SmtpService');
const router = express.Router();

/**
 * GET /api/tickets
 * Get tickets - users see only their tickets, admins see all
 */
router.get('/', authenticateToken, async (req, res) => {
  try {
    const { 
      page = 1, 
      limit = 20, 
      status, 
      urgency, 
      category, 
      assignedTeam,
      sortBy = 'createdAt',
      sortOrder = 'desc'
    } = req.query;
    
    const skip = (page - 1) * limit;

    // Build filter based on user role
    let filter = {};
    if (req.user.role !== 'admin') {
      // Handle email format variations - match emails with or without display names
      const userEmail = req.user.email;
      console.log(`🔍 Looking for tickets for user: ${userEmail}`);
      
      filter.$or = [
        { userEmail: userEmail },
        { userEmail: { $regex: `<${userEmail}>$` } }, // Matches "Name <email>"
        { userEmail: { $regex: userEmail } } // Partial match for safety
      ];
      
      console.log('🔍 Filter being used:', JSON.stringify(filter, null, 2));
    }

    // Add additional filters
    if (status) filter.status = status;
    if (urgency) filter.urgency = urgency;
    if (category) filter.category = category;
    if (assignedTeam) filter.assignedTeam = assignedTeam;

    // Build sort object
    const sort = {};
    sort[sortBy] = sortOrder === 'desc' ? -1 : 1;

    const tickets = await Ticket.find(filter)
      .select('ticketId status urgency category subject userEmail createdAt updatedAt dueDate assignedTeam emailSubject emailTimestamp slaDeadline')
      .sort(sort)
      .skip(skip)
      .limit(parseInt(limit))
      .lean(); // Much faster - returns plain JavaScript objects

    const total = await Ticket.countDocuments(filter);

    res.json({
      tickets,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / limit)
      }
    });

  } catch (error) {
    console.error('Get tickets error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /api/tickets/stats
 * Get ticket statistics
 */
router.get('/stats', authenticateToken, async (req, res) => {
  try {
    let matchStage = {};
    
    // Users can only see their own stats
    if (req.user.role !== 'admin') {
      matchStage.userEmail = req.user.email;
    }

    const stats = await Ticket.aggregate([
      { $match: matchStage },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          open: { $sum: { $cond: [{ $eq: ['$status', 'Open'] }, 1, 0] } },
          inProgress: { $sum: { $cond: [{ $eq: ['$status', 'In Progress'] }, 1, 0] } },
          resolved: { $sum: { $cond: [{ $eq: ['$status', 'Resolved'] }, 1, 0] } },
          closed: { $sum: { $cond: [{ $eq: ['$status', 'Closed'] }, 1, 0] } },
          highUrgency: { $sum: { $cond: [{ $eq: ['$urgency', 'High'] }, 1, 0] } },
          mediumUrgency: { $sum: { $cond: [{ $eq: ['$urgency', 'Medium'] }, 1, 0] } },
          lowUrgency: { $sum: { $cond: [{ $eq: ['$urgency', 'Low'] }, 1, 0] } }
        }
      }
    ]);

    const categoryStats = await Ticket.aggregate([
      { $match: matchStage },
      {
        $group: {
          _id: '$category',
          count: { $sum: 1 }
        }
      }
    ]);

    const result = {
      total: 0,
      open: 0,
      inProgress: 0,
      resolved: 0,
      closed: 0,
      highUrgency: 0,
      mediumUrgency: 0,
      lowUrgency: 0,
      byCategory: {}
    };

    if (stats.length > 0) {
      Object.assign(result, stats[0]);
    }

    categoryStats.forEach(stat => {
      result.byCategory[stat._id] = stat.count;
    });

    res.json({ stats: result });

  } catch (error) {
    console.error('Get stats error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * PUT /api/tickets/:ticketId/acknowledge
 * User acknowledges resolution
 */
router.put('/:ticketId/acknowledge', authenticateToken, async (req, res) => {
  console.log(`🚀 ACKNOWLEDGE ROUTE HIT! Ticket ID: ${req.params.ticketId}`);
  console.log(`🚀 User: ${req.user?.email}`);
  console.log(`🚀 Method: ${req.method}`);
  console.log(`🚀 URL: ${req.originalUrl}`);
  
  try {
    const ticket = await Ticket.findOne({ ticketId: req.params.ticketId });
    if (!ticket) {
      return res.status(404).json({ error: 'Ticket not found' });
    }

    // Users can only acknowledge their own tickets
    const userEmail = req.user.email;
    const ticketUserEmail = ticket.userEmail;
    
    console.log(`🔍 Acknowledge Resolution Check:`);
    console.log(`  User email: "${userEmail}"`);
    console.log(`  Ticket userEmail: "${ticketUserEmail}"`);
    console.log(`  User role: ${req.user.role}`);
    console.log(`  Ticket status: ${ticket.status}`);
    
    // Extract email from various formats
    const extractEmail = (emailString) => {
      if (!emailString) return '';
      
      // Format: "Name <email@domain.com>"
      const match = emailString.match(/<([^>]+)>/);
      if (match) return match[1].toLowerCase().trim();
      
      // Format: "email@domain.com"
      return emailString.toLowerCase().trim();
    };
    
    const extractedUserEmail = extractEmail(userEmail);
    const extractedTicketEmail = extractEmail(ticketUserEmail);
    
    console.log(`  Extracted user email: "${extractedUserEmail}"`);
    console.log(`  Extracted ticket email: "${extractedTicketEmail}"`);
    
    // Check if user owns this ticket
    const isUserTicket = extractedUserEmail === extractedTicketEmail;
    
    console.log(`  isUserTicket: ${isUserTicket}`);
    
    if (!isUserTicket) {
      console.log(`❌ Access denied for user ${userEmail}`);
      return res.status(403).json({ error: 'Access denied' });
    }
    
    console.log(`✅ Access granted for user ${userEmail}`);

    // Only allow acknowledgment for Resolved tickets
    if (ticket.status !== 'Resolved') {
      return res.status(400).json({ error: 'Only Resolved tickets can be acknowledged' });
    }

    ticket.userAcknowledged = true;
    ticket.userAcknowledgedAt = new Date();

    // Auto-close ticket after acknowledgment (could be configurable)
    ticket.status = 'Closed';
    await ticket.save();

    // Emit socket event for real-time updates
    const { getIO } = require('../server');
    const io = getIO();
    if (io) {
      io.to(`user-${extractedTicketEmail}`).emit('ticketAcknowledged', {
        ticketId: ticket.ticketId,
        message: 'Ticket acknowledged and closed'
      });
      io.to('admin-room').emit('ticketAcknowledged', {
        ticketId: ticket.ticketId,
        userEmail: extractedTicketEmail,
        message: 'Ticket acknowledged and closed'
      });
    }

    res.json({
      message: 'Resolution acknowledged and ticket closed',
      ticket: {
        ticketId: ticket.ticketId,
        status: ticket.status,
        userAcknowledged: ticket.userAcknowledged,
        userAcknowledgedAt: ticket.userAcknowledgedAt
      }
    });

  } catch (error) {
    console.error('Acknowledge resolution error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * PUT /api/tickets/:ticketId/reopen
 * User reopens ticket
 */
router.put('/:ticketId/reopen', authenticateToken, async (req, res) => {
  try {
    const { reopenReason } = req.body;

    const ticket = await Ticket.findOne({ ticketId: req.params.ticketId });
    if (!ticket) {
      return res.status(404).json({ error: 'Ticket not found' });
    }

    // Users can only reopen their own tickets
    const userEmail = req.user.email;
    const ticketUserEmail = ticket.userEmail;
    
    // Extract email from various formats
    const extractEmail = (emailString) => {
      if (!emailString) return '';
      
      // Format: "Name <email@domain.com>"
      const match = emailString.match(/<([^>]+)>/);
      if (match) return match[1].toLowerCase().trim();
      
      // Format: "email@domain.com"
      return emailString.toLowerCase().trim();
    };
    
    const extractedUserEmail = extractEmail(userEmail);
    const extractedTicketEmail = extractEmail(ticketUserEmail);
    
    // Check if user owns this ticket
    const isUserTicket = extractedUserEmail === extractedTicketEmail;
    
    console.log(`🔍 Reopen Check - User: ${extractedUserEmail}, Ticket: ${extractedTicketEmail}, Match: ${isUserTicket}`);
    
    if (!isUserTicket) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Only allow reopening of Resolved tickets
    if (ticket.status !== 'Resolved') {
      return res.status(400).json({ error: 'Only Resolved tickets can be reopened' });
    }

    // Check if reopen window is still open (e.g., within 7 days)
    const reopenWindow = 7 * 24 * 60 * 60 * 1000; // 7 days in ms
    const now = new Date();
    const timeSinceResolution = now - new Date(ticket.resolvedAt);
    
    if (timeSinceResolution > reopenWindow) {
      return res.status(400).json({ 
        error: 'Reopen window has expired. Tickets can only be reopened within 7 days of resolution.' 
      });
    }

    // Reopen the ticket
    ticket.status = 'Open';
    ticket.reopenCount = (ticket.reopenCount || 0) + 1;
    ticket.lastReopenedAt = new Date();
    ticket.userAcknowledged = false;
    ticket.userAcknowledgedAt = null;
    ticket.resolutionNotes = null;
    ticket.resolvedAt = null;
    ticket.resolvedBy = null;

    await ticket.save();

    // Emit socket event for real-time updates
    const { getIO } = require('../server');
    const io = getIO();
    if (io) {
      io.to(`user-${extractedTicketEmail}`).emit('ticketReopened', {
        ticketId: ticket.ticketId,
        message: 'Ticket reopened'
      });
      io.to('admin-room').emit('ticketReopened', {
        ticketId: ticket.ticketId,
        userEmail: extractedTicketEmail,
        message: 'Ticket reopened'
      });
    }

    res.json({
      message: 'Ticket reopened successfully',
      ticket: {
        ticketId: ticket.ticketId,
        status: ticket.status,
        reopenCount: ticket.reopenCount,
        lastReopenedAt: ticket.lastReopenedAt
      }
    });

  } catch (error) {
    console.error('Reopen ticket error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /api/tickets/:ticketId
 * Get specific ticket
 */
router.get('/:ticketId', authenticateToken, async (req, res) => {
  try {
    const ticket = await Ticket.findOne({ ticketId: req.params.ticketId });

    if (!ticket) {
      return res.status(404).json({ error: 'Ticket not found' });
    }

    // Users can only access their own tickets
    if (req.user.role !== 'admin') {
      const userEmail = req.user.email;
      const ticketUserEmail = ticket.userEmail;
      
      console.log(`🔍 Ticket Access Check:`);
      console.log(`  User email: "${userEmail}"`);
      console.log(`  Ticket userEmail: "${ticketUserEmail}"`);
      console.log(`  User role: ${req.user.role}`);
      
      // Extract email from various formats
      const extractEmail = (emailString) => {
        if (!emailString) return '';
        
        // Format: "Name <email@domain.com>"
        const match = emailString.match(/<([^>]+)>/);
        if (match) return match[1].toLowerCase().trim();
        
        // Format: "email@domain.com"
        return emailString.toLowerCase().trim();
      };
      
      const extractedUserEmail = extractEmail(userEmail);
      const extractedTicketEmail = extractEmail(ticketUserEmail);
      
      console.log(`  Extracted user email: "${extractedUserEmail}"`);
      console.log(`  Extracted ticket email: "${extractedTicketEmail}"`);
      
      // Check if user owns this ticket
      const isUserTicket = extractedUserEmail === extractedTicketEmail;
      
      console.log(`  isUserTicket: ${isUserTicket}`);
      
      if (!isUserTicket) {
        console.log(`❌ Access denied for user ${userEmail}`);
        return res.status(403).json({ error: 'Access denied' });
      }
      
      console.log(`✅ Access granted for user ${userEmail}`);
    }

    res.json({ ticket });

  } catch (error) {
    console.error('Get ticket error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * PUT /api/tickets/:ticketId/assign
 * Assign ticket to team (admin only)
 */
router.put('/:ticketId/assign', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { assignedTeam } = req.body;

    if (!assignedTeam || assignedTeam.trim().length === 0) {
      return res.status(400).json({ error: 'Assigned team is required' });
    }

    const ticket = await Ticket.findOne({ ticketId: req.params.ticketId });
    if (!ticket) {
      return res.status(404).json({ error: 'Ticket not found' });
    }

    // Only allow assignment for Open or In Progress tickets
    if (!['Open', 'In Progress'].includes(ticket.status)) {
      return res.status(400).json({ error: 'Cannot assign ticket with status: ' + ticket.status });
    }

    ticket.assignedTeam = assignedTeam.trim();
    
    // Update status to In Progress when assigned
    if (ticket.status === 'Open') {
      ticket.status = 'In Progress';
    }
    
    await ticket.save();
    
    // Emit real-time update to all connected clients
    const io = require('../server').getIO();
    if (io) {
      // Update user who owns the ticket
      io.to(`user-${ticket.userEmail}`).emit('ticket-updated', {
        ticketId: ticket.ticketId,
        status: ticket.status,
        assignedTeam: ticket.assignedTeam,
        message: `Ticket assigned to ${ticket.assignedTeam}`
      });
      
      // Update all admins
      io.to('admin-room').emit('ticket-updated', {
        ticketId: ticket.ticketId,
        status: ticket.status,
        assignedTeam: ticket.assignedTeam,
        userEmail: ticket.userEmail,
        message: `Ticket ${ticket.ticketId} assigned to ${ticket.assignedTeam}`
      });
    }

    res.json({
      message: 'Ticket assigned successfully',
      ticket: {
        ticketId: ticket.ticketId,
        assignedTeam: ticket.assignedTeam,
        status: ticket.status
      }
    });

  } catch (error) {
    console.error('Assign ticket error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * PUT /api/tickets/:ticketId/resolve
 * Mark ticket as resolved (admin only)
 */
router.put('/:ticketId/resolve', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { resolutionNotes } = req.body;

    const ticket = await Ticket.findOne({ ticketId: req.params.ticketId });
    if (!ticket) {
      return res.status(404).json({ error: 'Ticket not found' });
    }

    // Only allow resolution for In Progress tickets
    if (ticket.status !== 'In Progress') {
      return res.status(400).json({ error: 'Only In Progress tickets can be resolved' });
    }

    ticket.status = 'Resolved';
    ticket.resolutionNotes = resolutionNotes || 'Issue resolved by support team';
    ticket.resolvedAt = new Date();
    ticket.resolvedBy = req.user.email;
    ticket.userAcknowledged = false;
    ticket.userAcknowledgedAt = null;

    await ticket.save();

    // Send resolution notification to user
    try {
      await SmtpService.sendResolutionNotification(ticket);
    } catch (emailError) {
      console.error('Error sending resolution notification:', emailError);
      // Don't fail the request if email fails
    }

    res.json({
      message: 'Ticket resolved successfully',
      ticket: {
        ticketId: ticket.ticketId,
        status: ticket.status,
        resolutionNotes: ticket.resolutionNotes,
        resolvedAt: ticket.resolvedAt,
        resolvedBy: ticket.resolvedBy
      }
    });

  } catch (error) {
    console.error('Resolve ticket error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * PUT /api/tickets/:ticketId/reopen
 * User reopens ticket
 */
router.put('/:ticketId/reopen', authenticateToken, async (req, res) => {
  try {
    const { reopenReason } = req.body;

    const ticket = await Ticket.findOne({ ticketId: req.params.ticketId });
    if (!ticket) {
      return res.status(404).json({ error: 'Ticket not found' });
    }

    // Users can only reopen their own tickets
    const userEmail = req.user.email;
    const ticketUserEmail = ticket.userEmail;
    
    // Extract email from various formats
    const extractEmail = (emailString) => {
      if (!emailString) return '';
      
      // Format: "Name <email@domain.com>"
      const match = emailString.match(/<([^>]+)>/);
      if (match) return match[1].toLowerCase().trim();
      
      // Format: "email@domain.com"
      return emailString.toLowerCase().trim();
    };
    
    const extractedUserEmail = extractEmail(userEmail);
    const extractedTicketEmail = extractEmail(ticketUserEmail);
    
    // Check if user owns this ticket
    const isUserTicket = extractedUserEmail === extractedTicketEmail;
    
    console.log(`🔍 Reopen Check - User: ${extractedUserEmail}, Ticket: ${extractedTicketEmail}, Match: ${isUserTicket}`);
    
    if (!isUserTicket) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Only allow reopening of Resolved tickets
    if (ticket.status !== 'Resolved') {
      return res.status(400).json({ error: 'Only Resolved tickets can be reopened' });
    }

    // Check if reopen window is still open (e.g., within 7 days)
    const reopenWindow = 7 * 24 * 60 * 60 * 1000; // 7 days in ms
    if (ticket.resolvedAt && (Date.now() - ticket.resolvedAt.getTime()) > reopenWindow) {
      return res.status(400).json({ error: 'Ticket cannot be reopened after 7 days of resolution' });
    }

    ticket.status = 'In Progress';
    ticket.reopenCount += 1;
    ticket.lastReopenedAt = new Date();
    ticket.userAcknowledged = false;
    ticket.userAcknowledgedAt = null;
    ticket.resolutionNotes = `Reopened: ${reopenReason || 'User requested reopening'}\n\nPrevious resolution: ${ticket.resolutionNotes || 'N/A'}`;

    await ticket.save();

    res.json({
      message: 'Ticket reopened successfully',
      ticket: {
        ticketId: ticket.ticketId,
        status: ticket.status,
        reopenCount: ticket.reopenCount,
        lastReopenedAt: ticket.lastReopenedAt
      }
    });

  } catch (error) {
    console.error('Reopen ticket error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /api/tickets/sla/warnings
 * Get tickets approaching SLA breach (admin only)
 */
router.get('/sla/warnings', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const now = new Date();
    const warningThreshold = new Date(now.getTime() + 2 * 60 * 60 * 1000); // 2 hours from now

    const tickets = await Ticket.find({
      status: { $in: ['Open', 'In Progress'] },
      slaDeadline: { $lte: warningThreshold, $gt: now },
      slaBreachNotified: false
    }).sort({ slaDeadline: 1 });

    res.json({ tickets });

  } catch (error) {
    console.error('Get SLA warnings error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /api/tickets/sla/breached
 * Get tickets with breached SLA (admin only)
 */
router.get('/sla/breached', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const now = new Date();

    const tickets = await Ticket.find({
      status: { $in: ['Open', 'In Progress'] },
      slaDeadline: { $lte: now }
    }).sort({ slaDeadline: 1 });

    res.json({ tickets });

  } catch (error) {
    console.error('Get SLA breached error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * PUT /api/tickets/:ticketId/sla/notify
 * Mark SLA breach notification as sent (admin only)
 */
router.put('/:ticketId/sla/notify', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const ticket = await Ticket.findOne({ ticketId: req.params.ticketId });
    if (!ticket) {
      return res.status(404).json({ error: 'Ticket not found' });
    }

    ticket.slaBreachNotified = true;
    await ticket.save();

    res.json({
      message: 'SLA notification marked as sent',
      ticket: {
        ticketId: ticket.ticketId,
        slaBreachNotified: ticket.slaBreachNotified
      }
    });

  } catch (error) {
    console.error('Mark SLA notification error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Debug: Log all registered routes
console.log('📋 Registered routes:');
router.stack.forEach((r) => {
  if (r.route && r.route.path) {
    console.log(`  ${Object.keys(r.route.methods).join(', ').toUpperCase()} ${r.route.path}`);
  }
});

// Test endpoint to verify PUT requests work
router.put('/test-put', authenticateToken, (req, res) => {
  console.log('🚨 TEST PUT ENDPOINT HIT!');
  console.log('User:', req.user.email);
  res.json({ message: 'PUT request works!', user: req.user.email });
});

module.exports = router;
