const express = require('express');
const { protect } = require('../middlewares/auth');
const { getMLRecommendations } = require('../controllers/mlRecommendController');

const router = express.Router();

router.get('/ml-recommendations', protect, getMLRecommendations);

module.exports = router;
