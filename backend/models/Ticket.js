const mongoose = require('mongoose');

/**
 * Ticket Model
 * Represents support tickets created from email automation
 */
const ticketSchema = new mongoose.Schema({
  // Auto-generated unique ticket ID
  ticketId: {
    type: String,
    required: true,
    unique: true,
  },
  
  // Linked email information
  userEmail: {
    type: String,
    required: true,
    lowercase: true,
    trim: true,
  },
  emailSubject: {
    type: String,
    required: true,
    trim: true,
  },
  emailBody: {
    type: String,
    required: true,
  },
  emailTimestamp: {
    type: Date,
    required: true,
  },
  
  // Classification results from NLP engine
  category: {
    type: String,
    enum: ['Login', 'Network', 'Server', 'Other'],
    required: true,
  },
  urgency: {
    type: String,
    enum: ['Low', 'Medium', 'High'],
    required: true,
  },
  confidenceScore: {
    type: Number,
    required: true,
    min: 0,
    max: 100,
  },
  
  // Ticket lifecycle management
  status: {
    type: String,
    enum: ['Open', 'In Progress', 'Resolved', 'Closed'],
    default: 'Open',
  },
  
  // Admin assignment
  assignedTeam: {
    type: String,
    trim: true,
  },
  
  // SLA management
  slaDeadline: {
    type: Date,
    required: true,
  },
  slaBreachNotified: {
    type: Boolean,
    default: false,
  },
  
  // Resolution tracking
  resolutionNotes: {
    type: String,
    trim: true,
  },
  resolvedAt: {
    type: Date,
  },
  resolvedBy: {
    type: String, // Admin email
    trim: true,
  },
  
  // User acknowledgment tracking
  userAcknowledged: {
    type: Boolean,
    default: false,
  },
  userAcknowledgedAt: {
    type: Date,
  },
  
  // Reopen tracking
  reopenCount: {
    type: Number,
    default: 0,
  },
  lastReopenedAt: {
    type: Date,
  },
  
  // Auto-reply sent
  autoReplySent: {
    type: Boolean,
    default: false,
  },
  
  // Metadata
  createdAt: {
    type: Date,
    default: Date.now,
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Indexes for performance
ticketSchema.index({ ticketId: 1 }, { unique: true });
ticketSchema.index({ userEmail: 1 });
ticketSchema.index({ status: 1 });
ticketSchema.index({ urgency: 1 });
ticketSchema.index({ category: 1 });
ticketSchema.index({ createdAt: 1 });
ticketSchema.index({ slaDeadline: 1 });
ticketSchema.index({ assignedTeam: 1 });

// Virtual for SLA status
ticketSchema.virtual('slaStatus').get(function() {
  const now = new Date();
  if (this.slaDeadline < now) {
    return 'breached';
  } else if (this.slaDeadline < new Date(now.getTime() + 2 * 60 * 60 * 1000)) { // 2 hours
    return 'warning';
  }
  return 'normal';
});

// Virtual for time to SLA breach
ticketSchema.virtual('timeToSLABreach').get(function() {
  const now = new Date();
  const diff = this.slaDeadline - now;
  if (diff <= 0) return 'Breached';
  
  const hours = Math.floor(diff / (1000 * 60 * 60));
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  return `${hours}h ${minutes}m`;
});

// Pre-save middleware to update timestamp
ticketSchema.pre('save', function(next) {
  this.updatedAt = new Date();
  next();
});

// Static method to generate ticket ID
ticketSchema.statics.generateTicketId = function() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const random = Math.floor(Math.random() * 10000).toString().padStart(4, '0');
  return `TK${year}${month}${day}${random}`;
};

// Static method to get SLA deadline based on urgency
ticketSchema.statics.getSLADeadline = function(urgency) {
  const now = new Date();
  let hours;
  
  switch (urgency) {
    case 'High':
      hours = 4; // 4 hours for high urgency
      break;
    case 'Medium':
      hours = 24; // 24 hours for medium urgency
      break;
    case 'Low':
      hours = 72; // 72 hours for low urgency
      break;
    default:
      hours = 24;
  }
  
  return new Date(now.getTime() + hours * 60 * 60 * 1000);
};

module.exports = mongoose.model('Ticket', ticketSchema);
