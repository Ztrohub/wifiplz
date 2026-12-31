// The whole API, one router per feature.
import { Router } from 'express';
import adminRoutes from './admin.js';
import authRoutes from './auth.js';
import geoRoutes from './geo.js';
import locationRoutes from './locations.js';
import meRoutes from './me.js';
import postRoutes from './posts.js';
import publicRoutes from './public.js';
import userRoutes from './users.js';

const router = Router();

// Cache rules for CDNs and browsers. By default every API response is private: it can depend on the signed-in
// user, the device (votes, bookmarks) or a takedown, so no shared cache may store it.
// Only the public lists opt in (publicCache in http.js), and they never include per-user fields or device data.
router.use((_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});
router.use(publicRoutes, authRoutes, meRoutes, geoRoutes, locationRoutes, postRoutes, userRoutes, adminRoutes);

export default router;
