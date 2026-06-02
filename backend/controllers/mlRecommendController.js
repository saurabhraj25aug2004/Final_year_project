const axios = require('axios');
const User = require('../models/User');

const getMLRecommendations = async (req, res) => {
  try {
    const skill = typeof req.query.skill === 'string' ? req.query.skill.trim() : '';
    const userId = req.user?._id || req.user?.id;
    let user = null;

    if (userId) {
      user = await User.findById(userId).select('major careerGoal career_goal');
    }

    const major = user?.major?.trim?.() || '';
    const careerGoal = user?.careerGoal?.trim?.() || user?.career_goal?.trim?.() || '';

    if (!major && !careerGoal && !skill) {
      return res.status(400).json({
        error: 'complete_profile',
        message: 'Please add your major/career goal or enter a skill to get AI recommendations'
      });
    }

    const ML_URL = process.env.ML_SERVICE_URL || 'http://localhost:5001';
    const response = await axios.post(
      `${ML_URL}/predict`,
      { major, career_goal: careerGoal, skill },
      { timeout: 8000 }
    );

    return res.json(response.data);
  } catch (err) {
    const upstreamStatus = err?.response?.status;
    const upstreamErrorCode = err?.response?.data?.error;
    const upstreamMessage = err?.response?.data?.message;

    if (err?.name === 'CastError') {
      return res.status(400).json({
        error: 'invalid_user',
        message: 'Invalid user id in auth context'
      });
    }

    if (upstreamStatus === 400) {
      return res.status(400).json({
        error: upstreamErrorCode || 'bad_request',
        message: err?.response?.data?.message || 'Invalid recommendation request'
      });
    }

    if (upstreamStatus === 503 || upstreamErrorCode === 'model_not_loaded') {
      return res.status(503).json({
        error: 'ml_unavailable',
        message: 'AI model file not found. Please add mentor_recommender.pkl and retry.'
      });
    }

    if (upstreamStatus) {
      return res.status(503).json({
        error: 'ml_unavailable',
        message: upstreamMessage || 'AI service is temporarily unavailable'
      });
    }

    if (
      err.code === 'ECONNABORTED' ||
      err.code === 'ECONNREFUSED' ||
      (err.message && err.message.includes('timeout'))
    ) {
      return res.status(503).json({
        error: 'ml_unavailable',
        message: 'AI service is temporarily unavailable'
      });
    }

    return res.status(503).json({
      error: 'ml_unavailable',
      message: 'AI service is temporarily unavailable'
    });
  }
};

module.exports = { getMLRecommendations };
