import express from 'express';
import * as porto from '../controllers/portfolioController';
import { addPortfolioImage } from '../controllers/portfolioImages';
import { verifyToken, roleGuard } from '../middleware/auth-middleware';
import { uploadImage } from '../middleware/upload-middlware';

const router = express.Router();

router
  .route('/')
  .get(porto.getAllPortfolios)
  .post(verifyToken, roleGuard('ADMIN'), uploadImage.single('image'), porto.createPortfolio);

router
  .route('/:id')
  .get(porto.getPortfolioById)
  .put(verifyToken, roleGuard('ADMIN'), uploadImage.single('image'), porto.updatePortfolio);

router.route('/:id').delete(verifyToken, roleGuard('ADMIN'), porto.deletePortfolio);

// Gallery: one image per request (serverless body limit).
router.post('/:id/images', verifyToken, roleGuard('ADMIN'), uploadImage.single('image'), addPortfolioImage);

export default router;
