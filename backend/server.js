require('dotenv').config();
const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const cors = require('cors');
const cron = require('node-cron');

// Import services and routes
const connectDB = require('./config/database');
const ImapService = require('./services/ImapService');
const DecisionEngine = require('./services/DecisionEngine');
const SmtpService = require('./services/SmtpService');
const SystemState = require('./models/SystemState');
const SLARule = require('./models/SLARule');
const { router: authRouter, authenticateToken } = require('./routes/auth');
const ticketsRouter = require('./routes/tickets');

// Create Express app
const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
  cors: {
    origin: process.env.FRONTEND_URL || "http://localhost:3000",
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"]
  }
});

// Middleware
app.use(cors({
  origin: process.env.FRONTEND_URL || "http://localhost:3000",
  methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"]
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Static files for frontend
app.use(express.static('frontend'));
app.use(express.static('.'));

// Add global request logger
app.use((req, res, next) => {
  const timestamp = new Date().toISOString();
  console.log(`🌐 ${req.method} ${req.originalUrl} - ${timestamp}`);
  
  // Log all requests to /api/tickets for debugging
  if (req.originalUrl.includes('/api/tickets')) {
    console.log(`� TICKET REQUEST DEBUG:`);
    console.log(`   Method: ${req.method}`);
    console.log(`   URL: ${req.originalUrl}`);
    console.log(`   Headers:`, req.headers);
    console.log(`   Body:`, req.body);
    console.log(`   User:`, req.user ? req.user.email : 'Not authenticated');
  }
  
  next();
});

// API Routes
app.use('/api/auth', authRouter);
app.use('/api/tickets', ticketsRouter);
app.use('/api/emails', require('./routes/emails')(ImapService));

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    services: {
      imap: ImapService.getStatus(),
      smtp: SmtpService.getStatus()
    }
  });
});

