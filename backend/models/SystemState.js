const mongoose = require('mongoose');

/**
 * System State Model
 * Tracks system-wide state including email processing status
 */
const systemStateSchema = new mongoose.Schema({
  key: {
    type: String,
    required: true,
    unique: true,
    trim: true,
  },
  value: {
    type: mongoose.Schema.Types.Mixed,
    required: true,
  },
  description: {
    type: String,
    trim: true,
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  }
}, {
  timestamps: true
});

// Index for performance
systemStateSchema.index({ key: 1 }, { unique: true });

// Pre-save middleware to update timestamp
systemStateSchema.pre('save', function(next) {
  this.updatedAt = new Date();
  next();
});

// Static methods for common operations
systemStateSchema.statics.setValue = async function(key, value, description = '') {
  return this.findOneAndUpdate(
    { key },
    { value, description },
    { upsert: true, new: true }
  );
};

systemStateSchema.statics.getValue = async function(key) {
  const state = await this.findOne({ key });
  return state ? state.value : null;
};

systemStateSchema.statics.getLastProcessedUID = async function() {
  const state = await this.findOne({ key: 'lastProcessedUID' });
  return state ? state.value : 0;
};

systemStateSchema.statics.setLastProcessedUID = async function(uid) {
  return this.setValue('lastProcessedUID', uid, 'Last processed email UID from IMAP');
};

systemStateSchema.statics.getLastFetchTime = async function() {
  const state = await this.findOne({ key: 'lastFetchTime' });
  return state ? state.value : null;
};

systemStateSchema.statics.setLastFetchTime = async function(time) {
  return this.setValue('lastFetchTime', time, 'Last time emails were fetched from IMAP');
};

systemStateSchema.statics.getSystemHealth = async function() {
  const health = await this.findOne({ key: 'systemHealth' });
  return health ? health.value : { status: 'unknown', lastCheck: null };
};

systemStateSchema.statics.setSystemHealth = async function(healthData) {
  return this.setValue('systemHealth', healthData, 'Overall system health status');
};

module.exports = mongoose.model('SystemState', systemStateSchema);
