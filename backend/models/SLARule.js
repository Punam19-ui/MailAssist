const mongoose = require('mongoose');

/**
 * SLA Rule Model
 * Defines Service Level Agreement rules based on urgency and category
 */
const slaRuleSchema = new mongoose.Schema({
  urgency: {
    type: String,
    enum: ['Low', 'Medium', 'High'],
    required: true,
  },
  category: {
    type: String,
    enum: ['Login', 'Network', 'Server', 'Other'],
    required: true,
  },
  
  // SLA time in hours
  responseTimeHours: {
    type: Number,
    required: true,
    min: 1,
  },
  
  // Warning threshold in hours (before SLA breach)
  warningThresholdHours: {
    type: Number,
    required: true,
    min: 1,
  },
  
  // Default assigned team for this combination
  defaultTeam: {
    type: String,
    required: true,
    trim: true,
  },
  
  isActive: {
    type: Boolean,
    default: true,
  },
  
  createdAt: {
    type: Date,
    default: Date.now,
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  }
}, {
  timestamps: true
});

// Compound unique index for urgency and category
slaRuleSchema.index({ urgency: 1, category: 1 }, { unique: true });

// Pre-save middleware to update timestamp
slaRuleSchema.pre('save', function(next) {
  this.updatedAt = new Date();
  next();
});

// Static method to get SLA rule
slaRuleSchema.statics.getRule = function(urgency, category) {
  return this.findOne({ 
    urgency, 
    category, 
    isActive: true 
  });
};

// Static method to initialize default SLA rules
slaRuleSchema.statics.initializeDefaultRules = async function() {
  const defaultRules = [
    // High urgency rules (4 hours for all)
    { urgency: 'High', category: 'Login', responseTimeHours: 4, warningThresholdHours: 2, defaultTeam: 'Identity Management' },
    { urgency: 'High', category: 'Network', responseTimeHours: 4, warningThresholdHours: 2, defaultTeam: 'Network Operations' },
    { urgency: 'High', category: 'Server', responseTimeHours: 4, warningThresholdHours: 2, defaultTeam: 'Server Administration' },
    { urgency: 'High', category: 'Other', responseTimeHours: 4, warningThresholdHours: 2, defaultTeam: 'General Support' },
    
    // Medium urgency rules (24 hours for all)
    { urgency: 'Medium', category: 'Login', responseTimeHours: 24, warningThresholdHours: 12, defaultTeam: 'Identity Management' },
    { urgency: 'Medium', category: 'Network', responseTimeHours: 24, warningThresholdHours: 12, defaultTeam: 'Network Operations' },
    { urgency: 'Medium', category: 'Server', responseTimeHours: 24, warningThresholdHours: 12, defaultTeam: 'Server Administration' },
    { urgency: 'Medium', category: 'Other', responseTimeHours: 24, warningThresholdHours: 12, defaultTeam: 'General Support' },
    
    // Low urgency rules (48-72 hours as before)
    { urgency: 'Low', category: 'Login', responseTimeHours: 48, warningThresholdHours: 24, defaultTeam: 'Identity Management' },
    { urgency: 'Low', category: 'Network', responseTimeHours: 72, warningThresholdHours: 36, defaultTeam: 'Network Operations' },
    { urgency: 'Low', category: 'Server', responseTimeHours: 48, warningThresholdHours: 24, defaultTeam: 'Server Administration' },
    { urgency: 'Low', category: 'Other', responseTimeHours: 72, warningThresholdHours: 48, defaultTeam: 'General Support' },
  ];

  for (const rule of defaultRules) {
    await this.findOneAndUpdate(
      { urgency: rule.urgency, category: rule.category },
      rule,
      { upsert: true, new: true }
    );
  }
};

module.exports = mongoose.model('SLARule', slaRuleSchema);