// System status endpoint
app.get('/api/system/status', authenticateToken, async (req, res) => {
  try {
    const systemHealth = await SystemState.getSystemHealth();
    const decisionStats = await DecisionEngine.getStatistics();
    
    res.json({
      system: systemHealth,
      decisionEngine: decisionStats,
      services: {
        imap: ImapService.getStatus(),
        smtp: SmtpService.getStatus()
      }
    });
  } catch (error) {
    console.error('System status error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Socket.IO connection handling
io.on('connection', (socket) => {
  console.log('Client connected:', socket.id);

  // Join user-specific room for personalized updates
  socket.on('join-user-room', (userEmail) => {
    socket.join(`user-${userEmail}`);
    console.log(`User ${userEmail} joined their room`);
  });

  // Join admin room for admin updates
  socket.on('join-admin-room', () => {
    socket.join('admin-room');
    console.log('Admin joined admin room');
  });

  socket.on('disconnect', () => {
    console.log('Client disconnected:', socket.id);
  });
});

// Socket.IO helper functions
const broadcastToUser = (userEmail, event, data) => {
  io.to(`user-${userEmail}`).emit(event, data);
};

const broadcastToAdmins = (event, data) => {
  io.to('admin-room').emit(event, data);
};

// Email processing pipeline
const processEmail = async (emailData) => {
  try {
    console.log(`Processing email from ${emailData.from}: ${emailData.subject}`);
    
    // Run through decision engine
    const result = await DecisionEngine.processEmail(emailData);
    
    if (!result) {
      console.log('Email was already processed or invalid');
      return;
    }

    // Handle different outcomes
    if (result.action === 'ticket-created') {
      const ticket = result.ticket;
      
      // Send ticket creation notification
      try {
        await SmtpService.sendTicketCreationNotification(ticket);
      } catch (emailError) {
        console.error('Error sending ticket notification:', emailError);
      }
      
      // Real-time updates
      broadcastToUser(ticket.userEmail, 'ticket-created', {
        ticketId: ticket.ticketId,
        subject: ticket.emailSubject,
        urgency: ticket.urgency,
        status: ticket.status
      });
      
      broadcastToAdmins('new-ticket', {
        ticketId: ticket.ticketId,
        userEmail: ticket.userEmail,
        subject: ticket.emailSubject,
        urgency: ticket.urgency,
        category: ticket.category,
        assignedTeam: ticket.assignedTeam
      });
      
    } else if (result.action === 'auto-reply') {
      console.log(`Auto-reply sent to ${emailData.from}`);
    }
    
  } catch (error) {
    console.error('Error in email processing pipeline:', error);
  }
};

// Hook up email processing to ImapService
ImapService.onEmail = processEmail;

// SLA monitoring and alerts
const monitorSLA = async () => {
  try {
    console.log('Running SLA monitoring...');
    
    const Ticket = require('./models/Ticket');
    const now = new Date();
    
    // Check for tickets approaching SLA breach (within 2 hours)
    const warningThreshold = new Date(now.getTime() + 2 * 60 * 60 * 1000);
    const warningTickets = await Ticket.find({
      status: { $in: ['Open', 'In Progress'] },
      slaDeadline: { $lte: warningThreshold, $gt: now },
      slaBreachNotified: false
    });
    
    // Send SLA breach warnings
    for (const ticket of warningTickets) {
      try {
        await SmtpService.sendSLABreachWarning(ticket);
        ticket.slaBreachNotified = true;
        await ticket.save();
        
        broadcastToAdmins('sla-warning', {
          ticketId: ticket.ticketId,
          userEmail: ticket.userEmail,
          timeToSLABreach: ticket.timeToSLABreach
        });
        
        console.log(`SLA warning sent for ticket ${ticket.ticketId}`);
      } catch (error) {
        console.error(`Error sending SLA warning for ticket ${ticket.ticketId}:`, error);
      }
    }
    
    // Check for breached SLAs
    const breachedTickets = await Ticket.find({
      status: { $in: ['Open', 'In Progress'] },
      slaDeadline: { $lte: now }
    });
    
    // Send SLA breach notifications
    for (const ticket of breachedTickets) {
      try {
        await SmtpService.sendSLABreachNotification(ticket);
        
        broadcastToAdmins('sla-breached', {
          ticketId: ticket.ticketId,
          userEmail: ticket.userEmail,
          breachedSince: ticket.slaDeadline
        });
        
        console.log(`SLA breach notification sent for ticket ${ticket.ticketId}`);
      } catch (error) {
        console.error(`Error sending SLA breach notification for ticket ${ticket.ticketId}:`, error);
      }
    }
    
  } catch (error) {
    console.error('Error in SLA monitoring:', error);
  }
};

// System health monitoring
const updateSystemHealth = async () => {
  try {
    const health = {
      status: 'healthy',
      timestamp: new Date(),
      services: {
        imap: ImapService.getStatus(),
        smtp: SmtpService.getStatus()
      },
      memory: process.memoryUsage(),
      uptime: process.uptime()
    };
    
    await SystemState.setSystemHealth(health);
  } catch (error) {
    console.error('Error updating system health:', error);
  }
};

// Initialize services
const initializeServices = async () => {
  try {
    console.log('Initializing MailAssist services...');
    
    // Connect to database
    await connectDB();
    
    // Initialize SLA rules
    await SLARule.initializeDefaultRules();
    console.log('SLA rules initialized');
    
    // Initialize SMTP service (skip for now if no credentials)
    try {
      await SmtpService.initialize();
    } catch (error) {
      console.log('SMTP service initialization skipped (no email credentials):', error.message);
    }
    
    // Initialize IMAP service (skip for now if no credentials)
    try {
      await ImapService.initialize();
    } catch (error) {
      console.log('IMAP service initialization skipped (no email credentials):', error.message);
    }
    
    console.log('All services initialized successfully');
    
  } catch (error) {
    console.error('Error initializing services:', error);
    process.exit(1);
  }
};

// Scheduled tasks
cron.schedule('*/5 * * * *', monitorSLA); // Every 5 minutes
cron.schedule('*/10 * * * *', updateSystemHealth); // Every 10 minutes

// Error handling
process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error);
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
  process.exit(1);
});

// Catch-all route for debugging
app.use('*', (req, res) => {
  console.log(`🚨 CATCH-ALL ROUTE HIT: ${req.method} ${req.originalUrl}`);
  console.log(`🚨 Headers:`, req.headers);
  console.log(`🚨 Body:`, req.body);
  res.status(404).json({ error: 'Route not found' });
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully...');
  ImapService.disconnect();
  server.close(() => {
    console.log('Server closed');
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  console.log('SIGINT received, shutting down gracefully...');
  ImapService.disconnect();
  server.close(() => {
    console.log('Server closed');
    process.exit(0);
  });
});

// Start server
const PORT = process.env.PORT || 3000;
server.listen(PORT, async () => {
  console.log(`MailAssist server running on port ${PORT}`);
  console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
  
  // Initialize services after server starts
  await initializeServices();
});

// Export socket helpers for use in other modules
module.exports = {
  broadcastToUser,
  broadcastToAdmins,
  getIO: () => io
};
