/**
 * Rule-Based NLP Engine
 * Analyzes email content to classify category, urgency, and confidence score
 * NO AI/ML - Uses keyword matching and frequency scoring only
 */
class NlpEngine {
  constructor() {
    // Classification rules for different categories
    this.categoryRules = {
      'Login': {
        keywords: [
          'login', 'password', 'account', 'credential', 'authentication', 'sign in',
          'signin', 'log in', 'access', 'username', 'forgot password', 'reset password',
          'locked out', 'account locked', 'cannot login', 'login failed', 'authentication failed',
          'two factor', '2fa', 'mfa', 'multi factor', 'security question', 'account access'
        ],
        weight: 2.0, // Higher weight for login issues
        patterns: [
          /cannot\s+login/i,
          /forgot\s+password/i,
          /account\s+locked/i,
          /login\s+failed/i,
          /reset\s+password/i,
          /authentication\s+failed/i
        ]
      },
      'Network': {
        keywords: [
          'network', 'connection', 'wifi', 'internet', 'offline', 'slow', 'disconnect',
          'vpn', 'router', 'switch', 'bandwidth', 'latency', 'ping', 'dns', 'dhcp',
          'network down', 'no internet', 'slow connection', 'connection lost', 'network issue',
          'cannot connect', 'timeout', 'network error', 'wifi not working'
        ],
        weight: 1.5,
        patterns: [
          /network\s+down/i,
          /no\s+internet/i,
          /slow\s+connection/i,
          /connection\s+lost/i,
          /cannot\s+connect/i,
          /network\s+error/i
        ]
      },
      'Server': {
        keywords: [
          'server', 'down', 'crash', 'reboot', 'restart', 'maintenance', 'performance',
          'database', 'application', 'service', 'daemon', 'process', 'cpu', 'memory',
          'disk space', 'server down', 'server crash', 'application error', 'service unavailable',
          'database error', 'high cpu', 'memory leak', 'disk full', 'server slow'
        ],
        weight: 1.8,
        patterns: [
          /server\s+down/i,
          /server\s+crash/i,
          /service\s+unavailable/i,
          /database\s+error/i,
          /high\s+cpu/i,
          /memory\s+leak/i
        ]
      },
      'Other': {
        keywords: [
          'help', 'support', 'issue', 'problem', 'question', 'assistance', 'guidance',
          'how to', 'tutorial', 'documentation', 'training', 'feature request', 'bug report',
          'general', 'miscellaneous', 'other', 'unknown', 'not sure'
        ],
        weight: 1.0,
        patterns: [
          /help\s+me/i,
          /support\s+request/i,
          /feature\s+request/i,
          /bug\s+report/i,
          /general\s+inquiry/i
        ]
      }
    };

    // Urgency detection rules
    this.urgencyRules = {
      'High': {
        keywords: [
          'urgent', 'emergency', 'critical', 'immediate', 'asap', 'as soon as possible',
          'production', 'live', 'customer', 'client', 'business impact', 'revenue',
          'system down', 'cannot work', 'blocking', 'showstopper', 'severe',
          'high priority', 'critical issue', 'emergency', 'urgent attention'
        ],
        weight: 3.0,
        patterns: [
          /urgent/i,
          /emergency/i,
          /critical/i,
          /immediate/i,
          /asap/i,
          /production\s+down/i,
          /business\s+impact/i,
          /system\s+down/i
        ]
      },
      'Medium': {
        keywords: [
          'important', 'priority', 'soon', 'today', 'this week', 'workaround', 'inconvenience',
          'affecting', 'impacting', 'degraded', 'performance', 'slow', 'delay'
        ],
        weight: 2.0,
        patterns: [
          /important/i,
          /priority/i,
          /workaround/i,
          /affecting/i,
          /degraded\s+performance/i
        ]
      },
      'Low': {
        keywords: [
          'when convenient', 'next week', 'later', 'suggestion', 'improvement', 'nice to have',
          'minor', 'cosmetic', 'enhancement', 'feature', 'request', 'question', 'information'
        ],
        weight: 1.0,
        patterns: [
          /when\s+convenient/i,
          /nice\s+to\s+have/i,
          /minor\s+issue/i,
          /enhancement/i,
          /suggestion/i
        ]
      }
    };
  }

  /**
   * Analyze email content and return classification results
   */
  analyzeEmail(subject, body) {
    const text = `${subject} ${body}`.toLowerCase();
    
    // Calculate category scores
    const categoryScores = this.calculateCategoryScores(text);
    const bestCategory = this.getBestScore(categoryScores, 'category');
    
    // Calculate urgency scores
    const urgencyScores = this.calculateUrgencyScores(text);
    const bestUrgency = this.getBestScore(urgencyScores, 'urgency');
    
    // Calculate overall confidence score
    const confidenceScore = this.calculateConfidenceScore(bestCategory.score, bestUrgency.score, text);
    
    return {
      category: bestCategory.category,
      urgency: bestUrgency.urgency,
      confidenceScore: Math.min(100, Math.round(confidenceScore)),
      categoryScore: Math.round(bestCategory.score),
      urgencyScore: Math.round(bestUrgency.score),
      details: {
        categoryScores,
        urgencyScores,
        textLength: text.length,
        keywordMatches: this.getKeywordMatches(text)
      }
    };
  }

