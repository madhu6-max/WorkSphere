const express = require('express');
const cors = require('cors');
const { config } = require('./config/env');
const { createRateLimiter } = require('./middleware/rateLimit');
const adminRoutes = require('./modules/admin/adminRoutes');
const aiRoutes = require('./modules/ai/aiRoutes');
const locationRoutes = require('./modules/location/locationRoutes');
const notificationRoutes = require('./modules/notifications/notificationRoutes');
const recruiterJobsRoutes = require('./modules/recruiter-jobs/recruiterJobsRoutes');
const supportRoutes = require('./modules/support/supportRoutes');
const trustRoutes = require('./modules/verification/trustRoutes');

const app = express();

// Security headers without external dependencies
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

// Restricted CORS origin(s)
app.use(
  cors({
    origin(origin, callback) {
      // Allow same-origin / CLI tools with no Origin header, or explicitly configured frontend origins
      if (!origin || config.allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error('Origin not allowed by CORS policy.'));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

// Allow bounded 2.5 MB JSON body strictly for short audio clips on POST /api/ai/stt
app.use('/api/ai/stt', express.json({ limit: '2.5mb' }));
// Request size limit & baseline API rate limiting
app.use(express.json({ limit: '64kb' }));
app.use(
  '/api',
  createRateLimiter({
    windowMs: 60_000,
    maxRequests: 120,
    bucket: 'global-api',
  })
);

// Preserved Health & Root endpoints
app.get('/api/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'WORKSPHERE backend is running!',
    timestamp: new Date().toISOString(),
  });
});

app.get('/', (req, res) => {
  res.send('Welcome to WORKSPHERE API');
});

// Authenticated API modules
app.use('/api/admin', adminRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/location', locationRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/recruiter/jobs', recruiterJobsRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/trust', trustRoutes);

// 404 fallback for unknown routes
app.use((req, res) => {
  res.status(404).json({
    success: false,
    code: 'NOT_FOUND',
    message: 'Endpoint not found.',
  });
});

// Sanitized central error handler (never logs or leaks tokens, secrets, or stack traces)
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({
      success: false,
      code: 'PAYLOAD_TOO_LARGE',
      message: 'Request payload exceeds the 64 KB limit.',
    });
  }
  if (err?.message === 'Origin not allowed by CORS policy.') {
    return res.status(403).json({
      success: false,
      code: 'CORS_FORBIDDEN',
      message: 'Cross-origin request denied.',
    });
  }

  if (err?.type === 'entity.parse.failed' || (err instanceof SyntaxError && err?.status === 400)) {
    return res.status(400).json({
      success: false,
      code: 'INVALID_JSON',
      message: 'Malformed JSON request body.',
    });
  }

  return res.status(err?.statusCode || 500).json({
    success: false,
    code: 'INTERNAL_ERROR',
    message: 'An unexpected server error occurred.',
  });
});

if (require.main === module) {
  app.listen(config.port, () => {
    console.log(`WORKSPHERE API running on http://localhost:${config.port}`);
  });
}

module.exports = app;