  /**
   * Calculate scores for each category
   */
  calculateCategoryScores(text) {
    const scores = {};
    
    for (const [category, rules] of Object.entries(this.categoryRules)) {
      let score = 0;
      
      // Keyword matching
      for (const keyword of rules.keywords) {
        const regex = new RegExp(`\\b${keyword}\\b`, 'gi');
        const matches = text.match(regex);
        if (matches) {
          score += matches.length * rules.weight;
        }
      }
      
      // Pattern matching
      for (const pattern of rules.patterns) {
        if (pattern.test(text)) {
          score += rules.weight * 2; // Patterns have higher weight
        }
      }
      
      // Frequency bonus (more occurrences = higher confidence)
      if (score > 0) {
        const frequency = this.calculateFrequency(text, rules.keywords);
        score += frequency * 0.5;
      }
      
      scores[category] = score;
    }
    
    return scores;
  }

  /**
   * Calculate scores for each urgency level
   */
  calculateUrgencyScores(text) {
    const scores = {};
    
    for (const [urgency, rules] of Object.entries(this.urgencyRules)) {
      let score = 0;
      
      // Keyword matching
      for (const keyword of rules.keywords) {
        const regex = new RegExp(`\\b${keyword}\\b`, 'gi');
        const matches = text.match(regex);
        if (matches) {
          score += matches.length * rules.weight;
        }
      }
      
      // Pattern matching
      for (const pattern of rules.patterns) {
        if (pattern.test(text)) {
          score += rules.weight * 2; // Patterns have higher weight
        }
      }
      
      // Position-based scoring (keywords in subject get higher weight)
      const subjectScore = this.calculateSubjectScore(text, rules.keywords);
      score += subjectScore;
      
      scores[urgency] = score;
    }
    
    return scores;
  }

  /**
   * Calculate frequency of keywords in text
   */
  calculateFrequency(text, keywords) {
    let totalMatches = 0;
    const words = text.split(/\s+/);
    
    for (const keyword of keywords) {
      const regex = new RegExp(keyword, 'gi');
      const matches = text.match(regex);
      if (matches) {
        totalMatches += matches.length;
      }
    }
    
    return totalMatches / words.length; // Normalize by text length
  }

  /**
   * Calculate subject-based scoring
   */
  calculateSubjectScore(text, keywords) {
    const lines = text.split('\n');
    const subject = lines[0] || ''; // Assume first line is subject-like
    let score = 0;
    
    for (const keyword of keywords) {
      const regex = new RegExp(`\\b${keyword}\\b`, 'gi');
      if (regex.test(subject)) {
        score += 2; // Double weight for subject matches
      }
    }
    
    return score;
  }

  /**
   * Get the category/urgency with the highest score
   */
  getBestScore(scores, type) {
    let best = { [type]: 'Other', score: 0 };
    
    for (const [key, score] of Object.entries(scores)) {
      if (score > best.score) {
        best = { [type]: key, score };
      }
    }
    
    return best;
  }

  /**
   * Calculate overall confidence score
   */
  calculateConfidenceScore(categoryScore, urgencyScore, text) {
    let confidence = 0;
    
    // Base confidence from scores
    confidence += (categoryScore / 10) * 40; // 40% from category
    confidence += (urgencyScore / 10) * 30; // 30% from urgency
    
    // Text length factor (longer texts provide more context)
    const textLength = text.length;
    if (textLength > 100) {
      confidence += 10;
    }
    if (textLength > 500) {
      confidence += 10;
    }
    
    // Keyword density factor
    const keywordDensity = this.calculateKeywordDensity(text);
    confidence += keywordDensity * 10;
    
    return Math.min(100, confidence);
  }

  /**
   * Calculate keyword density in text
   */
  calculateKeywordDensity(text) {
    const allKeywords = [
      ...Object.values(this.categoryRules).flatMap(r => r.keywords),
      ...Object.values(this.urgencyRules).flatMap(r => r.keywords)
    ];
    
    let keywordCount = 0;
    const words = text.split(/\s+/);
    
    for (const word of words) {
      if (allKeywords.some(keyword => word.includes(keyword.toLowerCase()))) {
        keywordCount++;
      }
    }
    
    return words.length > 0 ? keywordCount / words.length : 0;
  }

  /**
   * Get keyword matches for debugging
   */
  getKeywordMatches(text) {
    const matches = {
      category: {},
      urgency: {}
    };
    
    for (const [category, rules] of Object.entries(this.categoryRules)) {
      matches.category[category] = [];
      for (const keyword of rules.keywords) {
        const regex = new RegExp(`\\b${keyword}\\b`, 'gi');
        if (regex.test(text)) {
          matches.category[category].push(keyword);
        }
      }
    }
    
    for (const [urgency, rules] of Object.entries(this.urgencyRules)) {
      matches.urgency[urgency] = [];
      for (const keyword of rules.keywords) {
        const regex = new RegExp(`\\b${keyword}\\b`, 'gi');
        if (regex.test(text)) {
          matches.urgency[urgency].push(keyword);
        }
      }
    }
    
    return matches;
  }
}

module.exports = new NlpEngine();
